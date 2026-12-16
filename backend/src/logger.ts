import pino from "pino";

// Log JSON ke stdout -> dikumpulkan Filebeat ke Elasticsearch (atau agen Wazuh).
// Field sensitif selalu di-redact.
export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { service: "vault-ijazah-backend" },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "password",
      "*.password",
      "token",
      "*.token",
      "privateKey",
    ],
    censor: "[REDACTED]",
  },
});

/** Event keamanan (login gagal, akses ditolak, revoke, dll) diberi tanda security=true agar mudah difilter di SIEM. */
export function securityEvent(event: string, details: Record<string, unknown>, level: "info" | "warn" = "warn") {
  logger[level]({ security: true, event, ...details }, `security:${event}`);
}
