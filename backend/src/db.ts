import fs from "node:fs";
import path from "node:path";
// node:sqlite bawaan Node >= 22.13, tanpa dependency native.
import { DatabaseSync } from "node:sqlite";

export type Role = "admin" | "issuer";

export interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  role: Role;
  failed_attempts: number;
  locked_until: number | null;
  created_at: string;
}

export interface IjazahRow {
  id: number;
  doc_hash: string;
  meta_hash: string;
  nomor_ijazah: string;
  nama: string;
  nim: string;
  prodi: string;
  tanggal_lulus: string;
  file_name: string;
  tx_hash: string;
  issued_by: string;
  issued_at: string;
  revoked_at: string | null;
  revoke_reason: string | null;
  revoke_tx_hash: string | null;
}

export interface AuditRow {
  id: number;
  at: string;
  actor: string;
  action: string;
  target: string | null;
  ip: string | null;
  details: string | null;
}

export class Database {
  readonly db: DatabaseSync;

  constructor(file: string) {
    if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.migrate();
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin','issuer')),
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until INTEGER,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      CREATE TABLE IF NOT EXISTS ijazah (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        doc_hash TEXT NOT NULL UNIQUE,
        meta_hash TEXT NOT NULL,
        nomor_ijazah TEXT NOT NULL UNIQUE,
        nama TEXT NOT NULL,
        nim TEXT NOT NULL,
        prodi TEXT NOT NULL,
        tanggal_lulus TEXT NOT NULL,
        file_name TEXT NOT NULL,
        tx_hash TEXT NOT NULL,
        issued_by TEXT NOT NULL,
        issued_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        revoked_at TEXT,
        revoke_reason TEXT,
        revoke_tx_hash TEXT
      );
      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        target TEXT,
        ip TEXT,
        details TEXT
      );
    `);
  }

  // ---- users ----
  findUser(username: string): UserRow | undefined {
    return this.db.prepare("SELECT * FROM users WHERE username = ?").get(username) as UserRow | undefined;
  }

  listUsers(): Omit<UserRow, "password_hash">[] {
    return this.db
      .prepare("SELECT id, username, role, failed_attempts, locked_until, created_at FROM users ORDER BY id")
      .all() as unknown as Omit<UserRow, "password_hash">[];
  }

  createUser(username: string, passwordHash: string, role: Role) {
    this.db.prepare("INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)").run(username, passwordHash, role);
  }

  recordLoginFailure(username: string, maxAttempts: number, lockMs: number) {
    const u = this.findUser(username);
    if (!u) return;
    const attempts = u.failed_attempts + 1;
    const lockedUntil = attempts >= maxAttempts ? Date.now() + lockMs : null;
    this.db
      .prepare("UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?")
      .run(lockedUntil ? 0 : attempts, lockedUntil, u.id);
  }

  resetLoginFailures(username: string) {
    this.db.prepare("UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE username = ?").run(username);
  }

  // ---- ijazah ----
  insertIjazah(r: Omit<IjazahRow, "id" | "issued_at" | "revoked_at" | "revoke_reason" | "revoke_tx_hash">) {
    this.db
      .prepare(
        `INSERT INTO ijazah (doc_hash, meta_hash, nomor_ijazah, nama, nim, prodi, tanggal_lulus, file_name, tx_hash, issued_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(r.doc_hash, r.meta_hash, r.nomor_ijazah, r.nama, r.nim, r.prodi, r.tanggal_lulus, r.file_name, r.tx_hash, r.issued_by);
    return this.findIjazahByHash(r.doc_hash)!;
  }

  findIjazahByHash(docHash: string): IjazahRow | undefined {
    return this.db.prepare("SELECT * FROM ijazah WHERE doc_hash = ?").get(docHash) as IjazahRow | undefined;
  }

  findIjazahById(id: number): IjazahRow | undefined {
    return this.db.prepare("SELECT * FROM ijazah WHERE id = ?").get(id) as IjazahRow | undefined;
  }

  findIjazahByNomor(nomor: string): IjazahRow | undefined {
    return this.db.prepare("SELECT * FROM ijazah WHERE nomor_ijazah = ?").get(nomor) as IjazahRow | undefined;
  }

  listIjazah(limit = 100, offset = 0): IjazahRow[] {
    return this.db
      .prepare("SELECT * FROM ijazah ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(limit, offset) as unknown as IjazahRow[];
  }

  markRevoked(docHash: string, reason: string, txHash: string) {
    this.db
      .prepare(
        "UPDATE ijazah SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), revoke_reason = ?, revoke_tx_hash = ? WHERE doc_hash = ?",
      )
      .run(reason, txHash, docHash);
  }

  // ---- audit ----
  audit(actor: string, action: string, target: string | null, ip: string | null, details?: Record<string, unknown>) {
    this.db
      .prepare("INSERT INTO audit_log (actor, action, target, ip, details) VALUES (?, ?, ?, ?, ?)")
      .run(actor, action, target, ip, details ? JSON.stringify(details) : null);
  }

  listAudit(limit = 200): AuditRow[] {
    return this.db.prepare("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?").all(limit) as unknown as AuditRow[];
  }

  ping(): boolean {
    return (this.db.prepare("SELECT 1 AS ok").get() as { ok: number }).ok === 1;
  }
}
