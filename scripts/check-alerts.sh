#!/usr/bin/env bash
# Tampilkan status ke-9 rule alert (Prometheus) dan alert yang sudah sampai di Alertmanager.
#   bash scripts/check-alerts.sh          # sekali
#   bash scripts/check-alerts.sh --watch  # refresh tiap 10 detik (Ctrl+C untuk berhenti)
set -uo pipefail
PROM="${PROM:-http://localhost:9090}"
AM="${AM:-http://localhost:9093}"

show() {
  local rules alerts
  rules=$(curl -s -m 5 "$PROM/api/v1/rules") || { echo "Prometheus tidak bisa dihubungi di $PROM (jalankan: docker compose --profile monitoring up -d)"; return; }
  alerts=$(curl -s -m 5 "$AM/api/v2/alerts" || echo '[]')
  PROM="$PROM" RULES="$rules" ALERTS="$alerts" node -e '
    const c = { firing: "\x1b[31m", pending: "\x1b[33m", inactive: "\x1b[90m" }, r = "\x1b[0m";
    console.log(`\n${new Date().toLocaleTimeString()}  status rule (Prometheus ${process.env.PROM || ""})`);
    for (const g of JSON.parse(process.env.RULES).data.groups) for (const x of g.rules) {
      const a = x.alerts[0];
      console.log(`  ${c[x.state] || ""}${x.state.padEnd(9)}${r} ${x.name.padEnd(24)} ${(x.labels.severity || "").padEnd(9)} ${a ? "sejak " + new Date(a.activeAt).toLocaleTimeString() : ""}`);
    }
    const am = JSON.parse(process.env.ALERTS || "[]").filter(a => a.status.state === "active");
    console.log(`\n  Alertmanager: ${am.length} alert aktif`);
    for (const a of am) console.log(`   - [${a.labels.severity}] ${a.labels.alertname}: ${a.annotations.summary}`);
  '
}

if [ "${1:-}" = "--watch" ]; then
  while true; do clear; show; sleep 10; done
else
  show
fi
