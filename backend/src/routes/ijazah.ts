import fs from "node:fs";
import path from "node:path";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import type { AppDeps } from "../app";
import { requireAuth } from "../auth";
import { decrypt, encrypt, metadataHash, sha256Hex } from "../crypto";
import type { IjazahRow } from "../db";
import { logger, securityEvent } from "../logger";
import { ijazahOps } from "../metrics";

// Teks bebas: tolak karakter markup & kontrol agar data tersimpan selalu aman ditampilkan.
const SAFE_TEXT = /^[\p{L}\p{N} .,:;'()/&+-]+$/u;
const textField = (max: number) =>
  z.string().trim().min(1).max(max).regex(SAFE_TEXT, "mengandung karakter tidak diizinkan");

const issueSchema = z.object({
  nomorIjazah: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9/.-]{3,64}$/, "nomor ijazah tidak valid"),
  nama: textField(120).regex(/^[\p{L} .,'-]+$/u, "nama mengandung karakter tidak valid"),
  nim: z
    .string()
    .trim()
    .regex(/^[0-9A-Za-z]{5,20}$/, "NIM tidak valid"),
  prodi: textField(120),
  tanggalLulus: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "format tanggal YYYY-MM-DD")
    .refine((d) => !Number.isNaN(Date.parse(d)), "tanggal tidak valid"),
});

const revokeSchema = z.object({ reason: z.string().trim().min(5).max(300).regex(SAFE_TEXT) });

export function isPdf(buf: Buffer): boolean {
  return buf.length > 5 && buf.subarray(0, 5).toString("latin1") === "%PDF-";
}

export function pdfUpload(maxMb: number): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxMb * 1024 * 1024, files: 1, fields: 10 },
  }).single("file");
  // Semua error saat parsing upload adalah kesalahan input klien (multipart rusak, file terlalu besar, dll).
  return (req, res, next) =>
    upload(req, res, (err?: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        return res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: `Upload ditolak: ${err.code}` });
      }
      return res.status(400).json({ error: "Format upload tidak valid" });
    });
}

export function toPublicView(row: IjazahRow) {
  return {
    id: row.id,
    docHash: row.doc_hash,
    nomorIjazah: row.nomor_ijazah,
    nama: row.nama,
    nim: row.nim,
    prodi: row.prodi,
    tanggalLulus: row.tanggal_lulus,
    fileName: row.file_name,
    txHash: row.tx_hash,
    issuedBy: row.issued_by,
    issuedAt: row.issued_at,
    revokedAt: row.revoked_at,
    revokeReason: row.revoke_reason,
  };
}

export function ijazahRouter({ cfg, db, ledger }: AppDeps) {
  const r = Router();
  const vaultDir = path.join(cfg.DATA_DIR, "vault");
  fs.mkdirSync(vaultDir, { recursive: true });
  const canIssue = requireAuth(cfg, ["admin", "issuer"]);

  r.get("/", canIssue, (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    res.json({ items: db.listIjazah(limit, offset).map(toPublicView) });
  });

  r.post("/", canIssue, pdfUpload(cfg.MAX_UPLOAD_MB), async (req, res) => {
    const parsed = issueSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join(", ") });
    if (!req.file) return res.status(400).json({ error: "File PDF ijazah wajib diunggah" });
    if (!isPdf(req.file.buffer)) {
      securityEvent("invalid_upload", { user: req.user!.sub, ip: req.ip, mimetype: req.file.mimetype });
      return res.status(415).json({ error: "File harus PDF" });
    }

    const meta = parsed.data;
    const docHash = sha256Hex(req.file.buffer);
    const metaHash = metadataHash(meta);

    if (db.findIjazahByHash(docHash)) return res.status(409).json({ error: "Dokumen ini sudah pernah diterbitkan" });
    if (db.findIjazahByNomor(meta.nomorIjazah)) return res.status(409).json({ error: "Nomor ijazah sudah terdaftar" });

    let txHash: string;
    try {
      ({ txHash } = await ledger.issue(docHash, metaHash));
    } catch (err) {
      ijazahOps.inc({ op: "issue", status: "chain_error" });
      logger.error({ err: (err as Error).message, docHash }, "gagal mencatat ke blockchain");
      return res.status(502).json({ error: "Gagal mencatat ke blockchain" });
    }

    fs.writeFileSync(path.join(vaultDir, `${docHash}.enc`), encrypt(req.file.buffer, cfg.VAULT_ENCRYPTION_KEY), {
      mode: 0o600,
    });
    const safeName = path.basename(req.file.originalname).replace(/[^\w.-]/g, "_").slice(0, 100) || "ijazah.pdf";
    const row = db.insertIjazah({
      doc_hash: docHash,
      meta_hash: metaHash,
      nomor_ijazah: meta.nomorIjazah,
      nama: meta.nama,
      nim: meta.nim,
      prodi: meta.prodi,
      tanggal_lulus: meta.tanggalLulus,
      file_name: safeName,
      tx_hash: txHash,
      issued_by: req.user!.sub,
    });
    db.audit(req.user!.sub, "IJAZAH_ISSUED", docHash, req.ip ?? null, { nomor: meta.nomorIjazah, txHash });
    ijazahOps.inc({ op: "issue", status: "ok" });
    logger.info({ audit: true, event: "ijazah_issued", by: req.user!.sub, docHash, txHash }, "ijazah diterbitkan");

    return res.status(201).json({
      ijazah: toPublicView(row),
      verifyUrl: `${cfg.PUBLIC_VERIFY_BASE_URL}/${docHash}`,
    });
  });

  r.get("/:id/file", canIssue, (req, res) => {
    const row = db.findIjazahById(Number(req.params.id));
    if (!row) return res.status(404).json({ error: "Tidak ditemukan" });
    const file = path.join(vaultDir, `${row.doc_hash}.enc`);
    if (!fs.existsSync(file)) return res.status(404).json({ error: "File tidak ada di vault" });
    const plain = decrypt(fs.readFileSync(file), cfg.VAULT_ENCRYPTION_KEY);
    if (sha256Hex(plain) !== row.doc_hash) {
      securityEvent("vault_integrity_failure", { docHash: row.doc_hash });
      return res.status(500).json({ error: "Integritas file gagal" });
    }
    db.audit(req.user!.sub, "IJAZAH_DOWNLOADED", row.doc_hash, req.ip ?? null);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${row.file_name}"`);
    return res.send(plain);
  });

  r.post("/:id/revoke", canIssue, async (req, res) => {
    const parsed = revokeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Alasan pencabutan minimal 5 karakter" });
    const row = db.findIjazahById(Number(req.params.id));
    if (!row) return res.status(404).json({ error: "Tidak ditemukan" });
    if (row.revoked_at) return res.status(409).json({ error: "Ijazah sudah dicabut" });

    try {
      const { txHash } = await ledger.revoke(row.doc_hash, parsed.data.reason);
      db.markRevoked(row.doc_hash, parsed.data.reason, txHash);
      db.audit(req.user!.sub, "IJAZAH_REVOKED", row.doc_hash, req.ip ?? null, { reason: parsed.data.reason, txHash });
      ijazahOps.inc({ op: "revoke", status: "ok" });
      securityEvent("ijazah_revoked", { by: req.user!.sub, docHash: row.doc_hash }, "warn");
      return res.json({ ijazah: toPublicView(db.findIjazahById(row.id)!) });
    } catch (err) {
      ijazahOps.inc({ op: "revoke", status: "chain_error" });
      logger.error({ err: (err as Error).message }, "gagal revoke di blockchain");
      return res.status(502).json({ error: "Gagal mencabut di blockchain" });
    }
  });

  return r;
}
