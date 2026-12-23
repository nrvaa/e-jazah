# Ijazah dummy untuk demo

Semua dokumen di folder ini **fiktif**: institusi "Universitas Contoh Nusantara" tidak ada, nama mahasiswa karangan, dan setiap halaman bertanda **SPESIMEN** serta "DOKUMEN DEMO - BUKAN IJAZAH SAH". Gunanya hanya untuk mendemokan Vault Ijazah.

| File | Nama | Nomor | Kondisi | Hasil verifikasi |
|---|---|---|---|---|
| `ijazah-valid.pdf` | Rina Ayu Lestari | UCN/2026/TI/000123 | Diterbitkan ke blockchain | ✅ **Ijazah asli** |
| `ijazah-dicabut.pdf` | Dimas Pratama Wijaya | UCN/2026/SI/000077 | Diterbitkan, lalu dicabut | ⛔ **Ijazah dicabut** + alasannya |
| `ijazah-palsu.pdf` | Rina Ayu Lestar**y** | UCN/2026/TI/000123 | Salinan `ijazah-valid.pdf` yang namanya diedit 1 huruf | ❌ **Tidak terdaftar** |
| `ijazah-baru.pdf` | Ahmad Fauzan Hidayat | UCN/2026/TI/000124 | **Belum** diterbitkan, untuk demo penerbitan langsung | ❌ Tidak terdaftar → ✅ Ijazah asli setelah diterbitkan |

## Menyiapkan (sekali, sebelum presentasi)

Aplikasi harus sudah menyala (`docker compose --profile monitoring up -d`), lalu di Git Bash dari folder proyek:

```bash
bash scripts/demo-ijazah.sh
```

Skrip ini membuat ulang keempat PDF, menerbitkan `ijazah-valid.pdf` dan `ijazah-dicabut.pdf`, mencabut yang kedua, lalu memverifikasi semuanya. Aman dijalankan berulang: yang sudah terdaftar atau sudah dicabut akan dilewati, dan PDF yang dibuat ulang selalu identik (hash-nya tetap).

## Demo 1: Proses penambahan (penerbitan) ijazah

1. Buka http://localhost:8080 → **Masuk petugas** → login `admin` (password di `secrets/admin_password.txt`).
2. Buka menu **Penerbitan** dan isi form **Terbitkan ijazah** dengan data `ijazah-baru.pdf`:

   | Field | Isi |
   |---|---|
   | Nomor ijazah | `UCN/2026/TI/000124` |
   | Nama lengkap | `Ahmad Fauzan Hidayat` |
   | NIM | `2201234568` |
   | Program studi | `Teknik Informatika` |
   | Tanggal lulus | `28/08/2026` |
   | File PDF ijazah | `demo/ijazah/ijazah-baru.pdf` |

3. Klik **Terbitkan**. Tombol berubah menjadi "Mencatat ke blockchain..." selama 2–5 detik, karena transaksi menunggu dikonfirmasi di blok.
4. Muncul **tautan verifikasi**. Ijazah juga tampil di tabel daftar ijazah dengan status **Aktif** dan *tx hash*-nya.

**Yang terjadi di balik layar** (jelaskan ke dosen):

1. Backend memvalidasi input dan memastikan file benar-benar PDF.
2. Dihitung **hash SHA-256 file PDF** (sidik jari dokumen) dan **hash metadata** (nomor, nama, NIM, prodi, tanggal).
3. Kedua hash dicatat ke smart contract `IjazahRegistry` lewat fungsi `issue()`. Hanya akun ber-role issuer yang boleh.
4. File PDF disimpan **terenkripsi AES-256-GCM**, dan datanya disimpan di database.
5. Penerbitan tercatat di **Jejak audit** (siapa, kapan, dari IP mana).

> Penerbitan hanya bisa sekali per nomor dan per dokumen. Kalau ingin mengulang demo ini, nomor ijazah yang sama akan ditolak dengan "Nomor ijazah sudah terdaftar" (ini juga bisa ditunjukkan sebagai fitur).

## Demo 2: Verifikasi (tanpa login, seperti HRD perusahaan)

Buka http://localhost:8080/verify → **Pilih file PDF ijazah** → **Cek**:

1. `ijazah-valid.pdf` → **Ijazah asli**, lengkap dengan detail blockchain (hash dokumen, alamat penerbit, waktu dicatat).
2. `ijazah-palsu.pdf` → **Tidak terdaftar**. Tunjukkan kedua PDF berdampingan: tampilannya sama, hanya "Lestari" menjadi "Lestary". Mata manusia sulit membedakannya, tapi hash dokumennya berubah total.
3. `ijazah-dicabut.pdf` → **Ijazah dicabut** + alasan pencabutannya.
4. `ijazah-baru.pdf` → **Tidak terdaftar** sebelum Demo 1, lalu **Ijazah asli** setelah diterbitkan.

## Membuat ulang hanya file PDF-nya

```bash
node scripts/make-dummy-ijazah.mjs
```
