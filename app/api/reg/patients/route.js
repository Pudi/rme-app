import { regRoute, json, err, STAFF_MENUS } from '@/lib/reg-http';
import { searchPatients, patientSummaries, audit, createPatient, RegError } from '@/lib/registration';
import { normalizeMpi } from '@/lib/mpi-input';
import { body } from '@/lib/http';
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

/* Tambah pasien ke MPI (tanpa registrasi kunjungan). Body JSON:
   - satu pasien: { full_name, birth_date, gender_code, nik?, bpjs?, phone?, address?, city?, birth_place?, mother_name?, confirm_new?, confirm_mismatch? }
     atau resource FHIR { "resourceType": "Patient", ... } → 201 { patient_id, mrn, patient } / 4xx { error, code, ... }
   - batch: { "patients": [ ... ] } (maks. 100) → 207 { created, failed, results: [{ index, external_id, ok, status, ... }] }
   Duplikat (NIK/BPJS/nama + tgl lahir) tidak pernah digabung otomatis: dikembalikan sebagai kandidat. */
const MAX_BATCH = 100;
const MPI_WRITE = ['master.mdi.mpi', 'svc.pendaftaran.loket', 'svc.pendaftaran.igd'];

export const POST = regRoute(async (req, { user }) => {
  const raw = await body(req);
  const batch = Array.isArray(raw?.patients) ? raw.patients : Array.isArray(raw) ? raw : null;
  if (!batch) {
    const input = normalizeMpi(raw);
    if (!input) return err('Body harus objek JSON data pasien.', 400, { code: 'BAD_JSON' });
    const r = await createPatient(input, user, { source: 'api' });
    return json(r, 201);
  }
  if (!batch.length) return err('Daftar "patients" kosong.', 400, { code: 'EMPTY_BATCH' });
  if (batch.length > MAX_BATCH) return err(`Maksimal ${MAX_BATCH} pasien per permintaan.`, 413, { code: 'BATCH_TOO_LARGE' });
  const results = [];
  for (let i = 0; i < batch.length; i++) {
    const input = normalizeMpi(batch[i]);
    const ext = input?.external_id ?? null;
    if (!input) { results.push({ index: i, external_id: ext, ok: false, status: 400, code: 'BAD_JSON', error: 'Item bukan objek JSON.' }); continue; }
    try { results.push({ index: i, external_id: ext, ok: true, status: 201, ...(await createPatient(input, user, { source: 'api-batch' })) }); }
    catch (e) {
      if (!(e instanceof RegError)) throw e;
      results.push({ index: i, external_id: ext, ok: false, status: e.status, error: e.message, ...e.extra });
    }
  }
  const created = results.filter(r => r.ok).length;
  return json({ created, failed: results.length - created, results }, 207);
}, MPI_WRITE, 'write');
