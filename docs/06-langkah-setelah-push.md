# 6. Checklist Setelah Push ke GitHub

Urutan kerja dari push pertama sampai semua bukti rubrik terkumpul. Centang `[x]` setiap langkah yang selesai.

Repo: https://github.com/nrvaa/e-jazah

---

## Tahap 1 - Pastikan pipeline di `main` hijau

- [ ] Buka **Actions → DevSecOps Pipeline**, lalu klik run teratas dari branch `main` (bukan dari `dependabot/...`).
- [ ] Tunggu sampai selesai (± 15-25 menit). Urutannya:
  1. 8 job pemindaian berjalan paralel
  2. build & scan 4 image
  3. DAST (ZAP)
  4. deploy staging ke kind
- [ ] Kalau ada job merah: klik job itu, buka step yang bertanda ❌, lalu salin pesan error-nya (atau screenshot) untuk diperbaiki.
- [ ] Kalau semua hijau, **screenshot graph job** di halaman ringkasan run. Ini bukti rubrik **4.1 Quality Gates**.

> **Status job yang wajar di run pertama**
> - *SAST - SonarQube* hijau tapi isinya "dilewati" karena `SONAR_TOKEN` belum diisi. Ini normal sampai Tahap 3 selesai.
> - Step *OWASP Dependency-Check* tidak jalan pada push biasa. Step ini hanya jalan terjadwal, manual, atau kalau `NVD_API_KEY` sudah diisi.

**Opsional, tapi sangat membantu:** pasang GitHub CLI supaya log CI bisa dibaca dari terminal.

```powershell
winget install GitHub.cli
gh auth login
gh run list --limit 5
gh run view <id-run> --log-failed
```

---

## Tahap 2 - Bereskan PR Dependabot

PR lama dari Dependabot mengusulkan naik versi **major** (Hardhat 3, TypeScript 7, Vite 8, Node 25, dll). Upgrade seperti ini biasanya butuh perubahan kode, dan konfigurasi Dependabot yang baru sudah mengabaikannya.

- [ ] Buka tab **Pull requests**.
- [ ] Tutup semua PR Dependabot yang lama: klik **Close pull request**, atau tulis komentar `@dependabot close`.
- [ ] Ke depan, Dependabot hanya membuat PR gabungan untuk update minor/patch. **Merge hanya kalau pipeline di PR tersebut hijau.**
- [ ] Screenshot daftar PR Dependabot (sebelum ditutup juga boleh) sebagai bukti SCA otomatis, rubrik **2.2**.

---

## Tahap 3 - Aktifkan SonarQube (SonarCloud), rubrik 2.1

1. [ ] Buka https://sonarcloud.io → **Log in with GitHub**.
2. [ ] Klik **+ → Analyze new project**, pilih organisasi GitHub `nrvaa`, lalu centang repo `e-jazah` → **Set Up**.
3. [ ] Catat **Organization Key** (terlihat di URL, misal `sonarcloud.io/organizations/nrvaa`) dan **Project Key** (di *Information* project).
4. [ ] Di project SonarCloud: **Administration → Analysis Method**, lalu **matikan Automatic Analysis**. Analisis akan dijalankan dari pipeline.
5. [ ] Buka **My Account → Security → Generate Token** (nama bebas, misal `github-actions`), lalu salin token-nya.
6. [ ] Di GitHub: **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `SONAR_TOKEN`
   - Secret: token dari langkah 5
7. [ ] Edit `sonar-project.properties` di repo:
   ```properties
   sonar.projectKey=<project-key-dari-langkah-3>
   sonar.organization=<organization-key-dari-langkah-3>
   ```
   Hapus baris komentar `# Untuk SonarCloud tambahkan: ...`, lalu commit dan push.
8. [ ] Tunggu pipeline selesai. Job **SAST - SonarQube quality gate** sekarang benar-benar menganalisis kode.
9. [ ] Screenshot dashboard project di SonarCloud (Quality Gate *Passed*, coverage, issues).

---

## Tahap 4 - Aktifkan OWASP Dependency-Check, rubrik 2.2

1. [ ] Minta API key gratis di https://nvd.nist.gov/developers/request-an-api-key (dikirim lewat email, aktifkan dari link di email).
2. [ ] Tambahkan secret di GitHub dengan nama `NVD_API_KEY`.
3. [ ] Buka **Actions → DevSecOps Pipeline → Run workflow → Run workflow** (biarkan `rollback_drill` tidak dicentang).
4. [ ] Setelah selesai, buka run tersebut dan unduh artifact **sca-reports**. Isinya `dependency-check-report.html`.
5. [ ] Screenshot laporan HTML Dependency-Check.

> Run pertama Dependency-Check lebih lama (± 10 menit) karena mengunduh database NVD.

---

## Tahap 5 - Latihan rollback otomatis, rubrik 5.3

1. [ ] Buka **Actions → DevSecOps Pipeline → Run workflow**, centang **`rollback_drill`**, lalu **Run workflow**.
2. [ ] Pipeline akan:
   - deploy versi normal ke kind;
   - deploy image rusak (`busybox`);
   - menunggu rollout gagal;
   - Ansible otomatis menjalankan `kubectl rollout undo`;
   - memastikan image kembali ke versi yang benar.
3. [ ] Buka job **Deploy staging**, lalu step **Latihan rollback otomatis**.
4. [ ] Screenshot bagian log `ROLLBACK - kembalikan backend & frontend`, baris `Image backend setelah rollback: vault-ijazah/backend:local`, dan output `rollout history`.
5. [ ] Screenshot juga step **Verifikasi NetworkPolicy** (bukti rubrik **3.3**).

---

## Tahap 6 - Kumpulkan laporan dari artifact pipeline

Buka run `main` yang hijau, lalu scroll ke bagian **Artifacts**:

| Artifact | Isi | Rubrik |
|---|---|---|
| `dast-reports` | `zap-baseline.html`, `zap-api.html` | 4.2 DAST |
| `image-backend` / `image-frontend` / `image-chain` / `image-deployer` | SBOM `sbom-*.cdx.json` | 3.1 Container scanning |
| `backend-coverage`, `contracts-coverage` | Laporan coverage test | 2.1 / pendukung |
| `gitleaks-report` | SARIF secret scanning | 2.3 Secrets |
| `sca-reports` | Dependency-Check + Trivy SARIF | 2.2 SCA |

- [ ] Unduh dan simpan semua artifact di atas (artifact image berumur 3 hari, artifact lain 90 hari).
- [ ] Buka tab **Security → Code scanning**. Hasil Semgrep, Trivy, Checkov, dan Slither muncul di sini. Screenshot halamannya.
- [ ] Di halaman ringkasan run, scroll ke **Ringkasan pipeline**. Tabel durasi per job ada di sana. Screenshot sebagai bukti rubrik **4.3 Pipeline Efficiency**.
- [ ] Opsional: buka **Insights → Actions usage metrics / Actions performance metrics** untuk grafik durasi pipeline.

---

## Tahap 7 - Bukti quality gate menolak kode buruk (nilai tambah)

Tujuannya menunjukkan pipeline **benar-benar berhenti** kalau ada masalah keamanan. Lakukan di branch terpisah, jangan di `main`.

```bash
git checkout -b demo/quality-gate
```

Pilih satu atau beberapa percobaan:

| Percobaan | Ubah | Job yang harus merah |
|---|---|---|
| Secret bocor | Buat file `demo.env` berisi `SIGNER_PRIVATE_KEY=0x` + 64 karakter hex acak | Secrets |
| Library rentan | `cd backend && npm i lodash@4.17.15` | SCA, Backend (npm audit) |
| IaC tidak aman | Hapus `runAsNonRoot: true` di `deploy/k8s/backend.yaml` | IaC (Checkov) |
| Header keamanan hilang | Hapus baris `add_header Content-Security-Policy` di `frontend/nginx.conf` | DAST |

```bash
git add -A && git commit -m "demo: uji quality gate" && git push -u origin demo/quality-gate
```

- [ ] Buka PR dari branch `demo/quality-gate` ke `main`.
- [ ] Screenshot job yang merah beserta pesan error-nya, dan perhatikan bahwa **build image, DAST, dan deploy tidak dijalankan**.
- [ ] Tutup PR **tanpa merge**, lalu hapus branch-nya.

> **Penting:** secret demo harus berupa angka acak buatan sendiri, bukan kunci asli.

---

## Tahap 8 - Bukti dari laptop (monitoring, logging, threat model)

Jalankan stack lokal dulu:

```bash
node scripts/gen-secrets.mjs
docker compose --profile monitoring up -d --build
```

### Threat model, rubrik 1.2
- [ ] Buka https://www.threatdragon.com → **Open existing threat model** → pilih `docs/threat-model/vault-ijazah.threat-dragon.json`.
- [ ] Screenshot diagram data flow dan daftar threat-nya.
- [ ] Kalau file gagal dibuka, gambar ulang diagram dari [02-threat-model.md](02-threat-model.md) di Threat Dragon, lalu simpan file barunya ke folder yang sama.

### Monitoring & alerting, rubrik 5.2
- [ ] Jalankan simulasi serangan 3 kali berturut-turut:
  ```bash
  bash scripts/security-smoke.sh
  bash scripts/security-smoke.sh
  bash scripts/security-smoke.sh
  ```
- [ ] Buka Grafana http://localhost:3002 (user `admin`, password di `secrets/grafana_admin_password.txt`), lalu dashboard **Vault Ijazah - Security & Operations**. Screenshot panel login gagal dan akses ditolak.
- [ ] Buka Prometheus http://localhost:9090/alerts. Screenshot alert yang *Pending/Firing*.
- [ ] Buka Alertmanager http://localhost:9093. Screenshot alert yang diterima.

> Kalau alert `BruteForceLogin` belum muncul, jalankan `security-smoke.sh` beberapa kali lagi, lalu tunggu ± 1 menit.

### Centralized logging, rubrik 5.1 (butuh RAM ± 2 GB)
- [ ] Jalankan:
  ```bash
  docker compose --profile logging up -d
  ```
- [ ] Tunggu ± 2 menit, lalu buka Kibana http://localhost:5601.
- [ ] **Stack Management → Data Views → Create data view**, isi pattern `vault-logs-*`, time field `@timestamp`.
- [ ] Buka **Discover**, isi filter `app.security : true`. Screenshot event `login_failed`, `authz_denied`, dan lainnya.
- [ ] Matikan lagi kalau RAM berat: `docker compose --profile logging down`.

### Audit trail
- [ ] Login ke http://localhost:8080 sebagai admin, buka menu **Admin**, lalu screenshot tabel **Jejak audit**.

### Demo aplikasi, rubrik 6.2
- [ ] Latih skenario demo di [README](../README.md#skenario-demo): terbitkan → verifikasi asli → verifikasi palsu → tampering database → cabut → serangan.

---

## Tahap 9 - Dokumentasi akhir

- [ ] **Dokumen perancangan (minggu 6):** susun dari `docs/01-perancangan-aplikasi.md` + `docs/02-threat-model.md` ke format laporan kampus.
- [ ] **Paper (minggu 14):** gunakan `docs/01`-`05`, screenshot Tahap 1-8, dan angka-angka hasil pipeline (jumlah temuan yang diperbaiki, durasi pipeline, skor Kubescape) sebagai bahan.
- [ ] Gunakan [04-pemetaan-rubrik.md](04-pemetaan-rubrik.md) sebagai daftar periksa terakhir: pastikan setiap baris rubrik punya minimal satu screenshot.

---

## Masalah yang sering muncul

| Gejala | Solusi |
|---|---|
| `docker compose up` gagal: *port is already allocated* | Ada aplikasi lain di port 8080/3002/9090. Hentikan aplikasi itu, atau ganti port di `docker-compose.yml` (Grafana: set env `GRAFANA_PORT`) |
| Login admin: *Akun dikunci sementara* | Tunggu 15 menit, atau buka kunci: `docker compose exec backend node -e "new (require('node:sqlite').DatabaseSync)('/data/vault.db').exec(\"UPDATE users SET failed_attempts=0, locked_until=NULL\")"` |
| Lupa password admin | Lihat `secrets/admin_password.txt`. Password hanya dipakai saat admin pertama dibuat; kalau sudah diganti, reset total dengan `docker compose down -v` |
| Verifikasi selalu "Blockchain tidak dapat dijangkau" | `docker compose ps`: pastikan `chain` healthy dan `deployer` *Exited (0)*. Kalau perlu `docker compose restart chain backend` |
| Job SonarQube gagal *Project not found* | Cek `sonar.projectKey` dan `sonar.organization` di `sonar-project.properties`, dan pastikan Automatic Analysis sudah dimatikan |
| Job deploy staging gagal | Buka step **Diagnosa bila gagal** di log job. Isinya status pod dan log backend |
