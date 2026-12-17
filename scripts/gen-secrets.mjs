#!/usr/bin/env node
// Membuat secret acak di ./secrets (di-.gitignore). Jalankan sekali: `node scripts/gen-secrets.mjs`
// --force            : rotasi semua secret
// --rotate <file>    : rotasi satu secret, misal --rotate jwt_secret.txt (dipakai playbook containment)
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// fileURLToPath men-decode %20 dll., jadi aman untuk path berisi spasi (mis. "devsecop new")
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "secrets");
const force = process.argv.includes("--force");
const rotateIdx = process.argv.indexOf("--rotate");
const rotate = rotateIdx > -1 ? process.argv[rotateIdx + 1] : null;
fs.mkdirSync(dir, { recursive: true });

const strongPassword = () => {
  // pastikan ada huruf besar, kecil, angka
  const base = randomBytes(18).toString("base64url");
  return `Va${base}9z`;
};

const secrets = {
  "jwt_secret.txt": () => randomBytes(48).toString("base64url"),
  "vault_encryption_key.txt": () => randomBytes(32).toString("hex"),
  "admin_password.txt": strongPassword,
  "grafana_admin_password.txt": strongPassword,
};

for (const [name, gen] of Object.entries(secrets)) {
  const file = path.join(dir, name);
  if (rotate && name !== rotate) continue;
  if (fs.existsSync(file) && !force && !rotate) {
    console.log(`skip  ${name} (sudah ada)`);
    continue;
  }
  fs.writeFileSync(file, gen(), { mode: 0o600 });
  console.log(`buat  ${name}`);
}
console.log(`\nSecret ada di ${dir}. Password admin awal: lihat secrets/admin_password.txt`);
