# 1. Perancangan Aplikasi Vault Ijazah

## 1.1 Latar belakang

Pemalsuan ijazah sulit dideteksi karena verifikasi masih manual: perusahaan harus menghubungi kampus, dan kampus mencocokkan arsip. Vault Ijazah mencatat sidik jari (hash SHA-256) setiap dokumen ijazah ke blockchain saat diterbitkan. Siapa pun bisa mengecek keaslian sebuah PDF ijazah dalam hitungan detik tanpa menghubungi kampus, dan catatan di blockchain tidak bisa diubah diam-diam, termasuk oleh admin sistem.

Untuk proyek ini jaringan blockchain disimulasikan secara lokal dengan **Anvil** (node Ethereum lokal dari Foundry). Smart contract-nya dikembangkan dan diuji dengan **Hardhat**.

## 1.2 Kebutuhan

| Kode | Kebutuhan fungsional |
|---|---|
| F-01 | Petugas (issuer) login dan menerbitkan ijazah: isi metadata + unggah PDF |
| F-02 | Sistem mencatat hash dokumen dan hash metadata ke smart contract |
| F-03 | File PDF disimpan terenkripsi (AES-256-GCM) di vault |
| F-04 | Publik memverifikasi ijazah dengan memilih file PDF (hash dihitung di browser) atau dari tautan verifikasi |
| F-05 | Issuer dapat mencabut (revoke) ijazah dengan alasan; status tercatat di blockchain |
| F-06 | Admin mengelola akun petugas dan melihat jejak audit |

| Kode | Kebutuhan non-fungsional (keamanan) |
|---|---|
| NF-01 | Data pribadi tidak disimpan on-chain (hanya hash) |
| NF-02 | Autentikasi JWT, RBAC (admin/issuer), penguncian akun setelah 5 kali gagal |
| NF-03 | Semua aksi penting tercatat di audit log dan log terpusat |
| NF-04 | Secret tidak pernah di-commit; dibaca dari file secret (Docker/K8s) |
| NF-05 | Container non-root, read-only filesystem, capability di-drop |
| NF-06 | Pipeline CI/CD berhenti bila ada kerentanan High/Critical |

## 1.3 Arsitektur

```mermaid
flowchart LR
  subgraph Internet
    V[Verifikator / publik]
    I[Petugas akademik]
  end
  subgraph edge[Zona edge]
    N[nginx<br/>reverse proxy + LB<br/>rate limit, security header]
  end
  subgraph app[Zona aplikasi - internal]
    B[Backend API<br/>Express + TypeScript]
    DB[(SQLite<br/>metadata + audit)]
    FS[(Vault file<br/>AES-256-GCM)]
  end
  subgraph chain[Zona blockchain - internal, tanpa internet]
    A[Anvil node<br/>chainId 31337]
    SC[[IjazahRegistry.sol]]
  end
  subgraph obs[Observability]
    P[Prometheus] --> G[Grafana]
    P --> AM[Alertmanager]
    FB[Filebeat] --> ES[(Elasticsearch)] --> K[Kibana]
  end
  V -- HTTPS --> N
  I -- HTTPS --> N
  N -- /api --> B
  B --> DB
  B --> FS
  B -- JSON-RPC --> A
  A --- SC
  P -. scrape /metrics .-> B
  FB -. log container .-> B
```

### Komponen

| Komponen | Teknologi | Tanggung jawab |
|---|---|---|
| Smart contract | Solidity 0.8.24, OpenZeppelin AccessControl + Pausable | Registri hash ijazah, role `ISSUER_ROLE`, revoke, kill-switch `pause()` |
| Node blockchain | Anvil (Foundry) | Simulasi jaringan Ethereum lokal, state persisten di volume |
| Deployer | Hardhat | Compile dan deploy kontrak (idempoten), menulis alamat kontrak ke volume bersama |
| Backend | Node 22, Express 5, ethers v6, node:sqlite | API, autentikasi, enkripsi vault, interaksi kontrak, metrik, audit |
| Frontend | React 19 + Vite, disajikan nginx-unprivileged | UI verifikasi publik, dashboard issuer, halaman admin |
| Observability | Prometheus, Alertmanager, Grafana, Filebeat, Elasticsearch, Kibana | Metrik, alert keamanan, log terpusat |

## 1.4 Alur utama

### Penerbitan ijazah

```mermaid
sequenceDiagram
  actor I as Issuer
  participant N as nginx
  participant B as Backend
  participant C as IjazahRegistry
  participant V as Vault (disk)
  I->>N: POST /api/ijazah (JWT, metadata, PDF)
  N->>B: proxy (rate limit, max 6 MB)
  B->>B: validasi JWT + role, validasi input (zod), cek magic bytes %PDF
  B->>B: docHash = SHA256(pdf), metaHash = SHA256(metadata kanonik)
  B->>C: issue(docHash, metaHash)
  C-->>B: tx receipt (event IjazahIssued)
  B->>V: simpan PDF terenkripsi AES-256-GCM
  B->>B: simpan metadata + audit log
  B-->>I: 201 + tautan verifikasi /verify/<docHash>
```

### Verifikasi publik

1. Verifikator memilih file PDF di browser. Hash SHA-256 dihitung dengan WebCrypto, jadi file tidak pernah dikirim ke server.
2. Browser memanggil `GET /api/verify/<hash>`.
3. Backend membaca `verify(docHash)` dari smart contract, lalu membandingkan `metaHash` on-chain dengan metadata di database.
4. Hasilnya:
   - `VALID`: tercatat dan belum dicabut
   - `REVOKED`: sudah dicabut
   - `NOT_FOUND`: tidak tercatat (palsu atau dokumen sudah diubah)
   - `TAMPERED`: metadata di database diubah tanpa lewat blockchain. Ini mendeteksi serangan langsung ke database.

## 1.5 Model data

**On-chain** (`IjazahRegistry`): `docHash → { metaHash, issuer, issuedAt, revokedAt, exists }`. Tidak ada nama atau NIM.

**Off-chain** (SQLite):
- `users`: akun petugas (bcrypt cost 12), counter login gagal, waktu kunci
- `ijazah`: metadata, `doc_hash`, `meta_hash`, `tx_hash`, status pencabutan
- `audit_log`: siapa, apa, kapan, IP

Saat verifikasi, NIM ditampilkan tersamar (`22******01`).

## 1.6 Keputusan desain

| Keputusan | Alasan |
|---|---|
| Hanya hash yang disimpan on-chain | Blockchain bersifat permanen dan publik; data pribadi di sana melanggar prinsip minimisasi data (UU PDP) |
| Hash metadata ikut dicatat | Mendeteksi manipulasi database (status `TAMPERED`) |
| Hash dihitung di browser saat verifikasi | File ijazah tidak perlu meninggalkan perangkat verifikator |
| `Pausable` di kontrak | Kill-switch kalau kunci issuer bocor (SOP IR-02) |
| Anvil untuk runtime, Hardhat untuk development | Anvil bisa menyimpan state ke disk, jadi data tidak hilang saat container restart; Hardhat unggul untuk test dan tooling |
| Akun unlocked node lokal sebagai signer | Tidak ada private key di repo atau env. Untuk produksi, `SIGNER_PRIVATE_KEY_FILE` dari Vault/K8s Secret |
| SQLite (node:sqlite) | Tanpa dependency native, cukup untuk skala proyek. Konsekuensinya backend 1 replika; frontend 2 replika |

## 1.7 SDLC yang dipakai

Proyek mengikuti **Secure SDLC** dengan pendekatan shift-left:

| Fase | Aktivitas keamanan | Artefak |
|---|---|---|
| Requirement | Kebutuhan keamanan NF-01 s.d. NF-06 | Dokumen ini |
| Design | Threat modeling STRIDE, desain zona jaringan | [02-threat-model.md](02-threat-model.md), `threat-model/vault-ijazah.threat-dragon.json` |
| Implementation | Pre-commit gitleaks, validasi input, secure defaults | `.pre-commit-config.yaml`, kode |
| Verification | Unit test keamanan, SAST, SCA, IaC scan, DAST | `.github/workflows/devsecops.yml` |
| Release | Quality gate, scan image, SBOM | Job `build-images` |
| Deploy | IaC (Terraform), Ansible, NetworkPolicy, rollback otomatis | `deploy/` |
| Operate | Monitoring, alert, log terpusat, SOP insiden | `monitoring/`, [03-sop-respon-insiden.md](03-sop-respon-insiden.md) |
