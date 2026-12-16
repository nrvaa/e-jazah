# 2. Threat Model (STRIDE)

Metode: STRIDE per elemen data flow diagram. Model yang sama tersedia dalam format OWASP Threat Dragon di [threat-model/vault-ijazah.threat-dragon.json](threat-model/vault-ijazah.threat-dragon.json). Buka lewat Threat Dragon → *Open existing model*.

## 2.1 Aset yang dilindungi

| Aset | Mengapa penting |
|---|---|
| Integritas catatan ijazah | Inti nilai sistem: ijazah palsu tidak boleh terverifikasi asli |
| Kredensial issuer / admin | Siapa pun yang memegangnya bisa menerbitkan ijazah "asli" |
| Kunci enkripsi vault, JWT secret | Bocor berarti file ijazah terbaca atau token bisa dipalsukan |
| Data pribadi lulusan (nama, NIM) | Kewajiban perlindungan data pribadi |
| Ketersediaan layanan verifikasi | Dipakai pihak luar (HRD, instansi) |

## 2.2 Data flow diagram dan trust boundary

```mermaid
flowchart LR
  subgraph TB1[Trust boundary: Internet]
    U1((Verifikator))
    U2((Issuer/Admin))
  end
  subgraph TB2[Trust boundary: DMZ]
    P1[nginx]
  end
  subgraph TB3[Trust boundary: Aplikasi]
    P2[Backend API]
    D1[(SQLite)]
    D2[(Vault file)]
  end
  subgraph TB4[Trust boundary: Blockchain]
    P3[Anvil + IjazahRegistry]
  end
  U1 -- "F1: GET /verify/hash" --> P1
  U2 -- "F2: login, issue, revoke (JWT)" --> P1
  P1 -- F3 --> P2
  P2 -- F4 --> D1
  P2 -- F5 --> D2
  P2 -- "F6: JSON-RPC tx" --> P3
```

## 2.3 Ancaman dan mitigasi

Skor risiko = Likelihood (1-3) × Impact (1-3). Tinggi ≥ 6, Sedang 3-5, Rendah ≤ 2.

| ID | STRIDE | Elemen | Ancaman | L | I | Risiko | Mitigasi (implementasi) | Status |
|---|---|---|---|---|---|---|---|---|
| T01 | **S**poofing | F2, P2 | Brute force / credential stuffing ke akun issuer | 3 | 3 | Tinggi | Rate limit nginx (5 req/menit) + express-rate-limit, kunci akun 15 menit setelah 5 kali gagal, bcrypt cost 12, kebijakan password kuat, alert `BruteForceLogin` | Mitigated |
| T02 | Spoofing | P2 | Pemalsuan JWT (alg=none, secret lemah) | 2 | 3 | Tinggi | Algoritma dikunci HS256, validasi `iss`/`aud`, secret ≥ 32 karakter divalidasi saat start, test `alg none` | Mitigated |
| T03 | **T**ampering | D1 | Penyerang yang menembus DB mengubah nama/NIM pada ijazah | 2 | 3 | Tinggi | `metaHash` on-chain dibandingkan saat verifikasi → status `TAMPERED` + alert `MetadataTampered` | Mitigated |
| T04 | Tampering | PDF ijazah | Mengedit PDF asli (ganti nama/IPK) | 3 | 3 | Tinggi | Hash dokumen berubah → `NOT_FOUND`. Catatan on-chain immutable | Mitigated |
| T05 | Tampering | D2 | File di vault diganti | 1 | 2 | Rendah | AES-256-GCM (auth tag 16 byte), cek ulang SHA-256 saat unduh | Mitigated |
| T06 | Tampering | Supply chain | Dependency npm berbahaya / rentan | 2 | 3 | Tinggi | `npm ci` + lockfile, Trivy, npm audit, OWASP Dependency-Check, Dependabot (cooldown 7 hari), SBOM CycloneDX | Mitigated |
| T07 | **R**epudiation | P2 | Issuer menyangkal telah menerbitkan/mencabut ijazah | 2 | 2 | Sedang | Audit log (aktor, IP, waktu), event on-chain `IjazahIssued`/`IjazahRevoked` berisi alamat issuer, log terpusat ELK | Mitigated |
| T08 | **I**nformation disclosure | P3 | Data pribadi bocor lewat blockchain publik | 2 | 3 | Tinggi | Hanya hash yang disimpan on-chain | Mitigated |
| T09 | Information disclosure | F1 | Enumerasi data lulusan lewat endpoint verifikasi | 2 | 2 | Sedang | Harus punya hash SHA-256 (tidak bisa ditebak), NIM disamarkan, rate limit 60 req/menit | Mitigated |
| T10 | Information disclosure | Repo | Secret ter-commit ke Git | 2 | 3 | Tinggi | `.gitignore`, pre-commit gitleaks, gitleaks + TruffleHog di CI, secret dibaca dari file | Mitigated |
| T11 | Information disclosure | P2 | Stack trace / versi server bocor | 2 | 1 | Rendah | Error handler generik, `x-powered-by` dimatikan, `server_tokens off` | Mitigated |
| T12 | Information disclosure | Upload | File berbahaya (bukan PDF) diunggah | 2 | 2 | Sedang | Cek magic bytes `%PDF-`, batas 5 MB, nama file disanitasi, tidak pernah dieksekusi | Mitigated |
| T13 | **D**enial of service | P1, P2 | Flood request / upload besar | 2 | 2 | Sedang | `limit_req` + `limit_conn` nginx, `client_max_body_size`, limit CPU/memori container, ResourceQuota K8s | Mitigated |
| T14 | Denial of service | P3 | Node blockchain mati | 2 | 3 | Tinggi | Readiness probe `/readyz`, alert `BlockchainUnreachable`, state persisten | Mitigated |
| T15 | **E**levation of privilege | P2 | Issuer mengakses fungsi admin | 2 | 2 | Sedang | RBAC middleware per route, test otomatis issuer → 403 | Mitigated |
| T16 | Elevation of privilege | Smart contract | Akun tanpa role memanggil `issue`/`revoke` | 2 | 3 | Tinggi | OpenZeppelin `AccessControl`, test unit, Slither | Mitigated |
| T17 | Elevation of privilege | Container | Container escape / lateral movement | 1 | 3 | Sedang | Non-root, read-only FS, `cap_drop: ALL`, `no-new-privileges`, Pod Security `restricted`, NetworkPolicy default-deny | Mitigated |
| T18 | Elevation of privilege | Kunci issuer bocor | Penyerang menerbitkan ijazah palsu yang terlihat sah | 1 | 3 | Sedang | Kill-switch `pause()` + playbook `contain-incident.yml`, alert `MassRevocation`, rotasi secret | Mitigated (prosedural) |
| T19 | Spoofing | Frontend | XSS untuk mencuri token sesi | 2 | 3 | Tinggi | React auto-escape, CSP ketat tanpa `unsafe-inline`, validasi input server, token di sessionStorage (bukan cookie lintas tab), ZAP DAST | Mitigated |
| T20 | Tampering | Chain lokal | Admin node mereset chain (simulasi) | 1 | 2 | Rendah | Diterima sebagai batasan simulasi. Di produksi pakai jaringan konsorsium/permissioned | Accepted |

## 2.4 Risiko residual

- **Blockchain simulasi.** Satu node Anvil berarti satu pihak bisa mereset chain. Di produksi harus memakai jaringan permissioned multi-node (misal Hyperledger Besu dengan beberapa kampus sebagai validator).
- **Signer di node.** Saat ini transaksi ditandatangani akun unlocked di node lokal. Di produksi gunakan HSM/KMS atau HashiCorp Vault Transit.
- **SQLite 1 replika.** Ketersediaan backend bergantung satu pod; dimitigasi dengan probe dan rollback cepat.
