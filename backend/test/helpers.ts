import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { Database } from "../src/db";
import { InMemoryLedger } from "../src/ledger";

export const ADMIN_PASSWORD = "Test-Password-123";

export function makePdf(content = "ijazah"): Buffer {
  return Buffer.from(`%PDF-1.4\n% ${content}\n%%EOF\n`, "latin1");
}

export function setup() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-test-"));
  const cfg = loadConfig({
    NODE_ENV: "test",
    JWT_SECRET: "x".repeat(48),
    VAULT_ENCRYPTION_KEY: "a".repeat(64),
    DATA_DIR: dataDir,
  });
  const db = new Database(":memory:");
  db.createUser("admin", bcrypt.hashSync(ADMIN_PASSWORD, 4), "admin");
  const ledger = new InMemoryLedger();
  const app = createApp({ cfg, db, ledger });

  async function login(username = "admin", password = ADMIN_PASSWORD) {
    const res = await request(app).post("/api/auth/login").send({ username, password });
    return res.body.token as string;
  }

  return { app, db, ledger, cfg, dataDir, login };
}

export const sampleMeta = {
  nomorIjazah: "UNIV/2026/0001",
  nama: "Budi Santoso",
  nim: "2210511001",
  prodi: "Informatika",
  tanggalLulus: "2026-08-20",
};
