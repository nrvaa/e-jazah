#!/usr/bin/env bash
# Siapkan ijazah DUMMY untuk demo verifikasi (institusi & nama fiktif, bertanda SPESIMEN).
#
#   bash scripts/demo-ijazah.sh
#
# 1. Membuat 4 PDF di demo/ijazah/:
#      ijazah-valid.pdf    diterbitkan ke blockchain          -> verifikasi: Ijazah asli (VALID)
#      ijazah-dicabut.pdf  diterbitkan lalu dicabut           -> verifikasi: Ijazah dicabut (REVOKED)
#      ijazah-palsu.pdf    salinan ijazah-valid, nama diedit  -> verifikasi: Tidak terdaftar (NOT_FOUND)
#      ijazah-baru.pdf     TIDAK diterbitkan skrip; untuk demo penerbitan langsung lewat menu Penerbitan
# 2. Menerbitkan & mencabut lewat API (sama seperti menu Penerbitan di web). Aman dijalankan ulang.
# 3. Memverifikasi keempatnya dan menampilkan hasilnya.
set -uo pipefail
cd "$(dirname "$0")/.."
BASE="${BASE:-http://localhost:8080}"
DIR=demo/ijazah
json() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const j=JSON.parse(s);console.log(($1)??'')}catch{console.log('')}})"; }
# Git Bash (Windows): curl native butuh path C:/... untuk -F file=@
winpath() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }
field() { node -e "console.log(require('./$DIR/data.json')['$1']['$2'])"; }

echo "== 1. Membuat PDF ijazah dummy"
node scripts/make-dummy-ijazah.mjs "$DIR" || exit 1

echo "== 2. Login admin"
TOKEN=$(curl -s -H 'content-type: application/json' \
  -d "{\"username\":\"admin\",\"password\":\"$(cat secrets/admin_password.txt)\"}" "$BASE/api/auth/login" | json 'j.token')
[ -z "$TOKEN" ] && { echo "  Login gagal. Pastikan aplikasi menyala (docker compose up -d) dan akun admin tidak terkunci."; exit 1; }
echo "  OK"

issue() { # $1 = kunci di data.json
  local f; f=$(winpath "$DIR/$(field "$1" file)")
  local resp code
  resp=$(curl -s -w '\n%{http_code}' -H "authorization: Bearer $TOKEN" \
    -F "file=@$f;type=application/pdf" -F "nomorIjazah=$(field "$1" nomorIjazah)" -F "nama=$(field "$1" nama)" \
    -F "nim=$(field "$1" nim)" -F "prodi=$(field "$1" prodi)" -F "tanggalLulus=$(field "$1" tanggalLulus)" "$BASE/api/ijazah")
  code=${resp##*$'\n'}
  case $code in
    201) echo "  $(field "$1" nomorIjazah) diterbitkan, tx $(echo "${resp%$'\n'*}" | json 'j.ijazah.txHash' | cut -c1-18)..." ;;
    409) echo "  $(field "$1" nomorIjazah) sudah terdaftar sebelumnya (dilewati)" ;;
    *)   echo "  Gagal menerbitkan $(field "$1" nomorIjazah): HTTP $code ${resp%$'\n'*}" ;;
  esac
}

echo "== 3. Menerbitkan ijazah (menulis hash dokumen ke smart contract)"
issue valid
issue dicabut

echo "== 4. Mencabut ijazah-dicabut.pdf"
NOMOR=$(field dicabut nomorIjazah)
ROW=$(curl -s -H "authorization: Bearer $TOKEN" "$BASE/api/ijazah?limit=200" | json "(()=>{const r=j.items.find(i=>i.nomorIjazah==='$NOMOR');return r?r.id+' '+(r.revokedAt?'1':'0'):''})()")
read -r ID REVOKED <<<"$ROW"
if [ -z "${ID:-}" ]; then echo "  ijazah $NOMOR tidak ditemukan"
elif [ "$REVOKED" = 1 ]; then echo "  sudah dicabut sebelumnya (dilewati)"
else
  code=$(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
    -d '{"reason":"Contoh pencabutan: pelanggaran akademik (data demo)"}' "$BASE/api/ijazah/$ID/revoke")
  [ "$code" = 200 ] && echo "  dicabut" || echo "  gagal mencabut: HTTP $code"
fi

echo "== 5. Verifikasi (seperti pengguna mengunggah PDF di halaman Verifikasi)"
for k in valid dicabut palsu baru; do
  f=$(field "$k" file)
  status=$(curl -s -F "file=@$(winpath "$DIR/$f");type=application/pdf" "$BASE/api/verify" | json 'j.status')
  printf '  %-20s -> %s\n' "$f" "$status"
done
echo
echo "File PDF ada di folder $DIR/. Coba unggah sendiri di $BASE/verify"
echo "ijazah-baru.pdf belum terdaftar (NOT_FOUND) sampai kamu menerbitkannya lewat menu Penerbitan. Datanya:"
for k in nomorIjazah nama nim prodi tanggalLulus; do printf "  %-13s %s\n" "$k" "$(field baru $k)"; done
