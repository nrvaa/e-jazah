import { Router } from "express";
import rateLimit from "express-rate-limit";
import type { AppDeps } from "../app";
import { maskNim, metadataHash, sha256Hex } from "../crypto";
import { logger, securityEvent } from "../logger";
import { verifications } from "../metrics";
import { isPdf, pdfUpload } from "./ijazah";

export type VerifyStatus = "VALID" | "REVOKED" | "NOT_FOUND" | "TAMPERED";

export function verifyRouter({ cfg, db, ledger }: AppDeps) {
  const r = Router();
  r.use(
    rateLimit({
      windowMs: 60 * 1000,
      limit: cfg.NODE_ENV === "test" || cfg.RATE_LIMIT_DISABLED ? 100_000 : 60,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    }),
  );

  async function check(docHash: string) {
    const chain = await ledger.verify(docHash);
    const row = db.findIjazahByHash(docHash);
    let status: VerifyStatus;
    if (!chain.exists) status = "NOT_FOUND";
    else if (chain.revoked) status = "REVOKED";
    else if (row && metadataHash({
      nomorIjazah: row.nomor_ijazah,
      nama: row.nama,
      nim: row.nim,
      prodi: row.prodi,
      tanggalLulus: row.tanggal_lulus,
    }) !== chain.metaHash) status = "TAMPERED"; // data off-chain diubah tanpa lewat blockchain
    else status = "VALID";

    verifications.inc({ result: status });
    if (status === "TAMPERED") securityEvent("metadata_tampered", { docHash });

    return {
      status,
      docHash,
      onChain: {
        issuer: chain.issuer,
        issuedAt: chain.issuedAt ? new Date(chain.issuedAt * 1000).toISOString() : null,
        revokedAt: chain.revokedAt ? new Date(chain.revokedAt * 1000).toISOString() : null,
      },
      // Hanya data minimum yang ditampilkan ke publik; NIM disamarkan.
      ijazah:
        row && status !== "NOT_FOUND"
          ? {
              nomorIjazah: row.nomor_ijazah,
              nama: row.nama,
              nim: maskNim(row.nim),
              prodi: row.prodi,
              tanggalLulus: row.tanggal_lulus,
              revokeReason: status === "REVOKED" ? row.revoke_reason : null,
            }
          : null,
    };
  }

  r.get("/:hash", async (req, res) => {
    const hash = req.params.hash.toLowerCase().replace(/^0x/, "");
    if (!/^[0-9a-f]{64}$/.test(hash)) return res.status(400).json({ error: "Hash harus SHA-256 (64 karakter hex)" });
    try {
      return res.json(await check(hash));
    } catch (err) {
      logger.error({ err: (err as Error).message }, "verifikasi gagal");
      return res.status(503).json({ error: "Blockchain tidak dapat dijangkau" });
    }
  });

  r.post("/", pdfUpload(cfg.MAX_UPLOAD_MB), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Unggah file PDF" });
    if (!isPdf(req.file.buffer)) return res.status(415).json({ error: "File harus PDF" });
    try {
      return res.json(await check(sha256Hex(req.file.buffer)));
    } catch (err) {
      logger.error({ err: (err as Error).message }, "verifikasi gagal");
      return res.status(503).json({ error: "Blockchain tidak dapat dijangkau" });
    }
  });

  return r;
}
