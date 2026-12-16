# Kebijakan Keamanan

## Melaporkan kerentanan

Jangan membuka issue publik untuk kerentanan. Gunakan **GitHub → Security → Report a vulnerability** (private vulnerability reporting). Kami merespon dalam 3 hari kerja.

## Praktik keamanan proyek

- Secret tidak pernah di-commit. Buat dengan `node scripts/gen-secrets.mjs`, simpan di `./secrets` (di-ignore), dan baca lewat `*_FILE`.
- Setiap perubahan melewati secret scanning, SAST, SCA, IaC scan, image scan, dan DAST (lihat `docs/05-panduan-pipeline.md`).
- Temuan High/Critical menghentikan pipeline. Pengecualian dicatat di `.trivyignore` / `.checkov.yaml` beserta alasannya.
- Respon insiden mengikuti `docs/03-sop-respon-insiden.md`.
