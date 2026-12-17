# 5. Panduan Pipeline CI/CD (GitHub Actions)

File: `.github/workflows/devsecops.yml`

## 5.1 Alur

```mermaid
flowchart LR
  subgraph S1[Tahap 1 - paralel]
    A[secrets-scan]
    B[contracts]
    C[slither]
    D[backend]
    E[frontend]
    F[semgrep]
    G[sca]
    H[iac]
  end
  D --> SQ[sonarqube]
  S1 --> BI[build-images x4<br/>Trivy + SBOM]
  BI --> DAST[dast<br/>smoke + ZAP]
  DAST --> DEP[deploy-staging<br/>kind + Terraform + Ansible]
  SQ --> DEP
  DEP --> R[pipeline-report]
```

Kalau ada satu job tahap 1 yang gagal, image tidak di-build, DAST tidak jalan, dan tidak ada deploy.

## 5.2 Setup sekali di GitHub

1. Push repo ke GitHub. Repo **public** disarankan supaya tab *Security → Code scanning* (SARIF) aktif gratis.
2. **Settings → Environments → New environment** `staging`. Opsional: aktifkan *Required reviewers* untuk persetujuan manual sebelum deploy.
3. **Settings → Secrets and variables → Actions**:

   | Nama | Jenis | Wajib? | Cara dapat |
   |---|---|---|---|
   | `SONAR_TOKEN` | Secret | Opsional (job dilewati bila kosong) | sonarcloud.io → login GitHub → import repo → *My Account → Security → Generate token* |
   | `SONAR_HOST_URL` | Variable | Opsional | Default `https://sonarcloud.io`; isi URL server bila pakai SonarQube sendiri |
   | `NVD_API_KEY` | Secret | Opsional (mempercepat Dependency-Check) | https://nvd.nist.gov/developers/request-an-api-key |

4. Untuk SonarCloud, tambahkan `sonar.organization=<org-kamu>` di `sonar-project.properties`, lalu matikan *Automatic Analysis* di SonarCloud (karena analisis dilakukan dari CI).

## 5.3 Menjalankan

- Otomatis setiap push ke `main`/`develop` dan setiap PR ke `main`.
- Manual: tab **Actions → DevSecOps Pipeline → Run workflow**. Centang `rollback_drill` untuk latihan rollback otomatis.
- Terjadwal: Senin 02:00 WIB (scan penuh termasuk Dependency-Check).

## 5.4 Membuktikan quality gate bekerja (untuk laporan)

Buat branch percobaan, masukkan salah satu kesalahan di bawah, push, lalu screenshot job yang gagal:

| Uji | Perubahan sementara | Job yang harus gagal |
|---|---|---|
| Secret bocor | Tambah file berisi `SIGNER_PRIVATE_KEY=0x` + 64 karakter hex | `secrets-scan` |
| SAST | Di `backend/src/routes/verify.ts` ganti query jadi `db.db.exec("SELECT * FROM ijazah WHERE doc_hash='" + hash + "'")` | `semgrep` |
| SCA | `cd backend && npm i lodash@4.17.15` | `sca`, `backend` (npm audit) |
| IaC | Hapus `runAsNonRoot: true` di `deploy/k8s/backend.yaml` | `iac` (Checkov) |
| DAST | Hapus baris `add_header Content-Security-Policy` di `frontend/nginx.conf` | `dast` |

## 5.5 Menjalankan scanner di laptop (tanpa CI)

```bash
# Secret scanning
docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:v8.24.2 dir /repo --config /repo/.gitleaks.toml
# SAST
docker run --rm -v "$PWD:/src" -w /src semgrep/semgrep semgrep scan --config p/owasp-top-ten --config p/nodejs --error
# Image scanning
docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy:0.77.0 image vault-ijazah/backend:local --severity HIGH,CRITICAL
# IaC
docker run --rm -v "$PWD:/tf" -w /tf bridgecrew/checkov --config-file .checkov.yaml -d .
# Security smoke test (stack harus jalan)
bash scripts/security-smoke.sh http://localhost:8080
```

Di Git Bash (Windows), awali perintah docker dengan `MSYS_NO_PATHCONV=1` dan ganti `$PWD` dengan `$(pwd -W)`.
