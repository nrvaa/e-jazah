import fs from "node:fs";
import { z } from "zod";

const hex32 = /^[0-9a-fA-F]{64}$/;

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  CORS_ORIGIN: z.string().default("http://localhost:8080"),
  PUBLIC_VERIFY_BASE_URL: z.string().url().default("http://localhost:8080/verify"),

  JWT_SECRET: z.string().min(32, "JWT_SECRET minimal 32 karakter"),
  JWT_TTL: z.string().default("1h"),
  VAULT_ENCRYPTION_KEY: z.string().regex(hex32, "VAULT_ENCRYPTION_KEY harus 64 karakter hex (32 byte)"),

  ADMIN_USERNAME: z.string().min(3).default("admin"),
  ADMIN_PASSWORD: z.string().min(12, "ADMIN_PASSWORD minimal 12 karakter").optional(),

  DATA_DIR: z.string().default("./data"),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(20).default(5),
  /** Hanya untuk DAST: scanner otomatis terganggu rate limit (respon 429 dianggap perubahan hasil). Jangan aktifkan di produksi. */
  RATE_LIMIT_DISABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  RPC_URL: z.string().url().default("http://127.0.0.1:8545"),
  DEPLOYMENT_FILE: z.string().default("../contracts/deployments/localchain.json"),
  /** Opsional. Kalau kosong, backend memakai akun unlocked di node lokal (SIGNER_INDEX). */
  SIGNER_PRIVATE_KEY: z.string().optional(),
  SIGNER_INDEX: z.coerce.number().int().min(0).default(0),
});

export type Config = z.infer<typeof schema>;

const SECRET_KEYS = ["JWT_SECRET", "VAULT_ENCRYPTION_KEY", "ADMIN_PASSWORD", "SIGNER_PRIVATE_KEY"] as const;

/**
 * Secret dibaca dari file kalau tersedia (KEY_FILE), sesuai pola Docker secrets / K8s Secret volume.
 * Dengan begitu secret tidak muncul di `docker inspect` atau `env` proses.
 */
function resolveSecretFiles(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = { ...env };
  for (const key of SECRET_KEYS) {
    const file = env[`${key}_FILE`];
    if (file) out[key] = fs.readFileSync(file, "utf8").trim();
  }
  return out;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(resolveSecretFiles(env));
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Konfigurasi tidak valid: ${issues}`);
  }
  return parsed.data;
}
