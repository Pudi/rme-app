# RME NOTOPURO – Rekam Medis Elektronik

Modul autentikasi RSUD R.T. Notopuro Sidoarjo. Mengikuti dokumen:
- *Blueprint Teknis Modul Login Biometrik RME*
- *Blueprint Fungsional Lupa Password*
- *Kajian Teknis Tata Kelola Akses RME bagi Dokter PPDS*

**Stack:** Next.js (App Router) · Neon Postgres · WebAuthn/Passkey · Lucide · Vercel

## Login (FR-001 s.d. FR-010)
- Login dengan **username atau NIP** dan password.
- Dua tombol biometrik **berupa ikon saja**, dengan tooltip dan aria-label: Fingerprint dan ScanFace. Keduanya memakai **passkey (WebAuthn)**. Metode yang dipakai (sidik jari, wajah, atau Windows Hello) ditentukan oleh perangkat.
- **Data biometrik tidak pernah disimpan.** Server hanya menyimpan public key dan metadata perangkat.
- **Notifikasi bercode:**

  | Kode | Arti |
  |---|---|
  | `AUTH-000` | Berhasil |
  | `AUTH-001` | Kredensial tidak sesuai |
  | `AUTH-002` | Login dibatasi sementara |
  | `AUTH-003` | Akun nonaktif |
  | `AUTH-004` | Penugasan PPDS tidak aktif |
  | `AUTH-005` | Sesi berakhir |
  | `AUTH-010`–`012` | Masalah biometrik |

  Pesan untuk "akun tidak ada" sama persis dengan "password salah".
- **Jeda progresif** setelah 5 kali gagal: 5, 15, 30, lalu 60 menit. Pembatasan dihitung per identitas yang dicoba, sehingga tidak membocorkan apakah akun ada. Ada juga batas 20 percobaan per IP per menit.
- **Sesi:** cookie HttpOnly, Secure, dan SameSite. IP dan user agent dicatat. Sesi berakhir setelah 30 menit tidak aktif, dan logout mencabut sesi.
- **Perangkat:** satu user bisa mendaftarkan beberapa perangkat. Waktu terakhir dipakai ikut dicatat, dan pencabutan perangkat wajib autentikasi ulang.
- **Audit trail:** peristiwa, metode, status (SUCCESS/FAILED/BLOCKED), kode kegagalan, IP, dan user agent. Password, OTP, dan data biometrik tidak pernah dicatat.

## Lupa password & pemulihan akun (FR-REC-001 s.d. FR-REC-013)
- **Mandiri:** username/NIP → pilih kanal (disamarkan) → OTP 6 digit → password baru.
  - OTP berlaku 5 menit, sekali pakai, maksimal 5 percobaan, dan disimpan sebagai hash.
  - OTP hanya dikirim ke email atau HP yang sudah terverifikasi. Respons untuk akun yang tidak ada tetap identik.
- **Setelah reset:** kebijakan password (min. 10 karakter, huruf besar dan kecil, angka, simbol), tidak boleh sama dengan 5 password terakhir, semua sesi dicabut, dan notifikasi dikirim.
- **Helpdesk:** petugas mencatat verifikasi identitas, lalu sistem mengirim tautan ke kanal terverifikasi atau menerbitkan kode serah langsung. **Petugas tidak pernah menentukan atau mengetahui password.** Untuk akun dengan hak admin, kasus wajib disetujui petugas kedua.
- **Akun baru** dibuat tanpa password, lalu diaktivasi lewat alur Helpdesk yang sama.

## Akses PPDS
- **Akun individual** untuk setiap peserta, terhubung ke institusi (default UWK Surabaya), program, tingkat, status (Pending/Active/Suspended/Expired/Revoked), dan rotasi (unit, supervisor dokter, periode).
- **Login dan setiap request** ditolak (`AUTH-004`) bila status tidak Aktif atau tidak ada rotasi yang berlaku hari ini. Akses langsung tertutup saat rotasi diakhiri.
- **Banner konteks** penugasan, supervisor, dan masa berlaku tampil di aplikasi.
- **Halaman *Akses PPDS*** untuk registrasi, rotasi, supervisor, dan status. Hak aksesnya `akses_ppds`, sehingga bisa diberikan ke golongan koordinator.

## Deploy ke Vercel + Neon
1. Hubungkan repo ke Vercel dan tambahkan Neon (Storage). `DATABASE_URL` terisi otomatis.
2. Isi `ADMIN_PASSWORD`. Untuk OTP, isi `RESEND_API_KEY` + `MAIL_FROM` dan/atau `FONNTE_TOKEN`, serta `DECOY_SECRET`.
3. Deploy. `npm run build` menjalankan migrasi aditif yang aman untuk data lama.
4. Opsional, sekali saja: `npm run db:purge-face` menghapus vektor wajah sisa versi kamera lama.

Tanpa penyedia OTP, pemulihan mandiri menampilkan arahan ke Helpdesk, sedangkan Helpdesk tetap bisa memakai **kode serah langsung**.

## Pengembangan lokal
```bash
cp .env.example .env.local     # isi DATABASE_URL & ADMIN_PASSWORD; OTP_DEV_ECHO=1 untuk uji OTP
npm install
npm run db:migrate
npm run seed:demo              # opsional: akun dummy *.demo
npm run dev
```
Passkey hanya berjalan di **HTTPS atau localhost**.

## Belum dikerjakan (di luar lingkup login)
- Alur dokumentasi klinis PPDS: draft, review, dan pengesahan.
- TTE.
- SBAR.
- *Break-glass*.
- *Step-up authentication* untuk tindakan klinis berisiko tinggi.
