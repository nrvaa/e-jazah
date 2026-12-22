# 7. Panduan Presentasi per Rubrik

Pegangan saat dosen meminta "tunjukkan rubrik nomor sekian". Setiap item berisi:
- **Buka:** apa yang ditampilkan di layar
- **Jelaskan:** poin yang diucapkan (cukup 2-4 kalimat)
- **Kalau ditanya:** pertanyaan yang mungkin muncul dan jawabannya

Kunci presentasi: **tunjukkan bukti yang berjalan, jangan hanya file konfigurasi.** Urutannya selalu: config → hasil di pipeline → (kalau ada) demo langsung.

---

## Persiapan 15 menit sebelum presentasi

1. Nyalakan Docker Desktop, lalu jalankan:
   ```bash
   docker compose --profile monitoring up -d --build
   ```
   Kalau RAM cukup, nyalakan juga Kibana: `docker compose --profile logging up -d`.
2. Siapkan 2 file PDF contoh ijazah: satu "asli", satu salinan yang diedit 1 karakter.
3. Buka tab browser berikut, dengan urutan:

   | Tab | Alamat |
   |---|---|
   | 1. Repo GitHub | https://github.com/nrvaa/e-jazah |
   | 2. Run pipeline terakhir yang hijau | Actions → DevSecOps Pipeline → run teratas `main` |
   | 3. Security → Code scanning | https://github.com/nrvaa/e-jazah/security/code-scanning |
   | 4. SonarCloud project | sonarcloud.io → project e-jazah |
   | 5. OWASP Threat Dragon | https://www.threatdragon.com (file model sudah dibuka) |
   | 6. Aplikasi | http://localhost:8080 |
   | 7. Grafana | http://localhost:3002 → dashboard *Vault Ijazah - Security & Operations* |
   | 8. Prometheus alerts | http://localhost:9090/alerts |
   | 9. Kibana (opsional) | http://localhost:5601 → Discover, filter `app.security : true` |

4. Buka VS Code di folder repo, dengan terminal Git Bash siap pakai.
5. Login aplikasi: user `admin`, password di `secrets/admin_password.txt`. Kalau akun terkunci, lihat bagian *Masalah yang sering muncul* di [06-langkah-setelah-push.md](06-langkah-setelah-push.md).
6. Unduh artifact `dast-reports` dari run terakhir, ekstrak, lalu siapkan `zap-api.html` untuk dibuka.

---

## Daftar container (kalau ditanya "ada berapa container?")

Ada **10 container** di `docker-compose.yml`, dibagi 3 kelompok. Monitoring dan logging adalah *profile*, jadi baru menyala kalau dipanggil.

**Aplikasi inti (selalu jalan, `docker compose up`)**

| # | Container | Fungsi | Port di laptop |
|---|---|---|---|
| 1 | `chain` | Node blockchain lokal (Anvil/Foundry) tempat smart contract `IjazahRegistry` berjalan. Statenya disimpan, jadi tidak hilang saat restart | tidak dibuka (jaringan internal) |
| 2 | `deployer` | Men-deploy smart contract ke `chain`, menulis alamat kontrak ke `localchain.json`, lalu **berhenti** (memang hanya dipakai sekali) | – |
| 3 | `backend` | API Express/TypeScript: login JWT, penerbitan, pencabutan, dan verifikasi ijazah, enkripsi PDF (AES-256-GCM), database SQLite, metrik Prometheus | tidak dibuka (diakses lewat frontend) |
| 4 | `frontend` | nginx + React: tampilan web, reverse proxy ke backend, rate limiting, security header | **8080** |

**Monitoring (`--profile monitoring`)**

| # | Container | Fungsi | Port |
|---|---|---|---|
| 5 | `prometheus` | Mengumpulkan metrik dari backend (login gagal, akses ditolak, hasil verifikasi) dan mengevaluasi 9 rule alert | **9090** |
| 6 | `alertmanager` | Menerima alert dari Prometheus, mengelompokkan, lalu meneruskannya | **9093** |
| 7 | `grafana` | Dashboard visual *Vault Ijazah - Security & Operations* | **3002** |

**Logging / SIEM (`--profile logging`)**

| # | Container | Fungsi | Port |
|---|---|---|---|
| 8 | `elasticsearch` | Database pusat penyimpan semua log | tidak dibuka |
| 9 | `kibana` | Tampilan untuk mencari dan menganalisis log (misalnya filter `app.security : true`) | **5601** |
| 10 | `filebeat` | Mengambil log JSON dari semua container dan mengirimnya ke Elasticsearch | – |

**Alur data:** pengguna → `frontend` → `backend` → `chain`. Container lain mengawasi dari samping:

- metrik: `prometheus` → `alertmanager` / `grafana`
- log: `filebeat` → `elasticsearch` → `kibana`

**Jumlah yang terlihat di `docker ps`:**

- mode minimal: 3 container (`deployer` sudah selesai dan keluar)
- dengan monitoring: 6 container
- dengan semua profile: 9 container aktif

**Di Kubernetes:** 4 pod, yaitu `chain`, `backend`, dan `frontend` ×2. Di sana `deployer` berjalan sebagai *initContainer* di dalam pod backend.

**Kalau ditanya "kenapa dipisah-pisah?"** Prinsip *least privilege* dan segmentasi:

- Setiap container hanya punya akses yang dibutuhkan, jalan sebagai non-root, dan memakai filesystem read-only.
- `chain` dan `backend` berada di jaringan internal tanpa akses internet, jadi hanya `frontend` yang bisa dijangkau dari luar.
- Kalau satu container dibobol, penyerang tidak otomatis menguasai yang lain.

---

## 1. SDLC Design

### 1.1 Application design

**Buka:**
- [01-perancangan-aplikasi.md](01-perancangan-aplikasi.md) di GitHub (diagram Mermaid dirender otomatis)
- Scroll ke: tabel kebutuhan → diagram arsitektur → sequence diagram penerbitan → tabel Secure SDLC

**Jelaskan:**
- "Ijazah dicatat sebagai hash SHA-256 di smart contract. Data pribadi tetap off-chain dan file PDF dienkripsi AES-256-GCM."
- "Arsitektur dibagi 3 zona jaringan: edge (nginx), aplikasi, dan blockchain. Zona blockchain tidak punya akses internet."
- "Kami memakai Secure SDLC: setiap fase punya aktivitas keamanan, dari threat modeling di desain sampai monitoring di operasi."

**Kalau ditanya:**
- *Kenapa blockchain-nya lokal?* Ruang lingkup proyek adalah simulasi. Kami memakai Anvil (node Ethereum lokal) yang statenya persisten. Di produksi, ini diganti jaringan permissioned (misal Hyperledger Besu) dengan beberapa kampus sebagai validator.
- *Kenapa nama dan NIM tidak disimpan di blockchain?* Blockchain permanen dan bisa dibaca semua orang. Menyimpan data pribadi di sana melanggar prinsip minimisasi data (UU PDP).
- *Bagaimana kalau database diubah?* Hash metadata ikut dicatat on-chain. Saat verifikasi keduanya dibandingkan, dan kalau berbeda statusnya menjadi `TAMPERED` (bisa didemokan, lihat bagian Demo).

### 1.2 Threat modeling

**Buka:**
- Threat Dragon: buka `docs/threat-model/vault-ijazah-dfd-level0.threat-dragon.json`, lalu level 1 dan level 2
- Klik salah satu elemen (misal *Backend API*), lalu tunjukkan panel threat beserta mitigasinya
- [02-threat-model.md](02-threat-model.md): tabel STRIDE dengan skor risiko

**Jelaskan:**
- "Kami membuat DFD bertingkat: level 0 konteks, level 1 proses utama, level 2 untuk autentikasi, penerbitan, dan verifikasi."
- "Setiap elemen dianalisis dengan STRIDE dan diberi skor Likelihood × Impact."
- "Setiap mitigasi bisa ditelusuri ke kode atau konfigurasi." Beri contoh: T01 brute force → lock akun setelah 5 kali gagal + rate limit + alert `BruteForceLogin`.

**Kalau ditanya:**
- *Ancaman paling kritis apa?* Kunci issuer bocor (T18), karena penyerang bisa menerbitkan ijazah yang tampak sah. Mitigasinya kill-switch `pause()` di smart contract dan playbook `contain-incident.yml`.
- *Ada risiko yang diterima?* Ada, T20 (chain lokal bisa direset). Ini batasan simulasi dan dicatat sebagai risiko residual.

---

## 2. Keamanan SDLC & Shift-Left

### 2.1 SAST

**Buka:**
1. `.github/workflows/devsecops.yml`, job `semgrep`, `slither`, `sonarqube`
2. Run pipeline → job **SAST - Semgrep** → log yang menunjukkan 0 temuan blocking
3. Tab **Security → Code scanning** (hasil Semgrep/Slither dalam format SARIF)
4. Dashboard SonarCloud: Quality Gate *Passed*, coverage, code smells

**Jelaskan:**
- "SAST berjalan otomatis di setiap push dan PR. Kami memakai 3 tool: Semgrep untuk OWASP Top 10 di TypeScript/React, Slither khusus smart contract Solidity, dan SonarQube untuk quality gate."
- "Opsi `--error` membuat pipeline gagal kalau ada temuan blocking."
- **Temuan nyata yang sudah diperbaiki:** Semgrep menemukan `gcm-no-tag-length` di `backend/src/crypto.ts`. Dekripsi AES-GCM belum mengunci panjang auth tag, sehingga ciphertext berpotensi dipalsukan. Diperbaiki dengan `authTagLength: 16`.

**Kalau ditanya:**
- *Buktikan pipeline benar-benar gagal kalau ada celah.* Tunjukkan PR demo dari Tahap 7 di [06-langkah-setelah-push.md](06-langkah-setelah-push.md).
- *Kenapa di Code scanning masih ada 1 alert open?* Itu temuan Slither `timestamp` tingkat **Low** di fungsi `verify()`. Slither memperingatkan penggunaan `block.timestamp` karena nilainya bisa digeser sedikit oleh validator. Di kontrak kami, `revokedAt` hanya dipakai sebagai **penanda** (`!= 0` artinya sudah dicabut) dan sebagai catatan waktu, bukan sebagai syarat waktu (misalnya tenggat). Pergeseran beberapa detik tidak mengubah hasil verifikasi, jadi ini *false positive* untuk konteks kami. Temuan ini sudah ditinjau dan di-*dismiss* dengan alasan tertulis. Inilah proses triage: tidak semua temuan scanner harus diubah kodenya, tapi semuanya harus ditinjau.
- *Kenapa pipeline tetap hijau padahal ada alert?* Gerbang pipeline memblokir temuan **High** (`--fail-high`). Temuan Low tetap dicatat di Code scanning supaya terlihat dan ditinjau.

### 2.2 SCA

**Buka:**
1. Job **SCA - Trivy & OWASP Dependency-Check**
2. Artifact `sca-reports` → `dependency-check-report.html`
3. `.github/dependabot.yml` + daftar PR Dependabot
4. Job backend/frontend → step `npm audit`

**Jelaskan:**
- "Setiap dependency dicek terhadap database CVE dengan Trivy dan OWASP Dependency-Check. Pipeline gagal untuk High/Critical (CVSS ≥ 7)."
- "Dependabot memantau update. Ada cooldown 7 hari, untuk menghindari paket yang baru dirilis lalu ternyata disusupi."
- **Temuan nyata:** library `ws` (CVE DoS, dependency transitif dari ethers) diperbaiki lewat `overrides` di `package.json`, dan `zod` < 4.6.6 di-upgrade ke versi 4.

**Kalau ditanya:**
- *Kenapa PR Dependabot versi major tidak di-merge?* Lompatan major (misal Hardhat 3) mengubah API dan butuh perubahan kode. Kami hanya menerima minor/patch otomatis, setelah pipeline hijau.
- *Ada SBOM?* Ada. Setiap image punya SBOM CycloneDX di artifact `image-*`.
- *Bedanya Dependabot dengan Trivy/Dependency-Check?* Dependabot **memperbarui** (membuat PR). Trivy dan Dependency-Check **mendeteksi dan memblokir** (pipeline gagal bila ada CVE). Dependabot mengusulkan perbaikan, scanner yang menjadi gerbangnya.

#### Hubungan Dependabot dengan pipeline

Dependabot **bukan job di dalam pipeline**. Ia layanan GitHub terpisah yang tugasnya **membuat Pull Request** untuk memperbarui dependency. Setiap PR dari Dependabot otomatis memicu `devsecops.yml`, jadi pipeline berperan sebagai **penguji dan penjaga gerbang** untuk setiap update yang diusulkan.

```text
Dependabot (mingguan) ──► PR "bump zod 4.6.6 → 4.7.0"
                              │
                              ▼  pull_request trigger
                     devsecops.yml berjalan
                              │
              hijau ──► aman di-merge     merah ──► jangan di-merge
```

**Yang diperbarui Dependabot** (`.github/dependabot.yml`):

| Ekosistem | Folder | Yang diperbarui |
|---|---|---|
| npm | `/backend`, `/frontend`, `/contracts` | Library Node.js (express, ethers, react, hardhat, dll.) |
| docker | `/backend`, `/frontend`, `/contracts`, `/chain` | Base image di `FROM` (node:alpine, nginx, foundry) |
| github-actions | `/` | Action yang dipakai workflow (checkout, setup-node, trivy-action, dll.), termasuk SHA pin-nya |

Aturan yang berlaku untuk semuanya:

- jadwal **mingguan**;
- **cooldown 7 hari**: versi yang baru dirilis ditunggu dulu seminggu, berjaga-jaga kalau paketnya ternyata disusupi (*supply chain attack*);
- **versi major diabaikan**, karena butuh perubahan kode (kecuali github-actions);
- update minor/patch **digabung jadi satu PR** per folder.

**Peran setiap job pipeline terhadap PR Dependabot:**

| Job pipeline | Peran untuk PR Dependabot |
|---|---|
| Secrets – Gitleaks & TruffleHog | Memastikan PR tidak membawa secret |
| Smart contract / Backend / Frontend (test, typecheck, build) | **Paling penting.** Membuktikan versi baru tidak merusak aplikasi: 7 test kontrak dan 25 test backend harus tetap lulus, frontend harus tetap bisa dibuild |
| `npm audit` (di job backend/frontend) | Memastikan versi baru tidak membawa CVE High |
| SAST – Semgrep / Slither | Memastikan kode tetap bersih. Untuk update action, ruleset `github-actions` juga mengecek workflow |
| SAST – SonarQube | **Dilewati.** GitHub tidak memberikan repository secret (`SONAR_TOKEN`) ke PR Dependabot |
| SCA – Trivy fs | **Saling melengkapi.** Dependabot *memperbaiki*, Trivy *memverifikasi* bahwa setelah update tidak ada lagi CVE High/Critical (termasuk dependency transitif) |
| IaC – Hadolint / Checkov | Untuk PR yang mengubah `FROM`: memastikan Dockerfile tetap sesuai aturan |
| Build & scan image (Trivy image) | Untuk update base image: membuktikan image baru mengurangi CVE OS dan tidak menambah yang baru |
| DAST – OWASP ZAP | Menjalankan aplikasi dengan dependency baru lalu menyerangnya. Menangkap perubahan perilaku, misalnya header keamanan hilang setelah nginx diperbarui |
| Deploy staging | **Tidak jalan** di PR (hanya di `main`). Baru berjalan setelah PR di-merge |
| Ringkasan pipeline | Menampilkan hasil dan durasi untuk PR tersebut |

**Yang bisa diucapkan:**

> "Dependabot mendeteksi dan *mengusulkan* perbaikan dependency, sedangkan pipeline *memvalidasi* usulan itu. Tidak ada update yang masuk ke main tanpa melewati test, SAST, SCA, image scan, dan DAST. Contohnya, PR Dependabot untuk update GitHub Actions pernah merah di pipeline, sehingga tidak di-merge. Itu artinya quality gate juga berlaku untuk perubahan otomatis."

**Bukti yang bisa dibuka:** tab **Pull requests** (filter `author:app/dependabot`), lalu tab **Actions** (filter branch `dependabot/...`). Contohnya run `dependabot/github_actions/actions-481aac7cdf` (16 Des) yang berstatus *failure*. Run berjudul "github_actions in / … Update" adalah proses internal Dependabot saat mencari update, **bukan** pipeline kita.

### 2.3 Secrets Management & Detection

**Buka:**
1. Job **Secrets - Gitleaks & TruffleHog** → log "no leaks found"
2. `.gitignore` (folder `secrets/`), `.pre-commit-config.yaml`, `.gitleaks.toml`
3. `docker-compose.yml` bagian `secrets:` dan env `JWT_SECRET_FILE`
4. Demo singkat di terminal:
   ```bash
   docker inspect ijazah-chain-backend-1 --format '{{json .Config.Env}}'
   ```
   Tunjukkan bahwa yang muncul hanya *path* file (`/run/secrets/...`), bukan nilai secret.

**Jelaskan:**
- "Secret dibuat acak dengan `scripts/gen-secrets.mjs`, disimpan di folder yang di-ignore git, lalu dibaca aplikasi dari file (Docker secrets / K8s Secret volume), bukan dari environment variable."
- "Ada 2 lapis deteksi: pre-commit gitleaks di laptop, lalu Gitleaks + TruffleHog di CI yang memindai seluruh riwayat git."
- "Tidak ada private key blockchain di repo. Node lokal memakai akun yang sudah di-unlock. Untuk produksi disiapkan `SIGNER_PRIVATE_KEY_FILE`."

**Kalau ditanya:**
- *Kalau secret terlanjur bocor?* Jalankan SOP IR-02: `contain-incident.yml -e ir_action=rotate-jwt` merotasi JWT secret, sehingga semua sesi langsung tidak berlaku.

---

## 3. Keamanan Infrastruktur & Kontainer

### 3.1 Container Image Scanning

**Buka:**
1. Job **Build & scan image** (4 matrix: backend, frontend, deployer, chain) → log Trivy 0 High/Critical
2. `backend/Dockerfile`: multi-stage build, `USER 1000`, npm dihapus dari image runtime

**Jelaskan:**
- "Image hanya dibuild setelah semua scan tahap 1 lolos. Setelah itu image dipindai Trivy, dan pipeline berhenti kalau ada CVE High/Critical yang sudah punya patch."
- "Image dibuat minimal: base alpine, multi-stage, npm dihapus dari runtime, jalan sebagai non-root."
- **Temuan nyata:** image chain (base Ubuntu) awalnya punya 10 CVE HIGH di paket OS. Diperbaiki dengan `apt-get upgrade` saat build.

### 3.2 Infrastructure as Code Security & Hardening

**Buka:**
1. `deploy/terraform/main.tf`: namespace dengan Pod Security `restricted`, ResourceQuota, LimitRange
2. `deploy/k8s/backend.yaml`: `runAsNonRoot`, `readOnlyRootFilesystem`, `capabilities: drop ALL`, `seccompProfile`
3. Job **IaC - Checkov, Kubescape, Hadolint** → Checkov 0 failed, skor Kubescape
4. `.checkov.yaml`: setiap pengecualian ada alasannya

**Jelaskan:**
- "Infrastruktur ditulis sebagai kode: Terraform untuk baseline cluster, Kubernetes manifest dengan kustomize, Ansible untuk deploy."
- "Checkov memindai K8s, Terraform, Dockerfile, dan workflow GitHub Actions. Kubescape mengukur kepatuhan terhadap framework NSA dan MITRE; skor kami 100%."
- "Hardening mengikuti CIS: non-root, filesystem read-only, tanpa privilege escalation, limit CPU/memori."

**Kalau ditanya:**
- *Kenapa ada check yang di-skip?* Contohnya CKV_K8S_43 (image digest): image lokal di kind belum punya digest registry. Semua pengecualian tertulis beserta alasannya di `.checkov.yaml`.

### 3.3 Network & Cloud Security

**Buka:**
1. `deploy/k8s/networkpolicies.yaml`: default-deny, lalu allow seperlunya
2. Job **Deploy staging** → step **Verifikasi NetworkPolicy**:
   ```
   frontend -> backend : 200
   frontend -> chain   : diblokir
   pod lain -> backend : diblokir
   ```
3. `docker-compose.yml` bagian `networks:` (`app` dan `chain` bersifat `internal: true`)
4. `frontend/nginx.conf`: `upstream` + `least_conn` (load balancing), `limit_req` (rate limit), security header
5. Demo: `bash scripts/security-smoke.sh` → bagian header dan rate limit

**Jelaskan:**
- "Prinsip zero-trust: semua trafik ditolak dulu, lalu dibuka hanya alur yang perlu, yaitu internet → frontend → backend → blockchain."
- "Hasilnya dibuktikan di cluster sungguhan dengan Calico: pod frontend tidak bisa langsung menghubungi blockchain."
- "nginx berfungsi sebagai reverse proxy dan load balancer. Frontend punya 2 replika di belakang Service K8s."

**Kalau ditanya:**
- *Tidak pakai Suricata/Snort?* Rubrik menyebutnya sebagai contoh. Kami menerapkan kontrol yang setara di lapisan yang kami kendalikan: NetworkPolicy, segmentasi jaringan, rate limiting, dan alert lonjakan akses ditolak. IDS jaringan seperti Suricata bisa ditambahkan di level host sebagai pengembangan berikutnya.

---

## 4. Otomatisasi CI/CD & Quality Gates

### 4.1 Security Quality Gates & Fail-Fast

**Buka:**
1. Halaman ringkasan run → **graph job**
2. Di `devsecops.yml`, tunjukkan `needs:` di job `build-images` (butuh 8 job lolos) dan `fail-fast: true`
3. PR demo yang gagal (dari Tahap 7 checklist): job merah, sedangkan build/DAST/deploy *skipped*

**Jelaskan:**
- "Pipeline punya 4 tahap. Tahap 1 menjalankan 8 job keamanan paralel. Kalau satu saja gagal, image tidak dibuild, DAST tidak jalan, dan tidak ada deploy."
- "Setiap scanner dikonfigurasi keluar dengan error untuk temuan High/Critical. Itulah gate-nya."
- "Semua GitHub Action di-pin ke SHA commit, sehingga tag yang digeser oleh pihak lain tidak bisa menyusupkan kode ke pipeline kami (serangan supply chain)."

### 4.2 DAST & Dynamic Testing Integration

**Buka:**
1. Job **DAST - OWASP ZAP** → step smoke test (19 cek PASS), ZAP baseline, ZAP API scan
2. File `zap-api.html` dari artifact `dast-reports`
3. `.zap/rules.tsv`: rule berisiko tinggi di-set `FAIL`
4. `docs/openapi.yaml`: spec yang dipakai ZAP untuk menyerang API

**Jelaskan:**
- "Aplikasi dijalankan di staging (docker compose) dari image hasil build, lalu diserang otomatis sebelum boleh di-deploy."
- "Ada 3 lapis: smoke test keamanan buatan sendiri (bypass auth, JWT `alg=none`, rate limit), ZAP baseline (pasif), dan ZAP API scan (aktif + login dengan token admin)."
- **Temuan nyata dari ZAP yang sudah diperbaiki:**
  1. Upload multipart rusak membuat server error 500. Sekarang dibalas 400.
  2. Payload XSS bisa tersimpan di audit log lewat username login. Sekarang username divalidasi.

**Kalau ditanya:**
- *Kenapa API scan langsung ke backend dan rate limit dimatikan?* Awalnya ZAP melaporkan SQL injection. Setelah diselidiki, itu false positive: ZAP membandingkan respon 401 dengan 429 (rate limit) dan menganggapnya perubahan hasil query. Jadi khusus API scan rate limit dimatikan, sedangkan rate limit sendiri diuji terpisah di smoke test. Keputusan ini didokumentasikan, bukan disembunyikan.

### 4.3 Pipeline Efficiency & Speed

**Buka:**
1. Halaman ringkasan run → bagian **Ringkasan pipeline** (tabel durasi per job)
2. **Insights → Actions performance metrics** (kalau tersedia)
3. Di `devsecops.yml`: `concurrency: cancel-in-progress`, `cache: npm`, `cache-from: type=gha`, `timeout-minutes`

**Jelaskan:**
- "Tahap pemindaian paralel. Durasi tahap 1 sama dengan job paling lambat, bukan jumlah semuanya."
- "Ada cache dependency npm dan cache layer Docker. Image dibuild sekali lalu dipakai ulang di DAST dan deploy."
- "Push baru otomatis membatalkan run lama di branch yang sama. Scan berat (Dependency-Check penuh) dijadwalkan mingguan supaya tidak memperlambat setiap push."
- Sebutkan angka total durasi dari tabel, misal "pipeline lengkap ± X menit, tahap scan ± Y menit".

---

## 5. Observabilitas & Respon Insiden

### 5.1 Centralized Logging & SIEM Integration

**Buka:**
1. Kibana → Discover → filter `app.security : true`. Tunjukkan event `login_failed`, `authz_denied`, `ijazah_revoked`.
2. Aplikasi → menu **Admin → Jejak audit**
3. `backend/src/logger.ts`: log JSON, redaksi field sensitif (`password`, `authorization`)
4. `monitoring/filebeat/filebeat.yml`

**Jelaskan:**
- "Semua container menulis log JSON terstruktur. Filebeat mengirimnya ke Elasticsearch, lalu dianalisis di Kibana."
- "Event keamanan diberi penanda `security: true` agar mudah difilter atau dijadikan rule SIEM."
- "Password dan token otomatis disensor sebelum masuk log."

### 5.2 Real-time Monitoring & Alerting

**Demo langsung (paling meyakinkan):**

Siapkan 2 terminal Git Bash dan 2 tab browser:

| Layar | Isi |
|---|---|
| Terminal 1 (pemantau) | `bash scripts/check-alerts.sh --watch`: status ke-9 alert, refresh tiap 10 detik |
| Terminal 2 (penyerang) | Tempat menjalankan `bash scripts/simulate-attack.sh <skenario>` |
| Tab Grafana | http://localhost:3002 → dashboard *Vault Ijazah - Security & Operations* (grafiknya melonjak) |
| Tab Alertmanager | http://localhost:9093 → alert muncul di sini |

Alur demo:

1. Tunjukkan semua alert masih abu-abu (*inactive*) di terminal 1.
2. Di terminal 2 jalankan satu skenario, misalnya `bash scripts/simulate-attack.sh forged`.
3. Dalam 15–60 detik, status di terminal 1 berubah: *inactive* (abu-abu) → *pending* (kuning) → *firing* (merah).
4. Buka Alertmanager: alert muncul lengkap dengan severity dan ringkasannya.
5. Buka Grafana: tunjukkan grafik yang melonjak.

Daftar skenario `scripts/simulate-attack.sh`:

| Skenario | Yang disimulasikan | Alert | Waktu |
|---|---|---|---|
| `bruteforce` | 30 tebakan password untuk user `attacker` | `BruteForceLogin` | ±1,5 menit |
| `unauthorized` | 30 akses API admin tanpa token / token palsu `alg=none` | `UnauthorizedAccessSpike` | ±5 detik |
| `forged` | 20 verifikasi ijazah palsu (hash acak) | `ForgedDiplomaAttempts` | ±5 detik |
| `tamper` | Orang dalam mengubah nama ijazah langsung di database. Status berubah `VALID` → `TAMPERED`, lalu nama dikembalikan | `MetadataTampered` | ±10 detik |
| `revoke` | Akun admin "dibajak": 6 ijazah simulasi diterbitkan lalu dicabut | `MassRevocation` | ±1 menit |
| `security` | Kelima skenario di atas berurutan | 5 alert keamanan | ±3 menit |
| `backend-down` | Backend dimatikan. Skrip menunggu sampai alert firing, lalu menyalakannya lagi | `BackendDown` | ±1,5 menit |
| `chain-down` | Jaringan node blockchain diputus 7,5 menit sambil pengguna terus memverifikasi. Dipulihkan otomatis | `BlockchainUnreachable`, `HighErrorRate`, `SlowResponses` | ±8 menit |

Catatan saat demo:

- **Rekomendasi untuk presentasi:** `forged` atau `tamper`. Keduanya cepat, dan `tamper` sekaligus memperlihatkan blockchain mendeteksi manipulasi database.
- **Setelah `bruteforce`, login dari laptop yang sama diblok rate limit nginx ±1 menit.** Ini perilaku yang benar, jadi jalankan `bruteforce` paling akhir.
- **Alert kembali *inactive* sendiri** setelah 5–10 menit tanpa serangan, karena rule mengukur jendela waktu terakhir.
- **Skenario `tamper` dan `revoke` meninggalkan ijazah bernama "Simulasi …"** di daftar. Gunakan prodi "Simulasi Serangan" untuk membedakannya dari data demo.
- **Kalau `backend-down` sedang aktif, alert keamanan tidak diteruskan Alertmanager.** Itu efek `inhibit_rules`, bukan bug (lihat "Kalau ditanya" di bawah).

**Jelaskan:**
- "Backend mengekspos metrik keamanan: login gagal, akses ditolak, hasil verifikasi, status blockchain."
- "Ada 9 rule alert, dari brute force, ijazah palsu, data tampering, sampai backend atau blockchain mati. Alert dikirim ke Alertmanager."
- "Rule alert juga diperlakukan sebagai kode: ada unit test promtool (`monitoring/prometheus/alerts.test.yml`, 13 kasus) yang berjalan di CI. Setiap alert diuji **menyala saat serangan** dan **diam saat kondisi normal**."

**Hasil uji serangan langsung (17 Des 2026, stack Docker lokal):**

| Skenario serangan / gangguan | Alert | Hasil |
|---|---|---|
| 30 percobaan login user tak dikenal selama 75 detik (12 lolos nginx, 18 diblok 429) | `BruteForceLogin` (critical) | Firing ±1 menit setelah mulai |
| 30 request tanpa token / token palsu `alg=none` dalam 2 detik | `UnauthorizedAccessSpike` | Firing |
| 20 verifikasi hash acak | `ForgedDiplomaAttempts` | Firing |
| Nama di database diubah langsung lalu diverifikasi | `MetadataTampered` (critical) | Status verifikasi `TAMPERED`, alert firing |
| 6 ijazah dicabut dalam 2 menit | `MassRevocation` | Firing |
| Container backend dimatikan | `BackendDown` (critical) | Firing setelah ±1,5 menit |
| Jaringan node blockchain diputus 7,5 menit sambil pengguna terus memverifikasi | `BlockchainUnreachable`, `HighErrorRate`, `SlowResponses` | Firing setelah ±2 menit / ±6 menit / ±9 menit |

**Dua bug yang ditemukan dari uji ini dan sudah diperbaiki** (cerita bagus untuk dosen):

1. **Serangan cepat lolos dari deteksi.** Counter berlabel di prom-client baru muncul saat pertama kali bertambah. Serangan 30 request dalam 2 detik terjadi di antara dua scrape (15 detik), sehingga Prometheus melihat nilai awal sudah 30 dan `increase()` = 0. Akibatnya `UnauthorizedAccessSpike` dan `ForgedDiplomaAttempts` tidak menyala. Perbaikan: semua kombinasi label diinisialisasi ke 0 saat backend start (`backend/src/metrics.ts`), dan dijaga dengan test backend.
2. **False positive `SlowResponses`.** Penerbitan dan pencabutan butuh 2–5 detik karena menunggu konfirmasi blok (block time 2 detik). Ini normal, tapi membuat p95 melewati 2 detik setiap kali admin bekerja. Perbaikan: rute tulis ke blockchain dikecualikan dari rule. Alert yang terlalu sering palsu membuat tim mengabaikan alert (*alert fatigue*).

**Kalau ditanya:**
- *Alert dikirim ke mana?* Saat ini ke Alertmanager (UI `localhost:9093`) dan dikelompokkan berdasarkan severity. Untuk produksi, receiver tinggal diarahkan ke webhook Discord/Slack/Telegram atau email (URL webhook disimpan sebagai secret).
- *Kenapa saat backend mati alert keamanan tidak muncul?* Ada `inhibit_rules`: kalau `BackendDown` aktif, alert keamanan ditahan supaya tim fokus pada akar masalah dan tidak dibanjiri alert turunan.

### 5.3 Incident Response & Rollback

**Buka:**
1. [03-sop-respon-insiden.md](03-sop-respon-insiden.md): 5 SOP dengan tingkat keparahan dan langkah NIST
2. `deploy/ansible/deploy.yml`: blok `rescue` (rollback otomatis)
3. Run pipeline dengan `rollback_drill` → log: deploy image rusak → gagal → `rollout undo` → image kembali ke `backend:local`
4. `deploy/ansible/contain-incident.yml`: kill-switch smart contract

**Jelaskan:**
- "Kalau deploy gagal smoke test, Ansible otomatis rollback ke revisi sebelumnya. Ini kami latih di pipeline dengan image yang sengaja dirusak."
- "Untuk insiden serius seperti kunci issuer bocor, ada kill-switch `pause()`. Penerbitan dan pencabutan berhenti, tapi verifikasi publik tetap jalan."

---

## 6. Dokumentasi

| Item | Tunjukkan |
|---|---|
| 6.1 Dokumen perancangan (minggu 6) | Laporan yang disusun dari `docs/01` + `docs/02` (diunggah ke LMS) |
| 6.2 Demo aplikasi (minggu 11) | Ikuti skenario demo di bawah |
| 6.3 Paper (minggu 14) | Paper di LMS. Bahannya `docs/`, screenshot, dan angka-angka pipeline |

---

## Skenario demo aplikasi (± 5 menit)

| Langkah | Aksi | Hasil yang ditunjukkan |
|---|---|---|
| 1 | Login admin → **Penerbitan** → isi data + unggah PDF asli | Tx hash + tautan verifikasi (tercatat di blockchain) |
| 2 | Logout → **Verifikasi** → pilih PDF asli | **Ijazah asli** + detail blockchain |
| 3 | Pilih PDF yang diedit 1 karakter | **Tidak terdaftar**: hash berubah, jadi pemalsuan terdeteksi |
| 4 | Di terminal, ubah nama langsung di database (perintah di bawah), lalu verifikasi ulang | **Data tidak konsisten**, karena blockchain mendeteksi manipulasi database |
| 5 | Dashboard → **Cabut** ijazah dengan alasan → verifikasi ulang | **Ijazah dicabut** + alasan |
| 6 | Menu **Admin → Jejak audit** | Semua aksi tercatat (siapa, kapan, IP) |

Perintah untuk langkah 4:
```bash
docker compose exec backend node -e "new (require('node:sqlite').DatabaseSync)('/data/vault.db').exec(\"UPDATE ijazah SET nama='Orang Lain'\")"
```

> **Tips:** setelah langkah 4, kembalikan datanya atau langsung lanjut ke langkah 5 dengan PDF lain, supaya tampilan demo tetap rapi.

---

## Kalimat pembuka (30 detik)

> "Vault Ijazah adalah sistem penerbitan dan verifikasi ijazah berbasis blockchain. Masalah yang kami selesaikan: ijazah palsu sulit dideteksi. Solusinya, setiap ijazah dicatat sidik jarinya di smart contract, sehingga siapa pun bisa mengecek keaslian dalam hitungan detik. Dari sisi DevSecOps, setiap perubahan kode melewati 8 jenis pemindaian keamanan, DAST, dan deploy otomatis dengan rollback. Pipeline otomatis berhenti kalau ditemukan kerentanan tinggi."

## Kalau ada yang tidak berjalan saat presentasi

- **Jangan panik, tunjukkan bukti cadangan:** screenshot dari Tahap 1-8 di [06-langkah-setelah-push.md](06-langkah-setelah-push.md) dan artifact laporan yang sudah diunduh.
- **Pipeline lama berjalan:** tunjukkan run sebelumnya yang sudah hijau.
- **Kibana berat atau tidak menyala:** tunjukkan log JSON langsung dengan `docker compose logs backend --tail 20`, lalu tunjukkan halaman jejak audit.
