#!/usr/bin/env bash
# DAST lokal dengan OWASP ZAP, setara job "DAST - OWASP ZAP" di pipeline. HANYA untuk stack lokal milik sendiri.
#
#   bash scripts/zap-scan.sh baseline   # pasif: jelajahi UI lewat nginx, cek header/cookie/info leak (±2 menit)
#   bash scripts/zap-scan.sh api        # aktif: serang semua endpoint dari docs/openapi.yaml dengan token admin (±5 menit)
#   bash scripts/zap-scan.sh all        # keduanya
#
# Laporan: reports/zap-baseline.html dan reports/zap-api.html (folder reports/ di-ignore git).
# ZAP keluar dengan kode 1 bila ada temuan FAIL (lihat .zap/rules.tsv), 2 bila hanya WARN.
set -uo pipefail
cd "$(dirname "$0")/.."
ZAP_IMAGE=zaproxy/zap-stable:2.16.1
mkdir -p reports && chmod 777 reports 2>/dev/null
# Git Bash (Windows): path volume harus berbentuk C:/..., dan argumen /zap/... jangan dikonversi.
export MSYS_NO_PATHCONV=1
WRK=$(pwd -W 2>/dev/null || pwd)
rc_total=0

result() {
  case $1 in
    0) echo "  Hasil: LULUS, tidak ada temuan FAIL (WARN, kalau ada, tercantum di atas)" ;;
    2) echo "  Hasil: LULUS dengan peringatan (WARN), tidak ada temuan berisiko tinggi" ;;
    1) echo "  Hasil: GAGAL, ada temuan FAIL. Di pipeline, tahap ini akan menghentikan deploy"; rc_total=1 ;;
    *) echo "  Hasil: ZAP error (kode $1)"; rc_total=1 ;;
  esac
}

baseline() {
  echo "== ZAP baseline (pasif) -> http://frontend:8080 lewat jaringan edge"
  docker run --rm --network ijazah-chain_edge -v "$WRK:/zap/wrk:rw" -u zap "$ZAP_IMAGE" \
    zap-baseline.py -t http://frontend:8080 -c .zap/rules.tsv \
    -r reports/zap-baseline.html -J reports/zap-baseline.json -I
  result $?
}

backend_healthy() {
  for _ in $(seq 1 30); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' ijazah-chain-backend-1 2>/dev/null)" = healthy ] && return 0
    sleep 2
  done
  echo "  backend tidak sehat"; return 1
}

restore() {
  echo "== Memulihkan: rate limit dinyalakan lagi, kunci akun admin dibuka"
  docker compose up -d --no-build --no-deps backend >/dev/null 2>&1
  backend_healthy && docker compose exec -T backend node --no-warnings -e \
    "new (require('node:sqlite').DatabaseSync)('/data/vault.db').exec(\"UPDATE users SET failed_attempts=0, locked_until=NULL WHERE username='admin'\")" \
    && echo "  selesai"
}

api() {
  echo "== ZAP API scan (aktif + terautentikasi) -> http://backend:4000"
  # Rate limit dimatikan sementara: respon 429 membuat ZAP salah menyimpulkan SQL injection.
  # Rate limit sendiri diuji terpisah oleh scripts/security-smoke.sh.
  trap restore EXIT
  RATE_LIMIT_DISABLED=true docker compose up -d --no-build --no-deps backend >/dev/null 2>&1
  backend_healthy || return 1
  local token
  token=$(docker compose exec -T -e PW="$(cat secrets/admin_password.txt)" backend node -e \
    "fetch('http://localhost:4000/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'admin',password:process.env.PW})}).then(r=>r.json()).then(j=>console.log(j.token||''))")
  [ -z "$token" ] && { echo "  Login admin gagal"; return 1; }
  docker run --rm --network ijazah-chain_app -v "$WRK:/zap/wrk:rw" -u zap \
    -e ZAP_AUTH_HEADER=Authorization -e ZAP_AUTH_HEADER_VALUE="Bearer $token" "$ZAP_IMAGE" \
    zap-api-scan.py -t /zap/wrk/docs/openapi.yaml -f openapi -O http://backend:4000 \
    -c .zap/rules.tsv -r reports/zap-api.html -J reports/zap-api.json -I
  result $?
}

case "${1:-}" in
  baseline) baseline ;;
  api) api ;;
  all) baseline; api ;;
  *) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
echo
echo "Laporan HTML: $(ls reports/zap-*.html 2>/dev/null | tr '\n' ' ')"
exit $rc_total
