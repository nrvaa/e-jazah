# Vault Ijazah

Sistem penerbitan dan verifikasi ijazah digital berbasis blockchain, dibangun dengan pendekatan **DevSecOps**. Sidik jari (SHA-256) setiap ijazah dicatat ke smart contract saat diterbitkan, sehingga siapa pun bisa mengecek keaslian PDF ijazah dalam hitungan detik. Jaringan blockchain disimulasikan secara lokal (Anvil + Hardhat).

> Proyek mata kuliah DevSecOps. Pemetaan ke rubrik penilaian ada di [docs/04-pemetaan-rubrik.md](docs/04-pemetaan-rubrik.md).

## Fitur

- **Penerbitan.** Issuer mengunggah PDF dan metadata. Hash dokumen dan hash metadata dicatat ke `IjazahRegistry.sol`, dan PDF disimpan terenkripsi AES-256-GCM.
- **Verifikasi publik.** Pilih file PDF, dan hash dihitung di browser (file tidak dikirim ke server). Hasilnya: `VALID`, `REVOKED`, `NOT_FOUND`, atau `TAMPERED` (database diubah tanpa lewat blockchain).
- **Pencabutan.** Ijazah dicabut dengan alasan, dan statusnya tercatat on-chain.
- **Admin.** Kelola akun petugas (RBAC admin/issuer) dan lihat jejak audit.
- **Kill-switch.** `pause()` di smart contract untuk insiden kebocoran kunci.

## Struktur

```
contracts/      Smart contract Solidity + test Hardhat + skrip deploy (image "deployer")
chain/          Image node blockchain lokal (Anvil) dengan state persisten
backend/        API Express + TypeScript (auth, vault, ethers, metrik, audit)
frontend/       React + Vite, disajikan nginx (reverse proxy, LB, security header)
deploy/k8s/     Manifest Kubernetes (kustomize) + NetworkPolicy
deploy/terraform/  Baseline namespace (Pod Security restricted), quota, limit range
deploy/ansible/    Playbook deploy (rollback otomatis), rollback, containment insiden
monitoring/     Prometheus + alert, Alertmanager, Grafana dashboard, Filebeat
scripts/        Generator secret, security smoke test, verifikasi NetworkPolicy
docs/           Perancangan, threat model, SOP insiden, pemetaan rubrik, panduan pipeline
.github/        Pipeline DevSecOps (GitHub Actions) + Dependabot
```

## Menjalankan secara lokal

Prasyarat: Docker Desktop dan Node.js ≥ 22.13.

```bash
node scripts/gen-secrets.mjs          # buat secret acak di ./secrets (tidak di-commit)
docker compose up -d --build          # chain + deployer + backend + frontend
```

Buka http://localhost:8080. Login petugas memakai username `admin` dan password dari `secrets/admin_password.txt`.

| Tambahan | Perintah | URL |
|---|---|---|
| Monitoring | `docker compose --profile monitoring up -d` | Grafana http://localhost:3002 (admin / `secrets/grafana_admin_password.txt`), Prometheus :9090, Alertmanager :9093 |
| Logging terpusat (RAM ~2 GB) | `docker compose --profile logging up -d` | Kibana http://localhost:5601 → data view `vault-logs-*` |

Menghentikan: `docker compose down`. Reset total (hapus chain dan data): `docker compose down -v`.

### Development tanpa Docker

```bash
cd contracts && npm ci && npx hardhat test          # test smart contract
cd backend   && npm ci && npm test                  # 25 test API & keamanan
cd frontend  && npm ci && npm run dev               # UI di :5173 (proxy /api ke :4000)
```

## Skenario demo

1. **Terbitkan.** Login sebagai admin → *Penerbitan* → isi data dan unggah PDF → muncul tautan verifikasi dan tx hash.
2. **Verifikasi asli.** Buka halaman *Verifikasi* → pilih PDF yang sama → **Ijazah asli**.
3. **Verifikasi palsu.** Edit 1 karakter PDF (atau pakai PDF lain) → **Tidak terdaftar**.
4. **Tampering database.** `docker compose exec backend node -e "new (require('node:sqlite').DatabaseSync)('/data/vault.db').exec(\"UPDATE ijazah SET nama='Orang Lain'\")"` → verifikasi ulang → **Data tidak konsisten**, dan alert `MetadataTampered` muncul.
5. **Cabut.** Dashboard → *Cabut* → verifikasi ulang → **Ijazah dicabut** beserta alasannya.
6. **Serangan.** `bash scripts/simulate-attack.sh security` (atau satu skenario: `bruteforce`, `forged`, `tamper`, ...) sambil memantau `bash scripts/check-alerts.sh --watch` → alert muncul di Alertmanager, lonjakan di Grafana, event `login_failed` di Kibana.
7. **DAST lokal.** `bash scripts/zap-scan.sh all` → OWASP ZAP baseline (pasif) + API scan (aktif, terautentikasi), laporan di `reports/zap-*.html`.
8. **Pipeline.** Tunjukkan run GitHub Actions: graph job, laporan ZAP, hasil Trivy, dan latihan rollback.

## Deploy ke Kubernetes lokal (kind)

Butuh kind, kubectl, Terraform, dan Ansible (di Windows, jalankan Ansible dari WSL).

```bash
kind create cluster --name vault --config deploy/kind-config.yaml
kubectl apply -f https://raw.githubusercontent.com/projectcalico/calico/v3.29.3/manifests/calico.yaml
docker compose build
cd deploy/ansible && ansible-playbook -i inventory.ini deploy.yml
kubectl -n vault-ijazah port-forward svc/frontend 8081:80   # buka http://localhost:8081
bash scripts/verify-netpol.sh
```

## Dokumentasi

1. [Perancangan aplikasi](docs/01-perancangan-aplikasi.md)
2. [Threat model STRIDE](docs/02-threat-model.md) + [model Threat Dragon](docs/threat-model/vault-ijazah.threat-dragon.json)
3. [SOP respon insiden](docs/03-sop-respon-insiden.md)
4. [Pemetaan rubrik](docs/04-pemetaan-rubrik.md)
5. [Panduan pipeline](docs/05-panduan-pipeline.md)
6. [Checklist setelah push ke GitHub](docs/06-langkah-setelah-push.md)
7. [Panduan presentasi per rubrik](docs/07-panduan-presentasi-rubrik.md)
8. [OpenAPI](docs/openapi.yaml)
