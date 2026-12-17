# lib/api_server — REST API server v1

REST API berversi di **`/api/v1`**. Pintu masuknya `app/api/v1/[[...path]]/route.js`; Next.js mewajibkan
route berada di `app/`. Seluruh logika server ada di folder ini.

| Berkas | Isi |
|---|---|
| `server.js` | gateway: CORS & preflight, pencocokan rute, batas body, penerusan ke handler asli, amplop respons, request-id |
| `routes.js` | tabel rute v1 → handler route aplikasi yang sudah ada |
| `openapi.js` | spesifikasi OpenAPI 3.1, dibangun otomatis dari tabel rute |
| `index.js` | ekspor `createApiServer`, `handle`, `ROUTES`, `openApiSpec` |

## Prinsip
- **Satu sumber logika.** Setiap endpoint v1 diteruskan ke handler yang sama dengan yang dipakai UI. Karena itu login,
  hak akses (RBAC golongan + override + ABAC), validasi, audit, dan idempotensi tetap identik.
- **Kontrak stabil.** Jalurnya berbasis resource (`/patients/{id}`, `/pharmacy/prescriptions/{id}/actions`, …) dan amplop responsnya seragam:
  - sukses → `{ "data": …, "meta": { "api_version": "v1", "request_id": "…" } }`
  - galat → `{ "error": { "code", "message", "field?", "details?" }, "meta": { … } }`. Status HTTP mengikuti handler asli.
  - non-JSON (mis. `GET /worklist?format=csv`) diteruskan apa adanya.
- **Header.** `X-Request-Id` dikirim balik (dibuat otomatis bila tidak ada). `X-Api-Version: v1`, `Cache-Control: no-store`.
  `X-Idempotency-Key` membuat aksi tulis klinis/farmasi aman dikirim ulang.

## Endpoint
- `GET /api/v1` → indeks endpoint (publik).
- `GET /api/v1/openapi.json` → spesifikasi OpenAPI (publik). Bisa dibuka di Swagger UI, Postman, atau dipakai generator client.
- Daftar lengkap ada di `routes.js`:
  - autentikasi token
  - pasien
  - pendaftaran & antrean
  - worklist & episode
  - EHR
  - resep & obat
  - farmasi TRES & farmasi klinik
  - KFA

## Autentikasi
```bash
# 1) login → access_token + refresh_token
curl -X POST https://<domain-rme>/api/v1/auth/token -H 'content-type: application/json' \
     -d '{"username":"<username>","password":"<password>"}'
# 2) panggil API
curl https://<domain-rme>/api/v1/pharmacy/summary -H 'authorization: Bearer <access_token>'
# 3) perbarui / akhiri
curl -X POST https://<domain-rme>/api/v1/auth/token/refresh -d '{"refresh_token":"<refresh_token>"}' -H 'content-type: application/json'
curl -X POST https://<domain-rme>/api/v1/auth/token/revoke -H 'authorization: Bearer <access_token>'
```
Pada origin yang sama, sesi cookie web juga diterima. Client siap pakai: `lib/api/rme.js` (`RmeClient`).

## Keamanan & konfigurasi (env, opsional)
- `API_CORS_ORIGINS`: daftar origin mitra yang boleh memanggil dari browser lain, dipisah koma.
  - Bawaan kosong, artinya hanya origin sendiri.
  - Permintaan tulis lintas origin **wajib** memakai token Bearer. Cookie tidak pernah berlaku lintas origin (anti-CSRF).
- `API_MAX_BODY_KB`: batas ukuran body, bawaan 2048 KB. Melebihi batas → 413.
- Rute bertanda `auth: 'token'` mewajibkan Bearer.

## Menambah endpoint
1. Pastikan handler aplikasinya sudah ada di `app/api/...` beserta pemeriksaan hak aksesnya (`authed` / `regRoute` / `wlRoute`).
2. Tambahkan satu baris di `ROUTES` (`method`, `path`, `to`, `target`, `tag`, `summary`, `query`/`body`).
   Nama `{param}` harus sama dengan `[param]` di folder target.
3. Spesifikasi OpenAPI dan indeks ikut terbarui otomatis.
