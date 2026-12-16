#!/usr/bin/env bash
# Security smoke test terhadap aplikasi yang sedang berjalan (dipakai di tahap DAST).
#   bash scripts/security-smoke.sh http://localhost:8080
set -uo pipefail
BASE="${1:-http://localhost:8080}"
fail=0
pass() { printf '  \033[32mPASS\033[0m %s\n' "$1"; }
bad()  { printf '  \033[31mFAIL\033[0m %s\n' "$1"; fail=1; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
ZERO=$(printf '0%.0s' $(seq 1 64))

echo "[1] Security header"
H=$(curl -sI "$BASE/")
for h in "content-security-policy" "x-frame-options: deny" "x-content-type-options: nosniff" "referrer-policy"; do
  grep -qi "^$h" <<<"$H" && pass "$h" || bad "header $h tidak ada"
done
grep -qi "^server: nginx/" <<<"$H" && bad "versi nginx bocor" || pass "versi server tersembunyi"

echo "[2] Endpoint internal tidak terekspos"
for p in /metrics /readyz /healthz; do [ "$(code "$BASE$p")" = 404 ] && pass "$p -> 404" || bad "$p terekspos"; done

echo "[3] Autentikasi & otorisasi"
for p in /api/ijazah /api/audit /api/auth/users /api/auth/me; do
  [ "$(code "$BASE$p")" = 401 ] && pass "$p tanpa token -> 401" || bad "$p bisa diakses tanpa token"
done
NONE="$(printf '{"alg":"none","typ":"JWT"}' | base64 | tr -d '=\n' | tr '/+' '_-').$(printf '{"sub":"admin","role":"admin"}' | base64 | tr -d '=\n' | tr '/+' '_-')."
[ "$(code -H "Authorization: Bearer $NONE" "$BASE/api/audit")" = 401 ] && pass "JWT alg=none ditolak" || bad "JWT alg=none diterima"
[ "$(code -H "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.e30.ZmFrZQ" "$BASE/api/audit")" = 401 ] && pass "JWT palsu ditolak" || bad "JWT palsu diterima"

echo "[4] Validasi input"
[ "$(code "$BASE/api/verify/'%20OR%201=1--")" = 400 ] && pass "hash berisi SQLi -> 400" || bad "input hash tidak divalidasi"
NOTPDF=".smoke-notpdf.txt"; echo "<script>alert(1)</script>" > "$NOTPDF"; trap 'rm -f .smoke-notpdf.txt' EXIT
[ "$(code -X POST -F "file=@$NOTPDF;type=application/pdf" "$BASE/api/verify")" = 415 ] && pass "file non-PDF -> 415" || bad "file non-PDF diterima"
[ "$(code -X DELETE "$BASE/api/ijazah")" = 403 ] && pass "method DELETE diblokir proxy" || bad "method DELETE tidak diblokir"
r=$(curl -s "$BASE/api/verify/$ZERO"); grep -q NOT_FOUND <<<"$r" && pass "verifikasi publik berjalan" || bad "verifikasi publik error: $r"

echo "[5] Rate limit login (brute force)"
got429=0
for i in $(seq 1 15); do
  c=$(code -X POST -H 'Content-Type: application/json' -d '{"username":"smoke-test-user","password":"salah"}' "$BASE/api/auth/login")
  [ "$c" = 429 ] && { got429=1; break; }
done
[ $got429 = 1 ] && pass "rate limit aktif setelah $i percobaan" || bad "tidak ada rate limit login"

[ $fail = 0 ] && echo "Semua cek keamanan lolos." || { echo "Ada cek keamanan yang gagal."; exit 1; }
