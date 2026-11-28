# RME – Rekam Medis Elektronik

Fase 1: login biometrik (sidik jari / wajah) dengan notifikasi login gagal, serta master manajemen user per golongan.

**Stack:** Next.js (App Router) · Neon Postgres · Vercel

## Fitur

- **Login** dengan password, sidik jari / Face ID / Windows Hello (WebAuthn), atau wajah lewat kamera (face-api).
- **Notifikasi login gagal:** toast, getaran, bunyi, dan notifikasi browser di layar login. Pemilik akun dan admin juga menerima notifikasi di ikon lonceng.
- **Kunci otomatis:** akun dikunci 15 menit setelah 5 kali gagal berturut-turut, dan percobaan login dibatasi per IP.
- **Master User:** tambah, ubah, nonaktifkan, dan hapus user, reset password, buka kunci, reset biometrik.
- **Golongan User:** Dokter, Perawat, Bidan, Apoteker, dan lainnya, dengan hak akses per modul.
- **Log Login:** riwayat semua percobaan login, berhasil maupun gagal.

## Deploy ke Vercel + Neon

1. Di Vercel, pilih **Add New → Project**, lalu import repository GitHub ini.
2. Di project tersebut, buka **Storage → Create Database → Neon (Postgres)** dan hubungkan ke project. Vercel otomatis mengisi `DATABASE_URL`.
3. Di **Settings → Environment Variables**, tambahkan `ADMIN_PASSWORD` dengan password admin awal (min. 8 karakter).
4. Deploy. Perintah `npm run build` otomatis membuat tabel, golongan bawaan, dan akun `admin`.
5. Login sebagai `admin`, lalu langsung ganti password-nya.

Untuk domain kustom, isi `ORIGIN` dan `RP_ID` agar sidik jari (WebAuthn) bekerja. Kredensial sidik jari terikat ke domain, jadi yang didaftarkan di domain preview tidak berlaku di domain produksi.

## Pengembangan lokal

```bash
cp .env.example .env.local     # isi DATABASE_URL (Postgres lokal / Neon) & ADMIN_PASSWORD
npm install
npm run db:migrate             # buat tabel & akun admin
npm run seed:demo              # opsional: akun dummy *.demo (password dari DEMO_PASSWORD)
npm run dev                    # http://localhost:3000
```

Kamera dan sidik jari hanya berjalan di **HTTPS atau localhost**.

## Keamanan repository (publik)

- Jangan commit kredensial. Semua konfigurasi disimpan di `.env.local` (lokal) atau Environment Variables Vercel. Kedua tempat itu tidak masuk git.
- Data uji coba memakai akun dummy `*.demo` yang dibuat dengan `npm run seed:demo`.
- Server hanya menyimpan kunci publik WebAuthn dan vektor wajah. Foto wajah tidak pernah dikirim ke server.

## Catatan keamanan biometrik

Login wajah belum memiliki deteksi *liveness*, sehingga foto atau video wajah pengguna dapat lolos. Untuk lingkungan klinis, gunakan sidik jari (WebAuthn) sebagai metode utama.
