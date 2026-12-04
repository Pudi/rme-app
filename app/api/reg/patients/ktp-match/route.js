import { regRoute, json, STAFF_MENUS } from '@/lib/reg-http';
import { ktpMatch, audit } from '@/lib/registration';

/* Pencocokan hasil scan KTP ke MPI (khusus petugas — tidak dipakai di anjungan mandiri). Nilai NIK tidak dicatat di log audit. */
export const POST = regRoute(async (req, { user }) => {
  let b = {}; try { b = await req.json(); } catch { /* kosong */ }
  const r = await ktpMatch({ nik: b.nik, full_name: b.full_name, birth_date: b.birth_date });
  await audit(user.id, 'PATIENT_SEARCH', { resourceType: 'patient', outcome: r.candidates.length ? 'success' : 'not_found', detail: { type: 'KTP_MATCH', match: r.match, results: r.candidates.length } });
  return json(r);
}, STAFF_MENUS, 'read');
