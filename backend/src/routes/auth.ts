import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { requireAuth, signToken } from "../auth";
import type { AppDeps } from "../app";
import { securityEvent } from "../logger";
import { loginFailures } from "../metrics";

const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;
// Hash dummy supaya waktu respon sama untuk user yang tidak ada (mencegah user enumeration).
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", 10);

// Pola username yang sama dipakai saat login dan pembuatan akun, sehingga input penyerang
// (misal payload XSS) tidak pernah tersimpan ke audit log.
const USERNAME = /^[a-zA-Z0-9._-]{3,64}$/;

const loginSchema = z.object({
  username: z.string().trim().regex(USERNAME),
  password: z.string().min(1).max(256),
});

const createUserSchema = z.object({
  username: z.string().trim().regex(USERNAME, "username hanya huruf, angka, titik, garis bawah, strip"),
  password: z
    .string()
    .min(12, "password minimal 12 karakter")
    .max(256)
    .regex(/[A-Z]/, "harus ada huruf besar")
    .regex(/[a-z]/, "harus ada huruf kecil")
    .regex(/[0-9]/, "harus ada angka"),
  role: z.enum(["admin", "issuer"]),
});

export function authRouter({ cfg, db }: AppDeps) {
  const r = Router();

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: cfg.NODE_ENV === "test" || cfg.RATE_LIMIT_DISABLED ? 100_000 : 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (req, res) => {
      securityEvent("login_rate_limited", { ip: req.ip });
      loginFailures.inc({ reason: "rate_limited" });
      res.status(429).json({ error: "Terlalu banyak percobaan login, coba lagi nanti" });
    },
  });

  r.post("/login", loginLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      loginFailures.inc({ reason: "invalid_input" });
      securityEvent("login_invalid_input", { ip: req.ip });
      return res.status(401).json({ error: "Username atau password salah" });
    }
    const { username, password } = parsed.data;
    const user = db.findUser(username);

    if (user?.locked_until && user.locked_until > Date.now()) {
      loginFailures.inc({ reason: "locked" });
      securityEvent("login_locked", { user: username, ip: req.ip });
      return res.status(423).json({ error: "Akun dikunci sementara karena terlalu banyak login gagal" });
    }

    const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok) {
      loginFailures.inc({ reason: user ? "bad_password" : "unknown_user" });
      if (user) db.recordLoginFailure(username, MAX_ATTEMPTS, LOCK_MS);
      db.audit(username, "LOGIN_FAILED", null, req.ip ?? null);
      securityEvent("login_failed", { user: username, ip: req.ip });
      return res.status(401).json({ error: "Username atau password salah" });
    }

    db.resetLoginFailures(username);
    db.audit(username, "LOGIN_SUCCESS", null, req.ip ?? null);
    securityEvent("login_success", { user: username, ip: req.ip }, "info");
    const token = signToken(cfg, { sub: user.username, role: user.role });
    return res.json({ token, user: { username: user.username, role: user.role } });
  });

  r.get("/me", requireAuth(cfg, ["admin", "issuer"]), (req, res) => {
    res.json({ user: { username: req.user!.sub, role: req.user!.role } });
  });

  r.get("/users", requireAuth(cfg, ["admin"]), (_req, res) => {
    res.json({ users: db.listUsers() });
  });

  r.post("/users", requireAuth(cfg, ["admin"]), async (req, res) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join(", ") });
    const { username, password, role } = parsed.data;
    if (db.findUser(username)) return res.status(409).json({ error: "Username sudah dipakai" });
    db.createUser(username, await bcrypt.hash(password, 12), role);
    db.audit(req.user!.sub, "USER_CREATED", username, req.ip ?? null, { role });
    securityEvent("user_created", { by: req.user!.sub, user: username, role }, "info");
    return res.status(201).json({ user: { username, role } });
  });

  return r;
}
