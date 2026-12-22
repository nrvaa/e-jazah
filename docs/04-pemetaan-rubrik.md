# 4. Pemetaan ke Rubrik Penilaian

Setiap baris rubrik dipetakan ke file implementasi dan bukti yang bisa ditunjukkan saat demo atau dilampirkan di laporan.

## 1. SDLC Design

| No | Aspek | Implementasi | Bukti untuk laporan |
|---|---|---|---|
| 1.1 | Application design | [01-perancangan-aplikasi.md](01-perancangan-aplikasi.md): kebutuhan, arsitektur, sequence diagram, model data, keputusan desain, tabel Secure SDLC | Dokumen rancangan + diagram Mermaid (render di GitHub) |
| 1.2 | Threat modeling | [02-threat-model.md](02-threat-model.md): 20 ancaman STRIDE + skor risiko + mitigasi yang sudah diimplementasi. Model Threat Dragon: [threat-model/vault-ijazah.threat-dragon.json](threat-model/vault-ijazah.threat-dragon.json) | Screenshot diagram di OWASP Threat Dragon + tabel STRIDE |

## 2. Keamanan SDLC & Shift-Left

| No | Aspek | Implementasi | Bukti |
|---|---|---|---|
| 2.1 | SAST | Job `semgrep` (OWASP Top 10, nodejs, typescript, react, jwt, dockerfile, github-actions; `--error` → gagal bila ada temuan blocking), `sonarqube` (quality gate menunggu hasil), `slither` (Solidity, gagal bila High). Jalan di setiap push/PR | Log job Semgrep, tab Security → Code scanning, dashboard SonarCloud. Contoh temuan nyata yang sudah diperbaiki: `gcm-no-tag-length` di `backend/src/crypto.ts` |
| 2.2 | SCA | Job `sca`: Trivy fs (gagal bila High/Critical), OWASP Dependency-Check (`--failOnCVSS 7`, jadwal mingguan), `npm audit --audit-level=high` di job backend/frontend, Dependabot, SBOM CycloneDX per image | Laporan HTML Dependency-Check (artifact `sca-reports`), log Trivy. Contoh temuan yang diperbaiki: `ws` (CVE DoS, lewat `overrides`) dan `zod` < 4.6.6 |
| 2.3 | Secrets management & detection | Pre-commit gitleaks; job `secrets-scan` (gitleaks seluruh riwayat + TruffleHog `--only-verified`); secret dibaca dari file (`*_FILE`) via Docker secrets / K8s Secret volume (mode 0440); `scripts/gen-secrets.mjs` membuat secret acak; tidak ada private key blockchain di repo | Log gitleaks "no leaks found", `docker inspect` backend tidak menampilkan nilai secret, `.gitignore` |

## 3. Keamanan Infrastruktur & Kontainer

| No | Aspek | Implementasi | Bukti |
|---|---|---|---|
| 3.1 | Container image scanning | Job `build-images` (matrix 4 image): Trivy image, gagal bila High/Critical. Base image minimal (alpine, nginx-unprivileged), npm dihapus dari image runtime, `apk upgrade`/`apt-get upgrade`, multi-stage build | Log Trivy per image (0 High/Critical), SBOM `sbom-*.cdx.json`. Contoh: image chain awalnya punya 10 CVE HIGH di paket Ubuntu, diperbaiki dengan `apt-get upgrade` |
| 3.2 | IaC security & hardening | Job `iac`: Checkov (Kubernetes, Terraform, Dockerfile, GitHub Actions), Kubescape (NSA + MITRE, threshold 80%), Hadolint. Terraform: namespace Pod Security `restricted`, ResourceQuota, LimitRange | Output Checkov & Kubescape (skor compliance) |
| 3.3 | Network & cloud security | Docker: jaringan tersegmentasi (`app` dan `chain` internal, tanpa internet), port hanya di 127.0.0.1. K8s: NetworkPolicy default-deny + allow minimum (frontend → backend → chain), dibuktikan `scripts/verify-netpol.sh` di cluster ber-Calico. nginx sebagai reverse proxy + load balancer (`least_conn`), rate limiting, security header; frontend 2 replika di belakang Service | Output `verify-netpol.sh`, `kubectl get netpol`, `security-smoke.sh` |

## 4. Otomatisasi CI/CD & Quality Gates

| No | Aspek | Implementasi | Bukti |
|---|---|---|---|
| 4.1 | Security quality gates & fail-fast | `build-images` butuh **semua** job keamanan lolos (`needs:`); setiap scanner memakai exit code ≠ 0 untuk High/Critical; matrix `fail-fast: true`; deploy butuh DAST + SonarQube lolos; semua GitHub Action di-pin ke SHA commit (mencegah serangan supply chain lewat tag yang digeser) | Tampilan graph workflow di GitHub Actions, contoh run yang gagal karena temuan |
| 4.2 | DAST | Job `dast`: stack staging docker compose dijalankan dari image hasil build → `security-smoke.sh` (19 cek: auth bypass, JWT alg=none, header, rate limit, validasi input) → ZAP baseline (pasif, lewat nginx) → ZAP API scan (aktif + terautentikasi JWT, dari `docs/openapi.yaml`, langsung ke backend dengan rate limit dimatikan agar respon 429 tidak memicu false positive). Rule berisiko tinggi di-set FAIL di `.zap/rules.tsv`. Temuan nyata yang sudah diperbaiki: respon 500 pada multipart rusak, dan payload XSS yang tersimpan di audit log lewat username login | Laporan `zap-baseline.html` & `zap-api.html` (artifact `dast-reports`) |
| 4.3 | Pipeline efficiency & speed | Job tahap 1 paralel (8 job), `concurrency` membatalkan run lama, cache npm (`setup-node`), cache layer Docker (`type=gha`), image di-build sekali lalu dipakai ulang di DAST & deploy, Dependency-Check yang lambat hanya mingguan, `timeout-minutes` per job, ringkasan durasi per job | Job `pipeline-report` (tabel durasi di Summary), GitHub Actions → Insights / tab Actions |

## 5. Observabilitas & Respon Insiden

| No | Aspek | Implementasi | Bukti |
|---|---|---|---|
| 5.1 | Centralized logging & SIEM | Log JSON terstruktur (pino) dengan redaksi field sensitif, event keamanan diberi `security:true`, audit log di DB + endpoint `/api/audit`. Profile `logging`: Filebeat → Elasticsearch → Kibana | Kibana: filter `app.security:true`. Halaman Admin → Jejak audit |
| 5.2 | Real-time monitoring & alerting | Endpoint `/metrics` (prom-client): login gagal, akses ditolak, hasil verifikasi, operasi ijazah, status chain, latency. 9 rule alert (`monitoring/prometheus/alerts.yml`) dengan unit test promtool (`alerts.test.yml`, 13 kasus, jalan di CI), Alertmanager, dashboard Grafana ter-provision | Screenshot dashboard Grafana, alert `BruteForceLogin` firing setelah `security-smoke.sh` |
| 5.3 | Incident response & rollback | [03-sop-respon-insiden.md](03-sop-respon-insiden.md) (5 SOP); Ansible `deploy.yml` (rollback otomatis bila smoke test gagal), `rollback.yml`, `contain-incident.yml` (pause kontrak, rotasi JWT); latihan rollback di pipeline (`rollback_drill`) | Log job deploy saat `rollback_drill=true`, `kubectl rollout history` |

## 6. Dokumentasi

| No | Aspek | Lokasi |
|---|---|---|
| 6.1 | Dokumen perancangan sistem (maks minggu 6) | `docs/01-perancangan-aplikasi.md` + `docs/02-threat-model.md` |
| 6.2 | Demo aplikasi (maks minggu 11) | Skenario demo di [README](../README.md#skenario-demo) |
| 6.3 | Dokumen paper publikasi (maks minggu 14) | Bahan: dokumen 01-05 + laporan pipeline (artifact) |
