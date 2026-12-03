# AGENTS.md — Panduan untuk agen AI (dan pengembang) di repo RME NOTOPURO

Rekam Medis Elektronik (RME) RSUD R.T. Notopuro Sidoarjo. Aplikasi web berbahasa **Indonesia**
untuk login & IAM, pendaftaran pasien (admisi, IGD, kiosk, antrean), worklist & EHR klinis,
asuhan keperawatan, bed management, Clinical Terminology Service (CTS), master data, dan bantuan.

## Aturan keamanan (WAJIB — repo ini PUBLIK)
- **Jangan pernah commit kredensial**: `.env*`, token, password, kunci API, connection string, kunci V-Claim/SATUSEHAT.
  Kunci hanya diisi di Vercel → Environment Variables. Untuk uji coba pakai placeholder/dummy.
- **Jangan commit data pribadi**: nama pegawai/pasien asli, NIK, NIP, No. HP, email. Data pegawai/askep hanya
  boleh masuk dalam bentuk paket terenkripsi `data/*.enc` (dibuka saat build dengan `DATA_SEED_KEY`).
- Jangan mencari, membaca, atau menebak `DATA_SEED_KEY`, dan jangan mengubah env var Vercel tanpa izin eksplisit pemilik.
- **Data produksi (Neon) tidak boleh hilang**: migrasi harus *additive* & idempoten
  (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `INSERT … ON CONFLICT DO NOTHING`). Tidak ada `DROP`/`TRUNCATE`
  pada data pengguna, dan seed tidak boleh menimpa perubahan admin (label, urutan, hak akses).
- Log audit tidak boleh berisi password, OTP, atau data biometrik. Pesan login gagal "akun tidak ada" harus identik
  dengan "password salah".
- Jangan menambah dependensi npm tanpa persetujuan pemilik. Pustaka browser yang opsional dimuat saat runtime dari CDN
  (contoh: QZ Tray di `lib/print-router.js`).

## Stack
- **Next.js 16 (App Router)**, React 19, JavaScript murni (tanpa TypeScript), alias impor `@/` → root (`jsconfig.json`).
- **Postgres**: Neon di produksi (driver HTTP `@neondatabase/serverless`), Postgres lokal via `pg` (otomatis, lihat `lib/db.js`).
- Deploy di **Vercel** (region `sin1`), push ke `main` = deploy produksi.
- Ikon: `lucide-react`. Tanpa framework CSS — semua gaya di `app/globals.css`.
- Lainnya: WebAuthn (`@simplewebauthn`), `qrcode`, `tesseract.js` (OCR KTP), `nodemailer`, `@anthropic-ai/sdk` (fitur AI CWS).

## Perintah
```bash
npm run dev          # pengembangan (menyalin aset OCR lalu next dev)
npm run build        # copy OCR → migrate → seed CTS/askep/pegawai → next build  (migrasi jalan saat build!)
npm start            # jalankan hasil build
npm run db:migrate   # migrasi saja
npm run seed:demo    # akun dummy uji coba (bukan untuk produksi)
```
Tidak ada test runner/linter terpasang. Verifikasi = `npx next build` harus sukses + uji manual/Playwright.

### Uji lokal
1. `service postgresql start`; buat `.env.local` dari `.env.example` (DATABASE_URL ke Postgres lokal, `ADMIN_PASSWORD` dummy).
2. Muat env: `set -a && . ./.env.local && set +a`, lalu `npm run build && npx next start -p 3111`.
3. Login sebagai `admin` dengan password lokal Anda. Bila kena pembatasan login saat uji berulang, kosongkan
   tabel `login_log` di DB **lokal** saja.
4. Uji UI dengan Playwright (Chromium sudah terpasang): cek desktop **dan** ponsel (`devices['Pixel 7']`),
   pastikan tidak ada scroll horizontal dan tidak ada error konsol. Tutup dialog catatan rilis ("Mengerti") bila muncul.

## Struktur
```
app/
  (app)/…            halaman ber-shell (sidebar). Setiap page.js server: `await requirePage('<kode.menu>')`
  api/…/route.js     API JSON. Bungkus dengan authed(handler, '<kode.menu>') atau regRoute(...)
  cetak/[kind]/[id]  halaman cetak (bukti, gelang, SEP, SKDP) — di luar shell
  login, forgot-password, reset-password, offline, fhir, sw.js, manifest.js
components/          komponen klien per domain (reg/, rme/, nursing/, bed/, cts/, cws/, mdi/, help/, pwa/)
  ui.js              Modal, Badge, ToastProvider/useToast, InfoTip
  Shell.js           layout aplikasi, useCan(code), useMe(), ReadOnlyBadge
lib/                 logika server (import 'server-only') + helper klien (client.js, print-router.js, pwa-client.js)
  db.js              q(sql, params) → rows, one(...) → row|null, tx([[sql, params], …])
  http.js            authed, json, err, body, clientIp
  access.js/abac.js  hybrid RBAC + ABAC (can, getAccess, loadMenus)
  guard.js           requirePage(menu) untuk halaman server
  reg-http.js        regRoute + REG_MENUS untuk API pendaftaran
scripts/             migrate.mjs (skema+seed), *-schema.mjs per modul, catalog.mjs (menu & role bawaan),
                     help-content.mjs (artikel bantuan + CATATAN RILIS), seed paket terenkripsi
data/*.enc           paket seed terenkripsi (aman di-commit; isinya tidak bisa dibaca tanpa kunci)
public/              ikon, brand, aset statis
```

## Konvensi kode
- **Bahasa**: semua teks UI, pesan error, komentar, dan catatan rilis dalam Bahasa Indonesia. Kode/identifier boleh Inggris.
- **API**: `export const GET = authed(async (req, { user, params }) => json(...), 'kode.menu')`.
  Aksi otomatis dari method (GET/HEAD = read, lainnya = write) atau eksplisit `{ menu, action }`.
  Hanya ekspor handler HTTP dari file route (konstanta lain jangan di-export).
  Error: `return err('Pesan untuk user.', 400, { code: 'KODE', field: 'nama_field' })`.
- **Query**: selalu parameter `$1, $2…` — jangan interpolasi input user ke SQL. `params` di Next 16 adalah Promise
  (`authed` sudah meng-await-nya untuk Anda; di page server gunakan `await params` / `await searchParams`).
- **Hak akses**: setiap fitur punya kode menu hierarkis (mis. `master.iam.users`, `svc.pendaftaran.loket`).
  Menu baru → tambah di `scripts/catalog.mjs` (atau lewat UI Manajemen Menu). Klien memeriksa dengan `useCan(code)`;
  server tetap wajib memeriksa lewat `authed`/`requirePage`.
- **Klien**: `api(url, method, body, { background })` dari `lib/client.js` (melempar Error dengan pesan server).
  Notifikasi lewat `useToast()(title, message, 'ok'|'warn'|'danger')`. Jangan akses `localStorage` saat render
  (pakai `useEffect`) dan bungkus dengan try/catch.
- **Modal**: `<Modal title onClose footer>`. Tanpa `footer` → otomatis ada tombol "Tutup"; jangan tambahkan tombol Tutup
  sendiri di body. `footer={false}` untuk menonaktifkan.
- **CSS**: tambahkan di akhir `app/globals.css` dengan **prefix per fitur** (mis. `um-` Master User, `mm-` Manajemen Menu,
  `ax-` Hak Akses, `gr-` Golongan, `al-` Audit Login, `ag-` admisi) dan komentar blok berisi nama fitur + versi.
  Pakai token warna yang ada (`--brand`, `--ok`, `--warn`, `--danger`, `--line`, `--muted`, `--card`, `--bg`…) agar mode gelap
  ikut benar. Grid wajib `minmax(0, 1fr)` / `min-width: 0` agar tidak meluber di ponsel.
  Aturan `@media print` harus **di-scope** ke halamannya (contoh `body:has(.wl-print) *`), jangan global.
- **Mobile-first**: setiap tampilan harus nyaman di ponsel (target sentuh ≥ 34 px, tanpa scroll horizontal).
- Pola UI yang sudah ada (pakai ulang): kartu KPI `um-kpi/um-k`, pencarian `field kp-search`, filter `seg`,
  daftar baris `um-row`, pager `kp-pager`, bar simpan melayang `ax-save`.

## Alur rilis (setiap perubahan yang dikirim ke pengguna)
1. Tambah entri di `RELEASES` pada `scripts/help-content.mjs` **setelah** entri versi sebelumnya (urutan naik):
   `['0.x.y', 'YYYY-MM-DD', 'Judul singkat', '- poin 1\n- poin 2']` — ditulis untuk pengguna awam, Bahasa Indonesia.
2. Naikkan `version` di `package.json` (patch untuk perbaikan, minor untuk fitur/redesain).
3. `npx next build` harus sukses.
4. Commit ke `main` dengan pesan Bahasa Indonesia yang menyebut versi, mis. `Redesain Golongan / Role (v0.42.1)`, lalu push.
5. Pantau status deploy Vercel: `gh api repos/<owner>/<repo>/commits/<sha>/statuses --jq '.[0].state'` hingga `success`.

## Domain penting
- **Login/IAM**: passkey WebAuthn (biometrik tidak disimpan), kode notifikasi `AUTH-xxx`, 1 akun 1 perangkat,
  pembatasan progresif, PPDS hanya aktif bila status & rotasi berlaku. Lihat `README.md`.
- **Pendaftaran** (`lib/registration.js`, `lib/admission.js`, `lib/jkn-guard.js`): proteksi klaim JKN
  (1 episode BPJS rawat jalan per pasien per hari, unique index `uq_reg_jkn_rj_day`), IGD tidak pernah diblokir,
  SEP via bridging V-Claim (`lib/vclaim.js`, kredensial dari env `VCLAIM_*`) atau dicatat manual, SKDP/surat kontrol,
  alih poli → IGD, gelang otomatis ke printer biru/pink sesuai jenis kelamin (`lib/print-router.js`, QZ Tray).
- **Hak akses**: hybrid RBAC (golongan) + override per user + kebijakan ABAC; golongan sistem (Administrator) selalu akses penuh.
- **Bantuan**: artikel & catatan rilis tersimpan di DB lewat migrasi dari `scripts/help-content.mjs`; dialog
  "Yang baru" muncul setelah versi naik.
