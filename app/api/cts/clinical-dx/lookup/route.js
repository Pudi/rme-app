import { authed, json, err } from '@/lib/http';
import { one } from '@/lib/db';
import { canAny } from '@/lib/cts';
import { clinicalForCode, effectiveFlags } from '@/lib/clinical';

/* Untuk modul RME: kode ICD-10 → diagnosa klinis & kategori (kronis/khusus).
   GET /api/cts/clinical-dx/lookup?icd=E11.9 */
export const GET = authed(async (req, { user }) => {
  if (!(await canAny(req, user, ['master.cts.icd10.clinical_dx', 'master.cts.icd10', 'master.cts.search', 'svc.rekam_medis']))) return err('Tidak memiliki hak akses.', 403);
  const code = req.nextUrl.searchParams.get('icd') || '';
  const c = await one(`SELECT code, display FROM cts_concepts WHERE system_code = 'ICD10' AND code = $1`, [code]);
  if (!c) return err('Kode ICD-10 tidak ditemukan.', 404);
  const [flags, clinical] = await Promise.all([effectiveFlags('ICD10', [code]), clinicalForCode('ICD10', code)]);
  return json({ icd: c, flags: flags[code] || [], clinical: clinical.filter(x => x.status === 'ACTIVE') });
});
