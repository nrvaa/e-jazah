import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { Config } from "./config";
import type { Role } from "./db";
import { securityEvent } from "./logger";
import { authzDenied } from "./metrics";

export interface AuthUser {
  sub: string;
  role: Role;
}

declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
  }
}

export function signToken(cfg: Config, user: AuthUser): string {
  return jwt.sign({ role: user.role }, cfg.JWT_SECRET, {
    subject: user.sub,
    expiresIn: cfg.JWT_TTL as jwt.SignOptions["expiresIn"],
    algorithm: "HS256",
    issuer: "vault-ijazah",
    audience: "vault-ijazah-ui",
  });
}

export function requireAuth(cfg: Config, roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) {
      authzDenied.inc({ reason: "missing_token" });
      return res.status(401).json({ error: "Butuh autentikasi" });
    }
    try {
      const payload = jwt.verify(token, cfg.JWT_SECRET, {
        algorithms: ["HS256"],
        issuer: "vault-ijazah",
        audience: "vault-ijazah-ui",
      }) as jwt.JwtPayload;
      const user: AuthUser = { sub: String(payload.sub), role: payload.role as Role };
      if (!roles.includes(user.role)) {
        authzDenied.inc({ reason: "forbidden_role" });
        securityEvent("authz_denied", { user: user.sub, role: user.role, path: req.path, ip: req.ip });
        return res.status(403).json({ error: "Akses ditolak" });
      }
      req.user = user;
      return next();
    } catch {
      authzDenied.inc({ reason: "invalid_token" });
      securityEvent("invalid_token", { path: req.path, ip: req.ip });
      return res.status(401).json({ error: "Token tidak valid atau kedaluwarsa" });
    }
  };
}
