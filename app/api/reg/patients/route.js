import { regRoute, json, STAFF_MENUS } from '@/lib/reg-http';
import { searchPatients, patientSummaries, audit } from '@/lib/registration';
import { q } from '@/lib/db';

/* Pencarian pasien untuk petugas: ?q=NIK|No.RM|IHS|BPJS|TMP-..|nama [&birth=YYYY-MM-DD]
   Exact identifier → pasien pasti; nama → kandidat (perlu konfirmasi, tanpa auto-merge). */
export const GET = regRoute(async (req, { user }) => {
  const sp = req.nextUrl.searchParams;
  if (sp.get('status') === 'temporary') {
    const ids = (await q(`SELECT patient_id FROM reg.patient WHERE patient_status = 'temporary' ORDER BY created_at DESC LIMIT 200`)).map(r => r.patient_id);
    return json({ mode: 'temporary', candidates: await patientSummaries(ids) });
  }
  const r = await searchPatients(sp.get('q') || '', { birthDate: sp.get('birth') || '' });
  if (r.mode !== 'empty') await audit(user.id, 'PATIENT_SEARCH', { resourceType: 'patient', outcome: r.candidates.length ? 'success' : 'not_found', detail: { type: r.type, results: r.candidates.length } });
  return json(r);
}, STAFF_MENUS);
