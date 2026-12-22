import client from "prom-client";

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry, prefix: "vault_" });

export const httpDuration = new client.Histogram({
  name: "vault_http_request_duration_seconds",
  help: "Durasi request HTTP",
  labelNames: ["method", "route", "status"],
  buckets: [0.01, 0.05, 0.1, 0.3, 0.5, 1, 2, 5],
  registers: [registry],
});

export const loginFailures = new client.Counter({
  name: "vault_login_failures_total",
  help: "Jumlah login gagal (indikasi brute force)",
  labelNames: ["reason"],
  registers: [registry],
});

export const authzDenied = new client.Counter({
  name: "vault_authz_denied_total",
  help: "Akses ditolak (token tidak valid / role tidak cukup)",
  labelNames: ["reason"],
  registers: [registry],
});

export const verifications = new client.Counter({
  name: "vault_verifications_total",
  help: "Jumlah verifikasi ijazah berdasarkan hasil",
  labelNames: ["result"],
  registers: [registry],
});

export const ijazahOps = new client.Counter({
  name: "vault_ijazah_operations_total",
  help: "Operasi penerbitan/pencabutan ijazah",
  labelNames: ["op", "status"],
  registers: [registry],
});

export const chainUp = new client.Gauge({
  name: "vault_chain_up",
  help: "1 kalau node blockchain dan kontrak bisa dijangkau",
  registers: [registry],
});

// Inisialisasi semua kombinasi label ke 0. Counter berlabel baru muncul saat pertama kali
// bertambah; kalau serangan cepat (puluhan request dalam 1-2 detik) terjadi di antara dua
// scrape, Prometheus melihat nilai pertama sudah tinggi dan increase() = 0 -> alert tidak
// menyala. Dengan baseline 0, lonjakan pertama pun terdeteksi.
for (const reason of ["rate_limited", "invalid_input", "locked", "bad_password", "unknown_user"]) {
  loginFailures.inc({ reason }, 0);
}
for (const reason of ["missing_token", "forbidden_role", "invalid_token"]) {
  authzDenied.inc({ reason }, 0);
}
for (const result of ["VALID", "REVOKED", "NOT_FOUND", "TAMPERED"]) {
  verifications.inc({ result }, 0);
}
for (const op of ["issue", "revoke"]) {
  for (const status of ["ok", "chain_error"]) ijazahOps.inc({ op, status }, 0);
}
