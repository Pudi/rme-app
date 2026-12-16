# lib/api — REST client

Dua client siap pakai. Tidak ada kredensial di kode: semuanya dibaca dari env atau diberikan pemanggil.

| Berkas | Untuk | Lingkungan |
|---|---|---|
| `rme.js` | API aplikasi ini (`/api/...`) | browser & Node |
| `satusehat.js` | SATUSEHAT Kemenkes: OAuth2, FHIR R4, KFA v2, Master Data | **hanya server** (memakai Client Secret) |
| `index.js` | ekspor gabungan keduanya (server) | server |

## RmeClient

```js
import { RmeClient } from '@/lib/api/rme';

// Di browser (sesi cookie login web, origin yang sama)
const rme = new RmeClient();
const ringkas = await rme.pharmacy.summary();

// Dari luar aplikasi (skrip/integrasi) dengan token Bearer
const ext = new RmeClient({ baseUrl: 'https://<domain-rme>' });
await ext.auth.login(process.env.RME_USERNAME, process.env.RME_PASSWORD);
const pasien = await ext.patients.search('budi', { birth: '1980-01-31' });
await ext.auth.logout();
```

- Token akses kedaluwarsa (401) → diperbarui otomatis dengan refresh token, sekali, lalu permintaan diulang.
  Panggilan paralel memakai satu proses refresh.
- `onTokens` dipanggil saat token baru diterima. Simpan di tempat aman bila perlu dipakai ulang.
- Galat → `RmeApiError { message, status, code, field, body }`. `message` adalah pesan server untuk pengguna.
- Namespace:
  - `auth`: login/refresh/logout/me
  - `patients`, `registrations`, `queue`
  - `worklist`, `ehr`, `prescriptions`, `drugs`
  - `pharmacy` (alur TRES: verify, reject, compound, label, dispense), `kfa`, `notifications`
- Untuk endpoint lain: `rme.get(path, query)`, `post`, `put`, `patch`, `del`, atau `request(path, { method, body, idempotencyKey })`.
- Hak akses tetap diperiksa server sesuai akun yang login.

## SatusehatClient

```js
import { satusehat, SatusehatClient } from '@/lib/api/satusehat';

const ss = satusehat();   // env: SATUSEHAT_ENV, SATUSEHAT_CLIENT_ID, SATUSEHAT_CLIENT_SECRET, SATUSEHAT_ORG_ID
const bundle = await ss.fhir.search('Patient', { identifier: 'https://fhir.kemkes.go.id/id/nik|<NIK>' });
const obat = await ss.kfa.search({ keyword: 'parasetamol' });
const prov = await ss.masterdata.get('/provinces');
const { status, body } = await ss.raw('fhir', '/Encounter', { method: 'POST', body: encounter }); // tanpa melempar untuk HTTP galat
```

- Token OAuth2 di-cache sampai 60 detik sebelum kedaluwarsa. Permintaan paralel digabung, dan 401 memicu ambil token baru sekali.
- Kode galat `SatusehatError.code`:
  - `NOT_CONFIGURED`
  - `AUTH_UNREACHABLE`
  - `AUTH_FAILED`
  - `NETWORK`
  - `HTTP_<status>` (alasan diambil dari OperationOutcome)
- Pesan galat tidak pernah memuat Client ID, Client Secret, maupun token.
- Worker outbox (`lib/satusehat.js`) memakai client bersama yang sama untuk token.
