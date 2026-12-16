import path from "node:path";
import bcrypt from "bcryptjs";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { Database } from "./db";
import { EthersLedger } from "./ledger";
import { logger } from "./logger";

async function main() {
  const cfg = loadConfig();
  const db = new Database(path.join(cfg.DATA_DIR, "vault.db"));

  // Seed admin pertama dari env (sekali saja). Password tidak pernah ditulis ke log.
  if (!db.findUser(cfg.ADMIN_USERNAME)) {
    if (!cfg.ADMIN_PASSWORD) throw new Error("ADMIN_PASSWORD wajib diisi untuk membuat admin pertama");
    db.createUser(cfg.ADMIN_USERNAME, await bcrypt.hash(cfg.ADMIN_PASSWORD, 12), "admin");
    logger.info({ user: cfg.ADMIN_USERNAME }, "admin awal dibuat");
  }

  if (cfg.RATE_LIMIT_DISABLED) logger.warn("RATE_LIMIT_DISABLED=true: rate limit aplikasi mati (hanya untuk DAST)");
  const ledger = new EthersLedger(cfg);
  const app = createApp({ cfg, db, ledger });
  const server = app.listen(cfg.PORT, () => logger.info({ port: cfg.PORT }, "vault-ijazah backend siap"));

  const shutdown = (signal: string) => {
    logger.info({ signal }, "shutdown");
    server.close(() => {
      db.db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  logger.fatal({ err: (err as Error).message }, "gagal start");
  process.exit(1);
});
