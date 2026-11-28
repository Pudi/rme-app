# RME – Fase 1: Login Biometrik & Master User

Jalankan: `npm install && npm start` → http://localhost:3000
Password admin awal dicetak di konsol saat pertama jalan (atau set `ADMIN_PASSWORD`).
Butuh Node >= 22.13. Kamera & sidik jari (WebAuthn) hanya jalan di **HTTPS atau localhost**.

Env: `PORT`, `ORIGIN` & `RP_ID` (wajib diset bila di belakang proxy/domain), `COOKIE_SECURE=1` (produksi/HTTPS), `DB_FILE`.

## Keamanan repository (publik)
- Jangan commit kredensial. Konfigurasi lewat `.env` (lihat `.env.example`), yang diabaikan git.
- Data uji coba: `npm run seed:demo` membuat akun dummy `*.demo` dengan password dari `DEMO_PASSWORD`.
- Database `rme.db` dan data biometrik tidak pernah masuk repository.
