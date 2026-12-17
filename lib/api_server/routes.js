/* Tabel rute REST API v1 (/api/v1/...).
   Setiap rute meneruskan permintaan ke handler route aplikasi yang sudah ada (target), sehingga autentikasi, hak akses
   (RBAC/ABAC per menu), validasi, audit, dan idempotensi tetap SATU sumber. API v1 hanya menambah kontrak publik yang stabil:
   jalur berbasis resource, amplop respons seragam, request-id, CORS, dan spesifikasi OpenAPI.

   Bidang:
     method, path       metode & jalur v1 ({param} = segmen dinamis; nama sama dengan [param] pada target)
     target             impor malas modul route tujuan (path di bawah app/api)
     to                 jalur tujuan (untuk URL yang diteruskan; {param} diganti)
     fixed              parameter query tetap yang disisipkan (mis. summary=1)
     auth               'public' | 'token' (bawaan: 'user' — sesi cookie atau Bearer)
     tag, summary, query, body   dokumentasi OpenAPI */

const P = (name, description, extra = {}) => ({ name, description, ...extra });

export const ROUTES = [
  // ---- Autentikasi (token Bearer) ----
  { method: 'POST', path: '/auth/token', to: '/api/auth/token', target: () => import('@/app/api/auth/token/route.js'), auth: 'public', tag: 'Autentikasi',
    summary: 'Login REST: tukar username/NIP + password dengan access token & refresh token', body: '{ username, password }' },
  { method: 'POST', path: '/auth/token/refresh', to: '/api/auth/token/refresh', target: () => import('@/app/api/auth/token/refresh/route.js'), auth: 'public', tag: 'Autentikasi',
    summary: 'Perbarui access token (refresh token dirotasi)', body: '{ refresh_token }' },
  { method: 'POST', path: '/auth/token/revoke', to: '/api/auth/token/revoke', target: () => import('@/app/api/auth/token/revoke/route.js'), auth: 'token', tag: 'Autentikasi',
    summary: 'Cabut sesi token (logout, idempoten)' },
  { method: 'GET', path: '/me', to: '/api/me', target: () => import('@/app/api/me/route.js'), tag: 'Autentikasi', summary: 'Profil akun yang login' },
  { method: 'GET', path: '/notifications', to: '/api/notifications', target: () => import('@/app/api/notifications/route.js'), tag: 'Autentikasi', summary: 'Notifikasi akun' },
  { method: 'GET', path: '/version', to: '/api/version', target: () => import('@/app/api/version/route.js'), auth: 'public', tag: 'Sistem', summary: 'Versi & build aplikasi' },

  // ---- Pasien (MPI) ----
  { method: 'GET', path: '/patients', to: '/api/reg/patients', target: () => import('@/app/api/reg/patients/route.js'), tag: 'Pasien',
    summary: 'Cari pasien (NIK/No. RM/IHS/BPJS/nama)', query: [P('q', 'Kata kunci/identitas', { required: true }), P('birth', 'Tanggal lahir YYYY-MM-DD')] },
  { method: 'POST', path: '/patients', to: '/api/reg/patients', target: () => import('@/app/api/reg/patients/route.js'), tag: 'Pasien',
    summary: 'Tambah pasien (objek tunggal, resource FHIR Patient, atau batch { patients: [...] } maks. 100)', body: 'Data pasien' },
  { method: 'GET', path: '/patients/{id}', to: '/api/reg/patients/{id}', target: () => import('@/app/api/reg/patients/[id]/route.js'), tag: 'Pasien', summary: 'Detail pasien + riwayat & identitas' },
  { method: 'PUT', path: '/patients/{id}', to: '/api/reg/patients/{id}', target: () => import('@/app/api/reg/patients/[id]/route.js'), tag: 'Pasien', summary: 'Perbarui data pasien', body: 'Data pasien' },

  // ---- Pendaftaran & antrean ----
  { method: 'GET', path: '/registrations', to: '/api/reg/registrations', target: () => import('@/app/api/reg/registrations/route.js'), tag: 'Pendaftaran',
    summary: 'Daftar registrasi per tanggal', query: [P('date', 'YYYY-MM-DD (bawaan hari ini)'), P('channel', 'Kanal, pisah koma'), P('visit', 'Jenis kunjungan')] },
  { method: 'POST', path: '/registrations', to: '/api/reg/register', target: () => import('@/app/api/reg/register/route.js'), tag: 'Pendaftaran', summary: 'Daftarkan kunjungan', body: 'Data registrasi' },
  { method: 'GET', path: '/registrations/{id}', to: '/api/reg/registrations/{id}', target: () => import('@/app/api/reg/registrations/[id]/route.js'), tag: 'Pendaftaran', summary: 'Detail registrasi' },
  { method: 'POST', path: '/registrations/{id}/actions', to: '/api/reg/registrations/{id}', target: () => import('@/app/api/reg/registrations/[id]/route.js'), tag: 'Pendaftaran',
    summary: 'Aksi registrasi: cancel | checkin | triage | sep | skdp | switch_igd', body: '{ action, ... }' },
  { method: 'GET', path: '/queue', to: '/api/reg/queue', target: () => import('@/app/api/reg/queue/route.js'), tag: 'Pendaftaran',
    summary: 'Antrean per tanggal & poli', query: [P('date', 'YYYY-MM-DD'), P('clinic', 'Kode poli')] },
  { method: 'POST', path: '/queue/{id}/actions', to: '/api/reg/queue/{id}', target: () => import('@/app/api/reg/queue/[id]/route.js'), tag: 'Pendaftaran', summary: 'Aksi tiket antrean (panggil/selesai/lewati)', body: '{ action }' },

  // ---- Worklist & episode ----
  { method: 'GET', path: '/units', to: '/api/rme/units', target: () => import('@/app/api/rme/units/route.js'), tag: 'Worklist', summary: 'Unit layanan sesuai mapping pengguna' },
  { method: 'GET', path: '/worklist', to: '/api/rme/worklist', target: () => import('@/app/api/rme/worklist/route.js'), tag: 'Worklist',
    summary: 'Worklist pasien per unit', query: [P('unit', 'Kunci unit', { required: true }), P('status', 'Status'), P('q', 'Cari'), P('page', 'Halaman'), P('limit', 'Jumlah per halaman'), P('format', 'csv untuk ekspor')] },
  { method: 'GET', path: '/providers', to: '/api/rme/providers', target: () => import('@/app/api/rme/providers/route.js'), tag: 'Worklist',
    summary: 'Cari tenaga kesehatan (penugasan)', query: [P('q', 'Nama'), P('kind', 'doctor | nurse | ...')] },
  { method: 'GET', path: '/encounters/{id}', to: '/api/rme/encounters/{id}', target: () => import('@/app/api/rme/encounters/[id]/route.js'), tag: 'Worklist', summary: 'Detail episode (diaudit)' },

  // ---- EHR klinis ----
  { method: 'GET', path: '/encounters/{id}/ehr', to: '/api/cws/encounters/{id}', target: () => import('@/app/api/cws/encounters/[id]/route.js'), tag: 'EHR', summary: 'Workspace EHR lengkap satu episode' },
  { method: 'GET', path: '/encounters/{id}/history', to: '/api/cws/encounters/{id}/history', target: () => import('@/app/api/cws/encounters/[id]/history/route.js'), tag: 'EHR', summary: 'Riwayat kunjungan pasien' },
  { method: 'GET', path: '/encounters/{id}/vitals', to: '/api/cws/encounters/{id}/vitals', target: () => import('@/app/api/cws/encounters/[id]/vitals/route.js'), tag: 'EHR', summary: 'Konteks TTV/EWS' },
  { method: 'POST', path: '/encounters/{id}/vitals', to: '/api/cws/encounters/{id}/vitals', target: () => import('@/app/api/cws/encounters/[id]/vitals/route.js'), tag: 'EHR', summary: 'Catat TTV', body: 'Data TTV' },
  { method: 'POST', path: '/encounters/{id}/notes', to: '/api/cws/encounters/{id}/notes', target: () => import('@/app/api/cws/encounters/[id]/notes/route.js'), tag: 'EHR', summary: 'Tambah CPPT/SOAP', body: 'Catatan' },
  { method: 'POST', path: '/encounters/{id}/diagnoses', to: '/api/cws/encounters/{id}/diagnoses', target: () => import('@/app/api/cws/encounters/[id]/diagnoses/route.js'), tag: 'EHR', summary: 'Tambah diagnosis', body: 'Diagnosis' },
  { method: 'POST', path: '/encounters/{id}/allergies', to: '/api/cws/encounters/{id}/allergies', target: () => import('@/app/api/cws/encounters/[id]/allergies/route.js'), tag: 'EHR', summary: 'Catat alergi', body: 'Alergi' },
  { method: 'POST', path: '/encounters/{id}/orders', to: '/api/cws/encounters/{id}/orders', target: () => import('@/app/api/cws/encounters/[id]/orders/route.js'), tag: 'EHR', summary: 'Order penunjang', body: 'Order' },
  { method: 'POST', path: '/encounters/{id}/prescriptions', to: '/api/cws/encounters/{id}/prescriptions', target: () => import('@/app/api/cws/encounters/[id]/prescriptions/route.js'), tag: 'Resep',
    summary: 'Tulis resep', body: '{ items: [{ drug_id, qty, signa }], cito?, note? }' },
  { method: 'POST', path: '/encounters/{id}/prescriptions/check', to: '/api/cws/encounters/{id}/prescriptions/check', target: () => import('@/app/api/cws/encounters/[id]/prescriptions/check/route.js'), tag: 'Resep',
    summary: 'Cek resep (ATC/DDD, interaksi) tanpa menyimpan', body: '{ items }' },
  { method: 'POST', path: '/prescriptions/{id}/cancel', to: '/api/cws/prescriptions/{id}', target: () => import('@/app/api/cws/prescriptions/[id]/route.js'), tag: 'Resep', summary: 'Batalkan resep (sebelum ditelaah farmasi)', body: '{ reason }' },
  { method: 'GET', path: '/drugs', to: '/api/cws/drugs', target: () => import('@/app/api/cws/drugs/route.js'), tag: 'Resep', summary: 'Cari obat formularium', query: [P('q', 'Nama obat'), P('all', '1 = termasuk non-formularium')] },

  // ---- Farmasi (TRES) ----
  { method: 'GET', path: '/pharmacy/prescriptions', to: '/api/cws/farmasi', target: () => import('@/app/api/cws/farmasi/route.js'), tag: 'Farmasi',
    summary: 'Antrean resep per tahap TRES', query: [P('status', 'ordered | racik | etiket | serah | dispensed | cancelled'), P('q', 'Cari'), P('origin', 'farmasi | dokter (khusus cancelled)')] },
  { method: 'GET', path: '/pharmacy/summary', to: '/api/cws/farmasi', fixed: { summary: '1' }, target: () => import('@/app/api/cws/farmasi/route.js'), tag: 'Farmasi', summary: 'Ringkasan jumlah resep per tahap' },
  { method: 'POST', path: '/pharmacy/prescriptions/{id}/actions', to: '/api/cws/farmasi/{id}', target: () => import('@/app/api/cws/farmasi/[id]/route.js'), tag: 'Farmasi',
    summary: 'Aksi TRES: verify | reject | compound | label | dispense', body: '{ action, checks?, changes?, items?, note?, ... }' },
  { method: 'GET', path: '/pharmacy/encounters/{id}', to: '/api/imms/encounters/{id}', target: () => import('@/app/api/imms/encounters/[id]/route.js'), tag: 'Farmasi', summary: 'Profil obat & farmasi klinik episode' },
  { method: 'POST', path: '/pharmacy/encounters/{id}/actions', to: '/api/imms/encounters/{id}', target: () => import('@/app/api/imms/encounters/[id]/route.js'), tag: 'Farmasi', summary: 'Aksi farmasi klinik (mis. intervention.respond)', body: '{ action, ... }' },

  // ---- Terminologi ----
  { method: 'GET', path: '/kfa', to: '/api/cts/kfa', target: () => import('@/app/api/cts/kfa/route.js'), tag: 'Terminologi',
    summary: 'Katalog KFA (lokal / langsung SATUSEHAT)', query: [P('view', 'summary | list | live'), P('q', 'Cari'), P('level', 'Level KFA'), P('page', 'Halaman')] },
  { method: 'POST', path: '/kfa', to: '/api/cts/kfa', target: () => import('@/app/api/cts/kfa/route.js'), tag: 'Terminologi', summary: 'Simpan item / sinkron bertahap KFA', body: "{ action: 'save', item } | { action: 'sync', page }" },
];

/* Kompilasi pola jalur → regex dengan grup bernama */
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const COMPILED = ROUTES.map(r => ({
  ...r,
  keys: [...r.path.matchAll(/\{(\w+)\}/g)].map(m => m[1]),
  re: new RegExp(`^${r.path.split(/(\{\w+\})/).map(part => /^\{\w+\}$/.test(part) ? '([^/]+)' : esc(part)).join('')}/?$`),
}));

/** Cari rute untuk jalur v1. → { route, params } | { allowed: [method…] } (jalur ada, metode salah) | null */
export function matchRoute(method, path) {
  const allowed = [];
  for (const r of COMPILED) {
    const m = r.re.exec(path);
    if (!m) continue;
    if (r.method === method || (method === 'HEAD' && r.method === 'GET')) {
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      return { route: r, params };
    }
    allowed.push(r.method);
  }
  return allowed.length ? { allowed: [...new Set(allowed)] } : null;
}
