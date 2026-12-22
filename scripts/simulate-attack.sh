#!/usr/bin/env bash
# Simulasi serangan/gangguan untuk membuktikan alert Prometheus menyala. HANYA untuk stack lokal milik sendiri.
#
#   bash scripts/simulate-attack.sh <skenario>
#
# Skenario keamanan (lewat nginx :8080, seperti penyerang sungguhan):
#   bruteforce     30 login gagal selama ~75 detik            -> BruteForceLogin
#   unauthorized   30 request tanpa token / token palsu        -> UnauthorizedAccessSpike
#   forged         20 verifikasi hash ijazah palsu             -> ForgedDiplomaAttempts
#   tamper         ubah nama ijazah langsung di database       -> MetadataTampered
#   revoke         terbitkan lalu cabut 6 ijazah simulasi      -> MassRevocation
#   security       kelima skenario di atas berurutan
# Skenario ketersediaan (butuh docker, memulihkan diri otomatis, juga saat Ctrl+C):
#   backend-down   matikan backend sampai BackendDown firing
#   chain-down     putus jaringan blockchain 7,5 menit sambil pengguna memverifikasi
#                  -> BlockchainUnreachable, HighErrorRate, SlowResponses
#
#   pulihkan       sambungkan lagi jaringan blockchain kalau chain-down terhenti di tengah
#                  (laptop mati/sleep) dan aplikasi gagal verifikasi
#
# Cek hasilnya: bash scripts/check-alerts.sh --watch  (atau buka http://localhost:9093)
set -uo pipefail
cd "$(dirname "$0")/.."
BASE="${BASE:-http://localhost:8080}"
PROM="${PROM:-http://localhost:9090}"
step() { printf '\n\033[1;33m== %s\033[0m\n' "$*"; }
code() { curl -s -o /dev/null -m 20 -w '%{http_code}' "$@"; }
tally() { sort | uniq -c | awk '{printf "  HTTP %s x%s\n", $2, $1}'; }
randhex() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
json() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const j=JSON.parse(s);console.log(($1)??'')}catch{console.log('')}})"; }

login_admin() {
  local pass; pass=$(cat secrets/admin_password.txt)
  TOKEN=$(curl -s -H 'content-type: application/json' \
    -d "{\"username\":\"admin\",\"password\":\"$pass\"}" "$BASE/api/auth/login" | json 'j.token')
  if [ -z "$TOKEN" ]; then
    echo "  Login admin gagal (kemungkinan kena rate limit login nginx setelah brute force; tunggu 1 menit)."; exit 1
  fi
}

# Terbitkan 1 ijazah simulasi; cetak "id docHash"
issue() {
  local n=$1 nama=$2 f; f=$(mktemp); local run; run=$(date +%s)
  printf '%%PDF-1.4\n%% simulasi %s-%s\n%%%%EOF\n' "$run" "$n" > "$f"
  # Git Bash (Windows): curl native tidak bisa membaca path /tmp/... di argumen -F, ubah ke C:/...
  local fp="$f"; command -v cygpath >/dev/null && fp=$(cygpath -m "$f")
  curl -s -H "authorization: Bearer $TOKEN" -F "file=@$fp;type=application/pdf" \
    -F "nomorIjazah=SIMULASI/$run/$n" -F "nama=$nama" -F "nim=SIM${run: -6}$n" \
    -F "prodi=Simulasi Serangan" -F "tanggalLulus=2026-08-17" "$BASE/api/ijazah" \
    | json '(j.ijazah?j.ijazah.id+" "+j.ijazah.docHash:"")'
  rm -f "$f"
}

bruteforce() {
  step "Brute force login: 30 tebakan password untuk user 'attacker' selama ~75 detik"
  for i in $(seq 1 30); do
    code -H 'content-type: application/json' -d "{\"username\":\"attacker\",\"password\":\"tebak$i\"}" "$BASE/api/auth/login"; echo
    sleep 2.5
  done | tally
  echo "  401 = ditolak backend (tercatat sebagai login gagal), 429 = diblok rate limit nginx"
}

unauthorized() {
  step "Akses API admin tanpa token dan dengan token palsu (alg=none)"
  for i in $(seq 1 15); do code "$BASE/api/ijazah"; echo; done | tally
  # Token palsu tanpa tanda tangan dirakit saat berjalan (bukan literal) agar tidak dianggap secret oleh Gitleaks.
  local none; none="$(printf '{"alg":"none"}' | base64 | tr -d '=\n' | tr '/+' '_-').$(printf '{"sub":"admin"}' | base64 | tr -d '=\n' | tr '/+' '_-')."
  for i in $(seq 1 15); do code -H "authorization: Bearer $none" "$BASE/api/audit"; echo; done | tally
}

forged() {
  step "Verifikasi 20 ijazah palsu (hash acak yang tidak tercatat di blockchain)"
  for i in $(seq 1 20); do curl -s -m 20 "$BASE/api/verify/$(randhex)" | json 'j.status'; done | sort | uniq -c
}

tamper() {
  step "Orang dalam mengubah nama ijazah langsung di database (tanpa lewat blockchain)"
  login_admin
  read -r id hash <<<"$(issue 1 'Simulasi Asli')"
  [ -z "${hash:-}" ] && { echo "  Gagal menerbitkan ijazah simulasi"; return 1; }
  echo "  ijazah simulasi id=$id, status awal: $(curl -s "$BASE/api/verify/$hash" | json 'j.status')"
  docker compose exec -T backend node --no-warnings -e \
    "new (require('node:sqlite').DatabaseSync)('/data/vault.db').prepare(\"UPDATE ijazah SET nama='Orang Lain' WHERE doc_hash=?\").run('$hash')"
  echo "  setelah nama diubah di database, status: $(curl -s "$BASE/api/verify/$hash" | json 'j.status')"
  docker compose exec -T backend node --no-warnings -e \
    "new (require('node:sqlite').DatabaseSync)('/data/vault.db').prepare(\"UPDATE ijazah SET nama='Simulasi Asli' WHERE doc_hash=?\").run('$hash')"
  echo "  (nama dikembalikan, status sekarang: $(curl -s "$BASE/api/verify/$hash" | json 'j.status'))"
}

revoke() {
  step "Pencabutan massal: akun admin 'dibajak', 6 ijazah simulasi dicabut"
  login_admin
  local ids=() nama
  for nama in Ani Budi Citra Dewi Eko Fajar; do
    read -r id _ <<<"$(issue "${#ids[@]}" "Simulasi $nama")"
    [ -n "${id:-}" ] && ids+=("$id")
  done
  echo "  terbit: ${#ids[@]} ijazah simulasi (id ${ids[*]})"
  for id in "${ids[@]}"; do
    code -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
      -d '{"reason":"Simulasi pencabutan massal"}' "$BASE/api/ijazah/$id/revoke"; echo
  done | tally
}

alert_state() {
  curl -s "$PROM/api/v1/rules" | json "j.data.groups.flatMap(g=>g.rules).find(r=>r.name==='$1')?.state"
}

backend_down() {
  step "Backend dimatikan (simulasi crash / DoS yang berhasil)"
  trap 'docker compose start backend >/dev/null 2>&1; echo "  backend dinyalakan lagi"' EXIT
  docker compose stop backend >/dev/null 2>&1
  for i in $(seq 1 16); do
    sleep 15; s=$(alert_state BackendDown); echo "  $(date +%T) BackendDown=$s"
    [ "$s" = firing ] && break
  done
}

chain_down() {
  local c; c=$(docker compose ps -q chain)
  [ -z "$c" ] && { echo "  container chain tidak jalan"; return 1; }
  step "Jaringan node blockchain diputus 7,5 menit, pengguna tetap mencoba verifikasi"
  trap "docker network connect --alias chain ijazah-chain_chain $c 2>/dev/null; echo '  jaringan blockchain dipulihkan'" EXIT
  docker network disconnect ijazah-chain_chain "$c"
  local hash; hash=$(randhex)
  ( end=$(( $(date +%s) + 450 )); while [ "$(date +%s)" -lt "$end" ]; do code "$BASE/api/verify/$hash" >/dev/null & sleep 1.5; done; wait ) &
  for m in 1 2 3 4 5 6 7; do
    sleep 60
    echo "  $(date +%T) BlockchainUnreachable=$(alert_state BlockchainUnreachable) HighErrorRate=$(alert_state HighErrorRate) SlowResponses=$(alert_state SlowResponses)"
  done
  wait
}

pulihkan() {
  step "Memulihkan jaringan node blockchain"
  local c; c=$(docker compose ps -q chain)
  if docker inspect "$c" --format "{{json .NetworkSettings.Networks}}" | grep -q ijazah-chain_chain; then
    echo "  jaringan blockchain sudah tersambung, tidak ada yang perlu dipulihkan"
  else
    docker network connect --alias chain ijazah-chain_chain "$c" && echo "  jaringan blockchain tersambung kembali"
  fi
}

case "${1:-}" in
  bruteforce) bruteforce ;;
  unauthorized) unauthorized ;;
  forged) forged ;;
  tamper) tamper ;;
  revoke) revoke ;;
  # brute force terakhir: setelahnya login dari IP yang sama diblok rate limit nginx ~1 menit
  security) unauthorized; forged; tamper; revoke; bruteforce ;;
  backend-down) backend_down ;;
  chain-down) chain_down ;;
  pulihkan) pulihkan ;;
  *) sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
printf '\n\033[1;32mSelesai %s.\033[0m Alert biasanya muncul dalam 15-60 detik: bash scripts/check-alerts.sh --watch\n' "$(date +%T)"
