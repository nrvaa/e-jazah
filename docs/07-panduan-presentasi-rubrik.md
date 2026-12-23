# 7. Panduan Presentasi per Rubrik

Pegangan saat dosen meminta "tunjukkan rubrik nomor sekian". Setiap item berisi:
- **Buka:** apa yang ditampilkan di layar
- **Jelaskan:** poin yang diucapkan (cukup 2-4 kalimat)
- **Kalau ditanya:** pertanyaan yang mungkin muncul dan jawabannya

Kunci presentasi: **tunjukkan bukti yang berjalan, jangan hanya file konfigurasi.** Urutannya selalu: config → hasil di pipeline → (kalau ada) demo langsung.

> **Catatan link sumber kode:** nomor baris sesuai kondisi repo 22 Des 2026. Kalau kode diubah dan barisnya bergeser, cari nama fungsi atau step yang disebut di kolom "Isi".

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

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [docs/01-perancangan-aplikasi.md](../docs/01-perancangan-aplikasi.md) | Dokumen desain: kebutuhan, arsitektur, sequence diagram, Secure SDLC |
| [contracts/contracts/IjazahRegistry.sol:42](../contracts/contracts/IjazahRegistry.sol#L42) | Smart contract: `issue()` (baris 42), `revoke()` (55), `verify()` (70), kill-switch `pause()` (81) |
| [backend/src/crypto.ts:21](../backend/src/crypto.ts#L21) | `metadataHash()` (sidik jari metadata on-chain) dan `encrypt()` AES-256-GCM (baris 27) |
| [backend/src/routes/verify.ts:22](../backend/src/routes/verify.ts#L22) | Logika verifikasi: `VALID` / `REVOKED` / `NOT_FOUND` / `TAMPERED` |
| [backend/src/routes/ijazah.ts:18](../backend/src/routes/ijazah.ts#L18) | Validasi input penerbitan (zod) dan cek file PDF |
| [docs/openapi.yaml](../docs/openapi.yaml) | Spesifikasi API (14 endpoint) |
| [docker-compose.yml:18](../docker-compose.yml#L18) | Arsitektur container dan 5 jaringan (baris 165) |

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

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [docs/threat-model/vault-ijazah-dfd-level0.threat-dragon.json](../docs/threat-model/vault-ijazah-dfd-level0.threat-dragon.json) | DFD level 0 (konteks), 18 threat. Buka di OWASP Threat Dragon |
| [docs/threat-model/vault-ijazah-dfd-level1.threat-dragon.json](../docs/threat-model/vault-ijazah-dfd-level1.threat-dragon.json) | DFD level 1 (proses utama), 29 threat |
| [docs/threat-model/vault-ijazah-dfd-level2.threat-dragon.json](../docs/threat-model/vault-ijazah-dfd-level2.threat-dragon.json) | DFD level 2: autentikasi, penerbitan, verifikasi (31 threat) |
| [docs/02-threat-model.md](../docs/02-threat-model.md) | Tabel STRIDE, skor risiko, mitigasi, risiko residual |
| [backend/src/routes/auth.ts:10](../backend/src/routes/auth.ts#L10) | Contoh mitigasi T01 brute force: lockout 5x gagal (baris 10, 61-70) + rate limit (39) |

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

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [.github/workflows/devsecops.yml:145](../.github/workflows/devsecops.yml#L145) | Job `semgrep`, step scan di baris 154 (`--error` = gagal bila ada temuan) |
| [.github/workflows/devsecops.yml:80](../.github/workflows/devsecops.yml#L80) | Job `slither` (Solidity, `--fail-high`) + perbaikan path SARIF (baris 100) |
| [.github/workflows/devsecops.yml:165](../.github/workflows/devsecops.yml#L165) | Job `sonarqube` (quality gate) |
| [.semgrepignore](../.semgrepignore) | Path yang dikecualikan Semgrep |
| [contracts/slither.config.json](../contracts/slither.config.json) | Konfigurasi Slither |
| [sonar-project.properties](../sonar-project.properties) | Konfigurasi SonarQube |
| [backend/src/crypto.ts:30](../backend/src/crypto.ts#L30) | Temuan Semgrep yang diperbaiki: `authTagLength: 16` pada AES-GCM |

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

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [.github/workflows/devsecops.yml:185](../.github/workflows/devsecops.yml#L185) | Job `sca`: Trivy filesystem (baris 194), Dependency-Check (222) |
| [.github/workflows/devsecops.yml:109](../.github/workflows/devsecops.yml#L109) | Job `backend` dan `frontend` (129): `npm audit --audit-level=high` |
| [.github/workflows/devsecops.yml:316](../.github/workflows/devsecops.yml#L316) | SBOM CycloneDX per image |
| [.github/dependabot.yml](../.github/dependabot.yml) | Dependabot: npm, docker, github-actions, cooldown 7 hari |
| [backend/package.json](../backend/package.json) | Perbaikan temuan SCA: `overrides` untuk `ws`, upgrade `zod` |
| [.trivyignore](../.trivyignore) | Pengecualian Trivy beserta alasannya |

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

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [.github/workflows/devsecops.yml:46](../.github/workflows/devsecops.yml#L46) | Gitleaks (baris 46) dan TruffleHog (52) memindai seluruh riwayat git |
| [.gitleaks.toml](../.gitleaks.toml) | Rule Gitleaks + rule khusus (kunci AES, private key Ethereum) |
| [.gitleaksignore](../.gitleaksignore) | False positive yang sudah ditinjau (token palsu `alg=none`) |
| [.pre-commit-config.yaml](../.pre-commit-config.yaml) | Gitleaks di laptop sebelum commit |
| [scripts/gen-secrets.mjs](../scripts/gen-secrets.mjs) | Pembuat secret acak (`--rotate` untuk rotasi) |
| [backend/src/config.ts:29](../backend/src/config.ts#L29) | Secret dibaca dari file (`*_FILE`), bukan environment variable |
| [docker-compose.yml:172](../docker-compose.yml#L172) | Docker secrets |
| [.gitignore](../.gitignore) | Folder `secrets/` tidak pernah masuk git |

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

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [.github/workflows/devsecops.yml:278](../.github/workflows/devsecops.yml#L278) | Job `build-images` (matrix 4 image), Trivy image scan di baris 303 |
| [backend/Dockerfile:25](../backend/Dockerfile#L25) | Multi-stage, npm dihapus dari runtime, `USER` non-root (baris 25) |
| [frontend/Dockerfile](../frontend/Dockerfile) | nginx-unprivileged (non-root) |
| [chain/Dockerfile:7](../chain/Dockerfile#L7) | Perbaikan 10 CVE OS: `apt-get upgrade` (baris 7) |
| [contracts/Dockerfile](../contracts/Dockerfile) | Image deployer minimal (hanya ethers) |

**Buka:**
1. Job **Build & scan image** (4 matrix: backend, frontend, deployer, chain) → log Trivy 0 High/Critical
2. `backend/Dockerfile`: multi-stage build, `USER 1000`, npm dihapus dari image runtime

**Jelaskan:**
- "Image hanya dibuild setelah semua scan tahap 1 lolos. Setelah itu image dipindai Trivy, dan pipeline berhenti kalau ada CVE High/Critical yang sudah punya patch."
- "Image dibuat minimal: base alpine, multi-stage, npm dihapus dari runtime, jalan sebagai non-root."
- **Temuan nyata:** image chain (base Ubuntu) awalnya punya 10 CVE HIGH di paket OS. Diperbaiki dengan `apt-get upgrade` saat build.

### 3.2 Infrastructure as Code Security & Hardening

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [deploy/terraform/main.tf:23](../deploy/terraform/main.tf#L23) | Namespace Pod Security `restricted` (baris 23), ResourceQuota (31), LimitRange |
| [deploy/k8s/backend.yaml:52](../deploy/k8s/backend.yaml#L52) | `securityContext`: non-root, `readOnlyRootFilesystem` (68), drop ALL capabilities, seccomp |
| [deploy/k8s/kustomization.yaml](../deploy/k8s/kustomization.yaml) | Daftar manifest yang di-deploy |
| [.github/workflows/devsecops.yml:242](../.github/workflows/devsecops.yml#L242) | Job `iac`: Checkov (249), Kubescape (256), Hadolint (260) |
| [.checkov.yaml](../.checkov.yaml) | Pengecualian Checkov beserta alasannya |
| [.hadolint.yaml](../.hadolint.yaml) | Konfigurasi Hadolint |
| [docker-compose.yml:8](../docker-compose.yml#L8) | Hardening container: `no-new-privileges`, `cap_drop: ALL` (10), `read_only` (33) |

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

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [deploy/k8s/networkpolicies.yaml:7](../deploy/k8s/networkpolicies.yaml#L7) | NetworkPolicy default-deny + allow minimum |
| [scripts/verify-netpol.sh](../scripts/verify-netpol.sh) | Bukti NetworkPolicy bekerja (dijalankan di CI baris 418) |
| [docker-compose.yml:165](../docker-compose.yml#L165) | Segmentasi jaringan: `app` dan `chain` `internal: true` (baris 167-168) |
| [frontend/nginx.conf:3](../frontend/nginx.conf#L3) | Load balancer `least_conn` (baris 3), rate limit (9), security header (26) |
| [deploy/k8s/frontend.yaml:69](../deploy/k8s/frontend.yaml#L69) | PodDisruptionBudget (69), Ingress (78), 2 replika |
| [scripts/security-smoke.sh](../scripts/security-smoke.sh) | 19 cek keamanan: header, rate limit, bypass auth |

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

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [.github/workflows/devsecops.yml:280](../.github/workflows/devsecops.yml#L280) | `needs:` gerbang: build hanya jalan bila 8 job keamanan lolos |
| [.github/workflows/devsecops.yml:285](../.github/workflows/devsecops.yml#L285) | `fail-fast: true` pada matrix build |
| [.github/workflows/devsecops.yml:386](../.github/workflows/devsecops.yml#L386) | Job `deploy-staging` butuh DAST + SonarQube lolos |
| [.github/workflows/devsecops.yml:3](../.github/workflows/devsecops.yml#L3) | Pemicu pipeline: push, PR, jadwal mingguan, manual |
| [.zap/rules.tsv](../.zap/rules.tsv) | Rule ZAP berisiko tinggi = `FAIL` |

**Buka:**
1. Halaman ringkasan run → **graph job**
2. Di `devsecops.yml`, tunjukkan `needs:` di job `build-images` (butuh 8 job lolos) dan `fail-fast: true`
3. PR demo yang gagal (dari Tahap 7 checklist): job merah, sedangkan build/DAST/deploy *skipped*

**Jelaskan:**
- "Pipeline punya 4 tahap. Tahap 1 menjalankan 8 job keamanan paralel. Kalau satu saja gagal, image tidak dibuild, DAST tidak jalan, dan tidak ada deploy."
- "Setiap scanner dikonfigurasi keluar dengan error untuk temuan High/Critical. Itulah gate-nya."
- "Semua GitHub Action di-pin ke SHA commit, sehingga tag yang digeser oleh pihak lain tidak bisa menyusupkan kode ke pipeline kami (serangan supply chain)."

### 4.2 DAST & Dynamic Testing Integration

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [.github/workflows/devsecops.yml:331](../.github/workflows/devsecops.yml#L331) | Job `dast`: smoke test (352), ZAP baseline (354), ZAP API scan (362) |
| [scripts/zap-scan.sh](../scripts/zap-scan.sh) | Versi lokal ZAP (baseline + API scan) |
| [scripts/security-smoke.sh](../scripts/security-smoke.sh) | Smoke test keamanan buatan sendiri |
| [.zap/rules.tsv](../.zap/rules.tsv) | Rule FAIL/WARN/IGNORE |
| [docs/openapi.yaml](../docs/openapi.yaml) | Spec yang dipakai ZAP untuk menyerang API |
| [backend/src/routes/ijazah.ts:46](../backend/src/routes/ijazah.ts#L46) | Perbaikan temuan ZAP: multipart rusak dibalas 400, bukan 500 |
| [backend/src/routes/auth.ts:17](../backend/src/routes/auth.ts#L17) | Perbaikan temuan ZAP: validasi username (stored XSS di audit log) |

**Buka:**
1. Job **DAST - OWASP ZAP** → step smoke test (19 cek PASS), ZAP baseline, ZAP API scan
2. File `zap-api.html` dari artifact `dast-reports`
3. `.zap/rules.tsv`: rule berisiko tinggi di-set `FAIL`
4. `docs/openapi.yaml`: spec yang dipakai ZAP untuk menyerang API

**Demo ZAP langsung di laptop** (Docker + stack harus menyala):

| Perintah | Yang dilakukan | Durasi |
|---|---|---|
| `bash scripts/zap-scan.sh baseline` | **Pasif.** ZAP menjelajahi seluruh UI lewat nginx dan memeriksa header keamanan, cookie, kebocoran informasi, dan CSP, tanpa mengirim serangan | ±3–4 menit (termasuk unduh image pertama kali) |
| `bash scripts/zap-scan.sh api` | **Aktif.** ZAP login sebagai admin, lalu menyerang ke-14 endpoint di `openapi.yaml` dengan SQL injection, XSS, path traversal, command injection, dll. (164 URL) | ±2–3 menit |
| `bash scripts/zap-scan.sh all` | Keduanya | ±6 menit |

- **Hasil** tampil di terminal (`FAIL-NEW: 0 … PASS: …`). Laporan lengkap ada di `reports/zap-baseline.html` dan `reports/zap-api.html`; buka di browser untuk ditunjukkan ke dosen.
- **Pemulihan otomatis:** selama `api` berjalan, rate limit backend dimatikan sementara. Sesudahnya skrip otomatis menyalakannya lagi dan membuka kunci akun admin (ZAP ikut mencoba login berkali-kali).
- **Bonus demo:** jalankan `bash scripts/check-alerts.sh --watch` di terminal lain. Serangan ZAP ke endpoint login akan memicu alert `BruteForceLogin`. Itu bukti DAST (4.2) dan monitoring (5.2) saling terhubung.
- **Hasil uji lokal 22 Des 2026:**
  - baseline: 0 FAIL, 63 PASS, 2 WARN
  - API scan: 0 FAIL, 104 PASS, 3 WARN

**Arti WARN yang muncul** (tidak berbahaya, sudah ditinjau):

| WARN | Penjelasan |
|---|---|
| ZAP is Out of Date | Versi ZAP di image lebih lama dari rilis terbaru. Versi sengaja dikunci (2.16.1) agar hasil pipeline konsisten |
| Information Disclosure - Suspicious Comments | Kata seperti "TODO"/"debug" di file JavaScript hasil build, berasal dari library pihak ketiga, bukan data sensitif |
| Unexpected Content-Type | Endpoint unduh ijazah mengembalikan `application/pdf`, bukan JSON. Memang begitu desainnya |
| Timestamp Disclosure - Unix | Respon berisi waktu terbit/cabut ijazah. Memang data yang ditampilkan |
| Private IP Disclosure | Jejak audit mencatat IP internal Docker. Endpoint ini hanya bisa diakses admin |

**Jelaskan:**
- "Aplikasi dijalankan di staging (docker compose) dari image hasil build, lalu diserang otomatis sebelum boleh di-deploy."
- "Ada 3 lapis: smoke test keamanan buatan sendiri (bypass auth, JWT `alg=none`, rate limit), ZAP baseline (pasif), dan ZAP API scan (aktif + login dengan token admin)."
- **Temuan nyata dari ZAP yang sudah diperbaiki:**
  1. Upload multipart rusak membuat server error 500. Sekarang dibalas 400.
  2. Payload XSS bisa tersimpan di audit log lewat username login. Sekarang username divalidasi.

**Kalau ditanya:**
- *Kenapa API scan langsung ke backend dan rate limit dimatikan?* Awalnya ZAP melaporkan SQL injection. Setelah diselidiki, itu false positive: ZAP membandingkan respon 401 dengan 429 (rate limit) dan menganggapnya perubahan hasil query. Jadi khusus API scan rate limit dimatikan, sedangkan rate limit sendiri diuji terpisah di smoke test. Keputusan ini didokumentasikan, bukan disembunyikan.

### 4.3 Pipeline Efficiency & Speed

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [.github/workflows/devsecops.yml:21](../.github/workflows/devsecops.yml#L21) | `concurrency`: run lama dibatalkan otomatis |
| [.github/workflows/devsecops.yml:301](../.github/workflows/devsecops.yml#L301) | Cache layer Docker (`type=gha`) |
| [.github/workflows/devsecops.yml:109](../.github/workflows/devsecops.yml#L109) | Cache npm (`setup-node` + `cache: npm`) |
| [.github/workflows/devsecops.yml:441](../.github/workflows/devsecops.yml#L441) | Job `pipeline-report`: tabel durasi per job di Summary |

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

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [backend/src/logger.ts:4](../backend/src/logger.ts#L4) | Log JSON (pino), redaksi field sensitif (baris 4), `securityEvent()` (24) |
| [backend/src/db.ts:84](../backend/src/db.ts#L84) | Tabel `audit_log` (jejak audit permanen) |
| [monitoring/filebeat/filebeat.yml](../monitoring/filebeat/filebeat.yml) | Filebeat: kirim log container ke Elasticsearch |
| [docker-compose.yml:130](../docker-compose.yml#L130) | Elasticsearch, Kibana (141), Filebeat (151), profile `logging` |
| [frontend/src/pages/AdminPage.tsx](../frontend/src/pages/AdminPage.tsx) | Halaman Jejak audit |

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

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [backend/src/metrics.ts:14](../backend/src/metrics.ts#L14) | Metrik keamanan + baseline 0 untuk deteksi serangan cepat (baris 48) |
| [monitoring/prometheus/alerts.yml](../monitoring/prometheus/alerts.yml) | 9 rule alert |
| [monitoring/prometheus/alerts.test.yml](../monitoring/prometheus/alerts.test.yml) | Unit test rule alert (13 kasus, jalan di CI baris 266) |
| [monitoring/prometheus/prometheus.yml](../monitoring/prometheus/prometheus.yml) | Konfigurasi scrape (15 detik) |
| [monitoring/alertmanager/alertmanager.yml](../monitoring/alertmanager/alertmanager.yml) | Routing alert + `inhibit_rules` (baris 18) |
| [monitoring/grafana/dashboards/vault-ijazah.json](../monitoring/grafana/dashboards/vault-ijazah.json) | Dashboard Grafana (10 panel) |
| [scripts/simulate-attack.sh](../scripts/simulate-attack.sh) | Simulasi 7 skenario serangan/gangguan |
| [scripts/check-alerts.sh](../scripts/check-alerts.sh) | Pemantau status alert di terminal |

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
| `pulihkan` | Bukan serangan. Menyambungkan lagi jaringan blockchain kalau `chain-down` terhenti di tengah (laptop sleep/mati), misalnya kalau verifikasi tiba-tiba error terus | – | ±5 detik |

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

**Sumber kode:**

| Lokasi | Isi |
|---|---|
| [docs/03-sop-respon-insiden.md](../docs/03-sop-respon-insiden.md) | 5 SOP respon insiden (IR-01 s.d. IR-05) |
| [deploy/ansible/deploy.yml:48](../deploy/ansible/deploy.yml#L48) | Deploy + `rescue:` rollback otomatis (baris 68) |
| [deploy/ansible/rollback.yml](../deploy/ansible/rollback.yml) | Rollback manual |
| [deploy/ansible/contain-incident.yml:23](../deploy/ansible/contain-incident.yml#L23) | Kill-switch `pause()` smart contract, rotasi JWT |
| [.github/workflows/devsecops.yml:420](../.github/workflows/devsecops.yml#L420) | Latihan rollback di CI (input `rollback_drill`, baris 12) |

**Buka:**
1. [03-sop-respon-insiden.md](03-sop-respon-insiden.md): 5 SOP dengan tingkat keparahan dan langkah NIST
2. `deploy/ansible/deploy.yml`: blok `rescue` (rollback otomatis)
3. Run pipeline dengan `rollback_drill` → log: deploy image rusak → gagal → `rollout undo` → image kembali ke `backend:local`
4. `deploy/ansible/contain-incident.yml`: kill-switch smart contract

**Jelaskan:**
- "Kalau deploy gagal smoke test, Ansible otomatis rollback ke revisi sebelumnya. Ini kami latih di pipeline dengan image yang sengaja dirusak."
- "Untuk insiden serius seperti kunci issuer bocor, ada kill-switch `pause()`. Penerbitan dan pencabutan berhenti, tapi verifikasi publik tetap jalan."

#### Kesiapan mitigasi per skema (kalau ditanya "bagaimana kalau tidak perlu rollback?")

Penanganan disiapkan dalam 3 lapis:
1. **Deteksi:** 9 alert Prometheus, tiap alert dipetakan ke SOP IR-01 s.d. IR-05.
2. **Respon:** 3 playbook Ansible.
3. **Pertahanan bawaan aplikasi:** lockout akun, rate limit nginx, kill-switch `pause()` di kontrak.

Poin kunci: **rollback hanya mengembalikan versi aplikasi (image), bukan data di blockchain.** Transaksi on-chain tidak bisa dibatalkan. Karena itu insiden keamanan ditangani dengan *containment* (hentikan kontrak, cabut sesi), lalu perbaikan data lewat revoke dan terbit ulang.

| Playbook | Aksi | Dipakai untuk |
|---|---|---|
| `deploy.yml` | Deploy + smoke test, **rollback otomatis** bila gagal | Deploy bermasalah |
| `rollback.yml` | Rollback manual ke revisi sebelumnya atau revisi tertentu | Bug yang baru ketahuan setelah deploy |
| `contain-incident.yml` | `pause-contract`, `unpause-contract`, `rotate-jwt` | Kredensial bocor, penerbitan ilegal |

**Skema 1: Deploy baru gagal (rollback otomatis, IR-04)**

Contohnya image baru crash atau API tidak merespons. Alurnya di `deploy.yml`:
1. Catat nomor revisi yang sedang berjalan.
2. Apply manifest, lalu tunggu rollout (batas 180 detik).
3. Smoke test `/api/verify/000…` harus menjawab `NOT_FOUND`.
4. Kalau langkah 2 atau 3 gagal, blok `rescue` menjalankan `kubectl rollout undo` untuk backend dan frontend.
5. Playbook tetap ditandai **gagal** supaya pipeline merah dan tim tahu.

Bukti: GitHub Actions → Run workflow → centang `rollback_drill`.

**Skema 2: Bug baru ketahuan setelah deploy sukses (rollback manual, IR-04)**

Contohnya smoke test lolos, tetapi 1 jam kemudian `HighErrorRate` menyala.
```bash
cd deploy/ansible
ansible-playbook -i inventory.ini rollback.yml                 # ke revisi sebelumnya
ansible-playbook -i inventory.ini rollback.yml -e revision=3   # ke revisi tertentu yang diketahui baik
```
Versi Docker Compose: `git checkout <commit-baik> && docker compose up -d --build`.

**Skema 3: Akun issuer atau JWT secret bocor (containment, IR-02, SEV-1)**

Contohnya `MassRevocation` menyala karena pencabutan massal tak dikenal. Rollback **tidak menolong** di sini, karena aplikasinya tidak salah; yang terjadi adalah penyalahgunaan akses. Target penanganan ≤ 15 menit:
```bash
cd deploy/ansible
ansible-playbook -i inventory.ini contain-incident.yml -e ir_action=pause-contract
ansible-playbook -i inventory.ini contain-incident.yml -e ir_action=rotate-jwt
```
1. `pause-contract`: `issue` dan `revoke` ditolak (`whenNotPaused`). `verify()` tetap jalan karena hanya membaca.
2. `rotate-jwt`: secret baru, Secret K8s diperbarui, backend di-restart. Semua token lama, termasuk milik penyerang, tidak berlaku.
3. Analisis: periksa `GET /api/audit` dan event on-chain.
4. Perbaikan: ganti password akun, cabut ijazah ilegal, terbitkan ulang ijazah yang dicabut tidak sah.
5. Pemulihan: `ir_action=unpause-contract`, lalu pantau `MassRevocation`.

**Skema 4: Brute force atau akses tanpa izin (IR-01, SEV-2), tanpa rollback**
- **Otomatis:** akun terkunci 15 menit setelah 5 kali gagal; nginx membatasi login 5 request/menit.
- **Manual:** blokir IP di nginx (`deny <ip>;`), lalu redeploy.
- **Kalau ada login sukses dari IP penyerang:** anggap akun bocor dan lanjut ke Skema 3.

**Skema 5: Data di database diubah (IR-03, SEV-1)**

Pemicunya alert `MetadataTampered`.
1. Blockchain adalah sumber kebenaran, jadi hasil verifikasi otomatis **TAMPERED** dan pengguna tidak tertipu.
2. Simpan salinan database sebagai bukti forensik.
3. Pulihkan baris dari backup, lalu rotasi kunci enkripsi bila server dianggap disusupi.

**Skema 6: Layanan mati (IR-04)**

| Kejadian | Penanganan |
|---|---|
| Backend mati | K8s me-restart otomatis (liveness probe). Kalau penyebabnya versi baru, jalankan `rollback.yml` |
| Blockchain mati | `kubectl rollout restart statefulset/chain`; state dimuat ulang dari volume |
| Jaringan chain putus (lokal) | `bash scripts/simulate-attack.sh pulihkan` |

**Skema 7: Ijazah palsu beredar (IR-05, SEV-3)**

Pemicunya `ForgedDiplomaAttempts`. Sistem sudah bekerja karena ijazah palsu ditolak, jadi tidak ada tindakan teknis. Lacak IP sumbernya dan laporkan ke bagian hukum kampus.

**Ringkasan: kapan rollback, kapan containment**

| Masalahnya di... | Tindakan |
|---|---|
| Kode atau versi aplikasi | Rollback (otomatis `deploy.yml` / manual `rollback.yml`) |
| Akses atau kredensial | Containment (`pause-contract` + `rotate-jwt`) |
| Data | Forensik + restore; blockchain sebagai acuan |
| Serangan dari luar | Pertahanan otomatis (lockout, rate limit) + blokir IP |

**Keterbatasan (akui jujur kalau ditanya):**
- Di pipeline yang dijalankan hanya `deploy.yml`, beserta rollback otomatis dan `rollback_drill`. `rollback.yml` dan `contain-incident.yml` belum pernah dieksekusi end-to-end.
- Belum ada backup database otomatis; Skema 5 mengandalkan backup manual.
- Blokir IP masih manual (edit nginx), belum ada otomatisasi seperti fail2ban.
- Rotasi kunci enkripsi membuat PDF lama tidak bisa didekripsi; belum ada prosedur migrasi.

Jawaban aman: *"Rollback deploy sudah otomatis dan terbukti lewat rollback drill. Containment sudah disiapkan sebagai playbook dan SOP. Backup database dan blokir IP otomatis adalah pengembangan berikutnya."*

---

## 6. Dokumentasi

| Item | Tunjukkan |
|---|---|
| 6.1 Dokumen perancangan (minggu 6) | Laporan yang disusun dari `docs/01` + `docs/02` (diunggah ke LMS) |
| 6.2 Demo aplikasi (minggu 11) | Ikuti skenario demo di bawah |
| 6.3 Paper (minggu 14) | Paper di LMS. Bahannya `docs/`, screenshot, dan angka-angka pipeline |

**Sumber kode (bahan dokumen):**

| Lokasi | Isi |
|---|---|
| [README.md](../README.md) | Ringkasan proyek, cara menjalankan, alur demo |
| [docs/01-perancangan-aplikasi.md](01-perancangan-aplikasi.md) | Dokumen perancangan (bahan 6.1) |
| [docs/02-threat-model.md](02-threat-model.md) | Threat model STRIDE (bahan 6.1) |
| [docs/03-sop-respon-insiden.md](03-sop-respon-insiden.md) | SOP respon insiden |
| [docs/04-pemetaan-rubrik.md](04-pemetaan-rubrik.md) | Pemetaan setiap rubrik ke implementasi |
| [docs/05-panduan-pipeline.md](05-panduan-pipeline.md) | Penjelasan pipeline per tahap |
| [SECURITY.md](../SECURITY.md) | Kebijakan keamanan dan pelaporan celah |

---

## Skenario demo aplikasi (± 5 menit)

Siapkan dulu ijazah dummy (sekali sebelum presentasi): `bash scripts/demo-ijazah.sh`. Semua file ada di [demo/ijazah/](../demo/ijazah/README.md), dengan institusi dan nama fiktif yang bertanda SPESIMEN.

| Langkah | Aksi | Hasil yang ditunjukkan |
|---|---|---|
| 1 | **Verifikasi** (tanpa login) → pilih `ijazah-baru.pdf` | **Tidak terdaftar**, karena belum diterbitkan |
| 2 | **Masuk petugas** → login admin → **Penerbitan** → isi data `ijazah-baru.pdf` (tabel di bawah) → **Terbitkan** | "Mencatat ke blockchain..." → tautan verifikasi + tx hash |
| 3 | **Verifikasi** → `ijazah-baru.pdf` lagi | **Ijazah asli** + detail blockchain. Ini proses penambahan dari awal sampai akhir |
| 4 | **Verifikasi** → `ijazah-palsu.pdf` (salinan `ijazah-valid.pdf`, "Lestari" diedit jadi "Lestary") | **Tidak terdaftar**: tampilan sama, tapi hash berubah, jadi pemalsuan terdeteksi |
| 5 | **Verifikasi** → `ijazah-dicabut.pdf` | **Ijazah dicabut** + alasannya |
| 6 | Terminal: `bash scripts/simulate-attack.sh tamper` | Nama di database diubah langsung → **TAMPERED** → nama dikembalikan otomatis. Blockchain mendeteksi manipulasi database |
| 7 | Menu **Admin → Jejak audit** | Semua aksi tercatat (siapa, kapan, IP) |

Data untuk form **Terbitkan ijazah** (langkah 2):

| Field | Isi |
|---|---|
| Nomor ijazah | `UCN/2026/TI/000124` |
| Nama lengkap | `Ahmad Fauzan Hidayat` |
| NIM | `2201234568` |
| Program studi | `Teknik Informatika` |
| Tanggal lulus | 28/08/2026 |
| File PDF ijazah | `demo/ijazah/ijazah-baru.pdf` |

> **Catatan:**
> - Langkah 2 hanya bisa sekali, karena nomor ijazah yang sama akan ditolak ("Nomor ijazah sudah terdaftar"). Penolakan ini juga bisa ditunjukkan sebagai fitur.
> - **Jangan** mengubah database dengan perintah `UPDATE` tanpa `WHERE`, karena semua ijazah ikut berubah dan menjadi TAMPERED secara permanen. Gunakan skenario `tamper` di atas, yang hanya mengubah satu ijazah simulasi lalu memulihkannya.

---

## Kalimat pembuka (30 detik)

> "Vault Ijazah adalah sistem penerbitan dan verifikasi ijazah berbasis blockchain. Masalah yang kami selesaikan: ijazah palsu sulit dideteksi. Solusinya, setiap ijazah dicatat sidik jarinya di smart contract, sehingga siapa pun bisa mengecek keaslian dalam hitungan detik. Dari sisi DevSecOps, setiap perubahan kode melewati 8 jenis pemindaian keamanan, DAST, dan deploy otomatis dengan rollback. Pipeline otomatis berhenti kalau ditemukan kerentanan tinggi."

## Kalau ada yang tidak berjalan saat presentasi

- **Jangan panik, tunjukkan bukti cadangan:** screenshot dari Tahap 1-8 di [06-langkah-setelah-push.md](06-langkah-setelah-push.md) dan artifact laporan yang sudah diunduh.
- **Pipeline lama berjalan:** tunjukkan run sebelumnya yang sudah hijau.
- **Kibana berat atau tidak menyala:** tunjukkan log JSON langsung dengan `docker compose logs backend --tail 20`, lalu tunjukkan halaman jejak audit.
