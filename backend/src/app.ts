import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { requireAuth } from "./auth";
import type { Config } from "./config";
import type { Database } from "./db";
import type { Ledger } from "./ledger";
import { logger } from "./logger";
import { chainUp, httpDuration, registry } from "./metrics";
import { authRouter } from "./routes/auth";
import { ijazahRouter } from "./routes/ijazah";
import { verifyRouter } from "./routes/verify";

export interface AppDeps {
  cfg: Config;
  db: Database;
  ledger: Ledger;
}

export function createApp(deps: AppDeps) {
  const { cfg, db, ledger } = deps;
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1); // di belakang nginx
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: "same-origin" },
    }),
  );
  app.use(cors({ origin: cfg.CORS_ORIGIN.split(","), methods: ["GET", "POST"], maxAge: 600 }));
  app.use(express.json({ limit: "20kb" }));
  if (cfg.NODE_ENV !== "test") {
    app.use(
      pinoHttp({
        logger,
        autoLogging: { ignore: (req) => req.url === "/healthz" || req.url === "/metrics" },
        serializers: {
          req: (req) => ({ method: req.method, url: req.url, ip: req.remoteAddress }),
        },
      }),
    );
  }

  app.use((req, res, next) => {
    const end = httpDuration.startTimer();
    res.on("finish", () => {
      const route = req.route?.path ? `${req.baseUrl}${req.route.path}` : req.baseUrl || "unmatched";
      end({ method: req.method, route, status: String(res.statusCode) });
    });
    next();
  });

  // Liveness: proses hidup. Readiness: DB + blockchain siap.
  app.get("/healthz", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/readyz", async (_req, res) => {
    const chain = await ledger.health();
    chainUp.set(chain.ok ? 1 : 0);
    const dbOk = db.ping();
    res.status(chain.ok && dbOk ? 200 : 503).json({ db: dbOk, chain });
  });
  app.get("/metrics", async (_req, res) => {
    const chain = await ledger.health();
    chainUp.set(chain.ok ? 1 : 0);
    res.setHeader("Content-Type", registry.contentType);
    res.send(await registry.metrics());
  });

  app.use("/api/auth", authRouter(deps));
  app.use("/api/ijazah", ijazahRouter(deps));
  app.use("/api/verify", verifyRouter(deps));
  app.get("/api/audit", requireAuth(cfg, ["admin"]), (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    res.json({ items: db.listAudit(limit) });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // Error handler: tidak membocorkan stack trace ke client.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError) return res.status(400).json({ error: "JSON tidak valid" });
    logger.error({ err, path: req.path }, "unhandled error");
    return res.status(500).json({ error: "Terjadi kesalahan internal" });
  });

  return app;
}
