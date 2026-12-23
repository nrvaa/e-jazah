# 9. Kesinambungan Antarkomponen

[08-dokumentasi-komponen.md](08-dokumentasi-komponen.md) membahas tiap bagian secara terpisah. Dokumen ini membahas bagaimana bagian-bagian itu saling bergantung: siapa memanggil siapa, data apa yang lewat di antaranya, urutan start, dan apa yang ikut terdampak kalau satu bagian diubah.

## 9.1 Peta ketergantungan

```mermaid
flowchart TB
  subgraph build[Waktu build / CI]
    SRC[Kode sumber] --> PIPE[Pipeline DevSecOps]
    PIPE -->|image teruji| IMG[(4 image<br/>chain, deployer, backend, frontend)]
  end

  subgraph run[Waktu jalan]
    SEC[(secrets/*.txt)] -->|Docker secret / K8s Secret| BE
    CH[chain<br/>Anvil :8545] -->|healthy| DEP[deployer]
    DEP -->|localchain.json<br/>alamat + ABI| BE[backend :4000]
    BE -->|JSON-RPC issue/revoke/verify| CH
    FE[frontend nginx :8080] -->|/api/*| BE
    USER((Pengguna)) --> FE
    BE -->|/metrics| PROM[Prometheus]
    PROM --> AM[Alertmanager]
    PROM --> GRAF[Grafana]
    BE -->|log JSON stdout| FB[Filebeat] --> ES[(Elasticsearch)] --> KIB[Kibana]
  end

  subgraph ops[Operasi]
    AM -->|alert| SOP[SOP IR-01..05]
    SOP --> ANS[Ansible: rollback / containment]
    ANS -->|pause kontrak, rotasi JWT, rollout undo| run
  end

  IMG --> run
```

Ringkasnya ada tiga lingkaran yang saling menyambung:
1. **Build:** kode → pipeline → image yang sudah lolos semua gate.
2. **Runtime:** chain → deployer → backend → frontend → pengguna.
3. **Operasi:** backend → metrik/log → alert → SOP → Ansible → kembali mengubah runtime.

## 9.2 Urutan start

Urutan ini ditegakkan oleh mekanisme yang berbeda di tiap lingkungan, tapi hasilnya sama.

| # | Langkah | Docker Compose | Kubernetes | Kalau gagal |
|---|---|---|---|---|
| 0 | Secret tersedia | `node scripts/gen-secrets.mjs` sebelum `up` | Ansible cek file lalu buat Secret | Compose gagal memasang secret; Ansible berhenti di langkah pertama |
| 1 | Namespace + kuota | - | Terraform (dipanggil Ansible) | Manifest tidak bisa diterapkan |
| 2 | Chain siap | Healthcheck `cast block-number` | readinessProbe yang sama | Deployer menunggu 60 detik lalu gagal |
| 3 | Kontrak terpasang | `deployer` dengan `depends_on: chain: service_healthy` | initContainer `deploy-contract` | Backend tidak start (compose: `service_completed_successfully`; K8s: init gagal) |
| 4 | Backend siap | Healthcheck `/healthz` | startup/readiness (`/readyz` = DB + chain) | Frontend tidak start (compose) / pod tidak menerima trafik (K8s) |
| 5 | Frontend siap | `depends_on: backend: service_healthy` | readinessProbe `/nginx-health` | - |
| 6 | Verifikasi akhir | DAST menunggu `GET /api/verify/000…0` | Smoke test Ansible harus dapat `NOT_FOUND` | K8s: rollback otomatis |

Smoke test memakai hash nol karena jawabannya (`NOT_FOUND`) hanya bisa didapat kalau seluruh rantai frontend → backend → chain → kontrak berfungsi.

## 9.3 Kontrak data antarkomponen

Setiap sambungan punya "kontrak" yang harus dijaga kedua sisi. Ini titik yang paling sering rusak saat salah satu sisi diubah.

| Dari → ke | Media | Bentuk data | Didefinisikan di | Dipakai di |
|---|---|---|---|---|
| Deployer → backend | File `/deployments/localchain.json` di volume `deployments` (compose) / PVC `backend-data` subPath `deployments` (K8s) | `{ address, admin, chainId, abi, ... }` | `contracts/scripts/deploy.js` | `backend/src/ledger.ts` (hanya `address`), `deploy/ansible/contain-incident.yml` (`address`, `admin`) |
| Backend → kontrak | JSON-RPC ke `RPC_URL` | ABI fungsi `issue`, `revoke`, `verify`, `paused` | `IjazahRegistry.sol` | ABI manual di `backend/src/ledger.ts` |
| Backend (hash dokumen) ↔ browser | Hex SHA-256 64 karakter | SHA-256 atas byte PDF mentah | `crypto.ts: sha256Hex` | `frontend/src/api.ts: sha256File` |
| Backend (hash metadata) ↔ kontrak | `bytes32` | SHA-256 dari `JSON.stringify([nomorIjazah, nama, nim, prodi, tanggalLulus])` | `crypto.ts: metadataHash` | Saat terbit (disimpan on-chain) dan saat verifikasi (dibandingkan) |
| Frontend → backend | HTTP `/api/*`, JWT di header `Authorization: Bearer` | JSON / multipart | `backend/src/routes/*`, [openapi.yaml](openapi.yaml) | `frontend/src/api.ts`, ZAP API scan |
| nginx → backend | Upstream `backend:4000` | HTTP + header `X-Forwarded-For` | `frontend/nginx.conf` | Backend `trust proxy 1` agar `req.ip` = IP klien asli (dipakai rate limit, audit, log) |
| Backend → Prometheus | `GET /metrics` | Nama metrik + label | `backend/src/metrics.ts` | `monitoring/prometheus/alerts.yml`, dashboard Grafana, `alerts.test.yml` |
| Prometheus → Alertmanager | `alertmanager:9093` | Label `severity`, `category` | `alerts.yml` | Routing dan inhibit di `alertmanager.yml` |
| Backend → Filebeat | stdout JSON (pino) | Field `security`, `event`, `audit`, `user`, `ip` | `backend/src/logger.ts`, pemanggilan `securityEvent()` | Filter Kibana di SOP |
| Compose → Filebeat | Label container `com.docker.compose.project` | `ijazah-chain` | `name:` di `docker-compose.yml` | Kondisi autodiscover `filebeat.yml` |
| Secret → backend | File di `/run/secrets/...` | Teks satu baris | `scripts/gen-secrets.mjs` | `backend/src/config.ts` lewat `*_FILE` |
| Pipeline → deploy | Artifact `image-*.tar.gz` | Image bertag `:local` | Job `build-images` | Job `dast`, `deploy-staging`, `kustomization.yaml`, `group_vars/all.yml` |

## 9.4 Alur end-to-end

### a. Penerbitan ijazah (melewati semua lapisan runtime)

1. Petugas mengisi form di `DashboardPage` → `api.issue(FormData)` → `POST /api/ijazah` dengan JWT dari `sessionStorage`.
2. **nginx**: cek rate limit `api`, ukuran body ≤ 6 MB, teruskan ke `backend_pool`.
3. **backend** `requireAuth(["admin","issuer"])` → multer (≤ 5 MB) → zod → magic bytes `%PDF-`.
4. Hitung `docHash` dan `metaHash`, tolak duplikat di DB.
5. **ledger** baca `localchain.json` (sekali, lalu di-cache) → `issue(docHash, metaHash)` ke **chain** → tunggu receipt (~2-5 detik).
6. Baru setelah transaksi sukses: tulis PDF terenkripsi ke vault, simpan baris DB, tulis `audit_log`.
7. Efek samping: metrik `vault_ijazah_operations_total{op="issue",status="ok"}` naik, log `ijazah_issued` dengan `audit: true` masuk ke Filebeat.
8. Respons berisi `verifyUrl` = `PUBLIC_VERIFY_BASE_URL/<docHash>`, yang mengarah ke route `/verify/:hash` di frontend.

Urutan "chain dulu, DB kemudian" disengaja: kalau chain gagal, tidak ada data yatim di DB (respons 502, metrik `chain_error`).

### b. Verifikasi publik

1. Verifikator memilih PDF → browser menghitung SHA-256 (file tidak dikirim) → navigasi ke `/verify/<hash>`.
2. `GET /api/verify/<hash>` → nginx → backend (rate limit 60/menit).
3. Backend memanggil `verify()` di kontrak dan mencari baris DB dengan hash sama, lalu menentukan status (lihat 8.4).
4. `vault_verifications_total{result=...}` naik. Status `TAMPERED` juga menulis event keamanan `metadata_tampered`.
5. Frontend menampilkan label; NIM sudah disamarkan oleh backend.

### c. Rantai deteksi: dari serangan sampai tindakan

Contoh tampering database (`bash scripts/simulate-attack.sh tamper`):

```mermaid
sequenceDiagram
  participant A as Penyerang
  participant DB as SQLite
  participant U as Verifikator
  participant B as Backend
  participant C as Kontrak
  participant P as Prometheus
  participant AM as Alertmanager
  participant O as Petugas IR
  A->>DB: UPDATE ijazah SET nama=... (tanpa lewat API)
  U->>B: GET /api/verify/<hash>
  B->>C: verify(hash) -> metaHash asli
  B->>DB: baca baris -> hitung metaHash baru
  B-->>U: TAMPERED
  B->>B: verifications{result=TAMPERED}++ dan log security metadata_tampered
  P->>B: scrape /metrics (15 dtk)
  P->>AM: MetadataTampered (critical)
  AM-->>O: notifikasi
  O->>O: SOP IR-03: forensik DB, pulihkan baris yang cocok dengan on-chain
```

Pola yang sama berlaku untuk alert lain:

| Kejadian | Komponen yang mencatat | Metrik / event | Alert | Tindakan (SOP → alat) |
|---|---|---|---|---|
| Login gagal beruntun | `routes/auth.ts` | `vault_login_failures_total`, `login_failed` | `BruteForceLogin` | IR-01 → kunci akun otomatis, blokir IP di nginx |
| Token palsu / role kurang | `auth.ts` | `vault_authz_denied_total`, `invalid_token`/`authz_denied` | `UnauthorizedAccessSpike` | IR-01 |
| Banyak PDF palsu diverifikasi | `routes/verify.ts` | `result="NOT_FOUND"` | `ForgedDiplomaAttempts` | IR-05 |
| Pencabutan massal | `routes/ijazah.ts` | `op="revoke"` | `MassRevocation` | IR-02 → `contain-incident.yml` pause kontrak + rotasi JWT |
| Backend mati | Prometheus (`up`) | - | `BackendDown` | IR-04 → `rollback.yml` |
| Chain tak terjangkau | `/readyz`, `/metrics` | `vault_chain_up` | `BlockchainUnreachable` | IR-04 → restart StatefulSet chain |

### d. Dari commit sampai berjalan di cluster

1. Developer commit → pre-commit gitleaks memeriksa di laptop.
2. Push → tahap 1 pipeline (8 job paralel). Satu gagal, semua tahap berikut batal.
3. `build-images` membuat 4 image dan memindai dengan Trivy. Image yang lolos disimpan sebagai artifact.
4. `dast` menjalankan **docker-compose.yml yang sama** dengan yang dipakai di laptop, dari image tadi (`--no-build`), lalu smoke test dan ZAP. ZAP API scan memakai `docs/openapi.yaml`, jadi OpenAPI harus selalu sesuai dengan route backend.
5. `deploy-staging` memuat **image yang sama** ke kind, lalu Ansible → Terraform → `kubectl apply -k` → smoke test → rollback bila gagal → `verify-netpol.sh`.

Artinya image yang dideploy adalah image yang sudah dipindai dan diuji DAST, bukan hasil build ulang.

## 9.5 Batas jaringan: siapa boleh bicara dengan siapa

Aturan yang sama diterapkan dua kali, sekali untuk compose dan sekali untuk K8s.

| Sambungan | Compose (network) | K8s (NetworkPolicy) |
|---|---|---|
| Pengguna → frontend | Port `127.0.0.1:8080`, network `edge` | Ingress `vault.local` → `frontend:8080` |
| frontend → backend | Network `app` (internal) | `frontend` egress & `backend` ingress port 4000 |
| backend → chain | Network `chain` (internal) | `backend` egress & `chain` ingress port 8545 |
| deployer → chain | Network `chain` | Berjalan di pod backend, jadi ikut aturan backend |
| Prometheus → backend | Network `monitoring` | Ingress dari namespace `monitoring` port 4000 |
| chain → mana pun | Tidak ada (network internal, tanpa internet) | `egress: []` |
| frontend → chain | Tidak satu network | Diblokir (dibuktikan `verify-netpol.sh`) |
| Pod lain → backend | - | Diblokir oleh `default-deny-all` |

Kalau menambah komponen baru yang perlu bicara dengan komponen lama, keduanya harus diubah: network di `docker-compose.yml` dan NetworkPolicy di `deploy/k8s/networkpolicies.yaml`.

## 9.6 Padanan compose ↔ Kubernetes

| Konsep | Docker Compose | Kubernetes |
|---|---|---|
| Deploy kontrak | Service `deployer` sekali jalan | initContainer `deploy-contract` |
| Berbagi `localchain.json` | Volume `deployments` (backend `:ro`) | PVC `backend-data`, subPath `deployments` (backend `readOnly`) |
| Data backend | Volume `backend-data` | PVC `backend-data`, subPath `app` |
| Data chain | Volume `chain-data` | `volumeClaimTemplates` StatefulSet |
| Konfigurasi | `environment:` | ConfigMap `backend-config` |
| Secret | `secrets:` → `/run/secrets/<nama>` | Secret `vault-ijazah-secrets` → `/run/secrets/vault/<nama>` |
| Hardening | Anchor `x-hardening`, `read_only`, `cap_drop` | `securityContext` + Pod Security `restricted` (Terraform) |
| Load balancing | nginx `upstream` | nginx `upstream` + Service frontend (2 replika) |
| Monitoring & logging | Profile `monitoring`, `logging` | Belum dideploy di cluster; NetworkPolicy sudah menyiapkan akses dari namespace `monitoring` |

`CORS_ORIGIN` dan `PUBLIC_VERIFY_BASE_URL` berbeda di kedua lingkungan (`localhost:8080` vs `vault.local`), karena keduanya mengikuti alamat yang dibuka pengguna.

## 9.7 Dampak perubahan: kalau mengubah X, periksa Y

| Perubahan | Ikut diperiksa / diubah |
|---|---|
| Signature fungsi di `IjazahRegistry.sol` | ABI di `backend/src/ledger.ts`, `InMemoryLedger`, test kontrak, perintah `cast send` di `contain-incident.yml` |
| Urutan / field di `metadataHash` | Semua ijazah lama akan berstatus `TAMPERED`. Hanya boleh dengan migrasi |
| Cara hash dokumen (backend atau browser) | Keduanya harus tetap SHA-256 atas byte mentah, kalau tidak semua verifikasi `NOT_FOUND` |
| Route atau payload API | `frontend/src/api.ts`, `docs/openapi.yaml` (dipakai ZAP), `scripts/security-smoke.sh`, `scripts/demo-ijazah.sh`, test backend |
| Nama/label metrik | `monitoring/prometheus/alerts.yml`, `alerts.test.yml`, dashboard Grafana, inisialisasi label di `metrics.ts` |
| Nama event di `securityEvent()` | Query Kibana di SOP ([03-sop-respon-insiden.md](03-sop-respon-insiden.md)) |
| Port backend / nama service | `nginx.conf` upstream, `prometheus.yml`, Service K8s, NetworkPolicy, healthcheck Dockerfile |
| Batas upload | `MAX_UPLOAD_MB` backend dan `client_max_body_size` nginx (harus sedikit lebih besar) serta anotasi Ingress `proxy-body-size` |
| Nama project compose | `filebeat.yml` (kondisi label), nama network `ijazah-chain_app` di job DAST, `simulate-attack.sh` |
| File secret baru | `gen-secrets.mjs`, `docker-compose.yml` `secrets:`, perintah `create secret` di `deploy.yml` dan `contain-incident.yml`, `config.ts` `SECRET_KEYS` |
| Image baru | Matrix `build-images`, `images` di `group_vars/all.yml`, `kustomization.yaml` |
| Komponen baru yang menerima trafik | Network compose + NetworkPolicy + threat model ([02-threat-model.md](02-threat-model.md)) |
| Kunci enkripsi vault | Jangan dirotasi tanpa re-enkripsi semua file `*.enc` |

## 9.8 Mode gagal dan dampaknya ke komponen lain

| Yang gagal | Gejala di hilir | Yang tetap jalan |
|---|---|---|
| Chain | Terbit/cabut 502, verifikasi 503, `/readyz` 503, `BlockchainUnreachable` | Login, daftar ijazah, unduh PDF |
| Deployer gagal | Compose: backend tidak pernah start (`service_completed_successfully`). K8s: initContainer gagal, pod backend tidak jalan | Chain |
| `localchain.json` hilang setelah start | Backend tetap hidup (`/healthz` OK) tapi `/readyz` 503 dan operasi chain gagal; `EthersLedger` membaca ulang file di request berikutnya | Login, daftar ijazah |
| Kontrak di-pause | Terbit/cabut 502 | Verifikasi (fungsi view) |
| Backend | nginx 502 untuk `/api/*`, `BackendDown` | Halaman statis frontend |
| Satu replika frontend | Service mengalihkan ke replika lain (PDB `minAvailable: 1`) | Semua |
| Prometheus/Alertmanager | Tidak ada alert | Aplikasi tidak terpengaruh |
| Elasticsearch/Filebeat | Log terpusat berhenti | Aplikasi dan audit log di SQLite tetap jalan |
| Database diubah langsung | Verifikasi `TAMPERED`, `MetadataTampered` | Data on-chain tetap utuh dan jadi acuan pemulihan |
