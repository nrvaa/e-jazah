# 3. SOP Respon Insiden

Mengikuti siklus NIST SP 800-61: **Persiapan → Deteksi & Analisis → Containment → Eradikasi & Pemulihan → Pasca-insiden**.

## 3.1 Peran

| Peran | Tugas |
|---|---|
| Incident Commander (IC) | Memimpin penanganan, memutuskan containment dan rollback |
| Operator | Menjalankan playbook, mengumpulkan bukti |
| Komunikasi | Menginformasikan pimpinan kampus dan pengguna terdampak |

## 3.2 Tingkat keparahan

| Level | Contoh | Waktu respon |
|---|---|---|
| SEV-1 Kritis | Kunci issuer bocor, ijazah palsu terbit, data tampering | ≤ 15 menit |
| SEV-2 Tinggi | Brute force aktif, backend/chain mati | ≤ 1 jam |
| SEV-3 Sedang | Lonjakan verifikasi palsu, latency tinggi | ≤ 1 hari kerja |

## 3.3 Sumber deteksi

| Alert (Prometheus) | Pemicu | SOP |
|---|---|---|
| `BruteForceLogin` | > 10 login gagal / 5 menit | IR-01 |
| `UnauthorizedAccessSpike` | > 20 akses ditolak / 5 menit | IR-01 |
| `MassRevocation` | > 5 pencabutan / 10 menit | IR-02 |
| `MetadataTampered` | Ada hasil verifikasi `TAMPERED` | IR-03 |
| `BackendDown`, `HighErrorRate`, `BlockchainUnreachable` | Ketersediaan | IR-04 |
| `ForgedDiplomaAttempts` | > 15 verifikasi `NOT_FOUND` / 10 menit | IR-05 |

Log pendukung di Kibana: filter `app.security : true`, atau `app.event : "login_failed"`.

---

## IR-01 Brute force / akses tidak sah

1. **Deteksi.** Buka dashboard Grafana *Vault Ijazah - Security & Operations*, lalu panel "Login gagal per alasan". Di Kibana, cari `app.event:login_failed`, kelompokkan per `app.ip` dan `app.user`.
2. **Containment.**
   - Akun yang diserang otomatis terkunci 15 menit (sudah ada di aplikasi).
   - Blokir IP penyerang di nginx (`deny <ip>;` di `nginx.conf`, lalu rebuild/redeploy frontend), atau di level NetworkPolicy/WAF.
3. **Eradikasi.** Kalau ada login sukses dari IP yang sama setelah serangkaian kegagalan, anggap akun bocor: lanjut ke IR-02.
4. **Pemulihan.** Minta pemilik akun mengganti password, lalu pantau 24 jam.

## IR-02 Kredensial issuer / JWT secret bocor (SEV-1)

1. **Containment segera (≤ 15 menit).**
   ```bash
   cd deploy/ansible
   # Hentikan semua penerbitan/pencabutan di smart contract
   ansible-playbook -i inventory.ini contain-incident.yml -e ir_action=pause-contract
   # Batalkan semua sesi login (rotasi JWT secret + restart backend)
   ansible-playbook -i inventory.ini contain-incident.yml -e ir_action=rotate-jwt
   ```
   Verifikasi publik tetap berjalan selama kontrak di-pause, karena `verify()` bersifat read-only.
2. **Analisis.** Ambil audit log (`GET /api/audit`) dan event on-chain `IjazahIssued`/`IjazahRevoked` sejak waktu dugaan bocor. Buat daftar ijazah yang diterbitkan atau dicabut oleh akun tersebut.
3. **Eradikasi.**
   - Nonaktifkan atau ganti password akun yang bocor.
   - Cabut (revoke) ijazah tidak sah dengan alasan "Diterbitkan oleh akun yang disusupi".
   - Terbitkan ulang ijazah yang dicabut secara tidak sah (PDF baru, hash baru).
4. **Pemulihan.** `ansible-playbook -i inventory.ini contain-incident.yml -e ir_action=unpause-contract`, lalu pantau alert `MassRevocation`.

## IR-03 Data tampering di database (SEV-1)

1. Alert `MetadataTampered` berarti data off-chain tidak cocok dengan blockchain. **Blockchain adalah sumber kebenaran.**
2. **Containment.** Batasi akses ke volume/PVC database dan simpan salinan forensik:
   ```bash
   kubectl -n vault-ijazah exec deploy/backend -- cat /data/vault.db > bukti-vault-$(date +%F-%H%M).db
   ```
3. **Analisis.** Bandingkan baris yang berubah dengan `metaHash` on-chain. Periksa siapa yang punya akses ke volume (log Kubernetes audit, `kubectl get events`).
4. **Pemulihan.** Pulihkan baris dari backup terakhir yang hash metadatanya cocok dengan on-chain. Rotasi `VAULT_ENCRYPTION_KEY` bila host dianggap disusupi.

## IR-04 Layanan tidak tersedia / deploy bermasalah

1. **Deteksi.** Alert `BackendDown`/`HighErrorRate`, atau job deploy di pipeline gagal.
2. **Rollback otomatis.** Playbook `deploy.yml` otomatis menjalankan `kubectl rollout undo` bila rollout atau smoke test gagal. Pipeline juga punya mode latihan (`workflow_dispatch` → `rollback_drill: true`).
3. **Rollback manual:**
   ```bash
   cd deploy/ansible
   ansible-playbook -i inventory.ini rollback.yml                 # ke revisi sebelumnya
   ansible-playbook -i inventory.ini rollback.yml -e revision=3   # ke revisi tertentu
   ```
   Docker Compose: `git checkout <tag-terakhir-baik> && docker compose up -d --build`.
4. **Chain mati.** `kubectl -n vault-ijazah rollout restart statefulset/chain`. State dimuat ulang dari volume `/data/anvil-state.json`.

## IR-05 Peredaran ijazah palsu

1. Alert `ForgedDiplomaAttempts` berarti banyak dokumen tidak dikenal sedang diverifikasi.
2. Analisis IP sumber di log. Kalau berasal dari satu instansi (misal HRD perusahaan), hubungi mereka: kemungkinan ada pelamar dengan ijazah palsu.
3. Laporkan ke bagian hukum kampus. Tidak perlu tindakan teknis pada sistem.

---

## 3.4 Pasca-insiden

Dalam 5 hari kerja buat laporan *post-mortem* tanpa menyalahkan individu, berisi:
- Kronologi (waktu deteksi, containment, pulih). Ukur **MTTD** dan **MTTR**.
- Akar masalah.
- Tindakan perbaikan: rule alert baru, test baru di pipeline, atau perubahan threat model.

## 3.5 Latihan rutin

| Latihan | Cara | Frekuensi |
|---|---|---|
| Rollback drill | GitHub Actions → *Run workflow* → centang `rollback_drill` | Setiap rilis besar |
| Brute force drill | `bash scripts/security-smoke.sh` lalu pastikan alert muncul di Alertmanager | Bulanan |
| Kill-switch drill | `contain-incident.yml -e ir_action=pause-contract` di staging | Per semester |
