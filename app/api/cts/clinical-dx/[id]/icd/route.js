import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { audit } from '@/lib/cts';
import { clinicalForCode } from '@/lib/clinical';

const MENU = 'master.cts.icd10.clinical_dx';

/* Tambah/ubah kode ICD-10 dalam kelompok diagnosa klinis: { code, include_descendants, is_primary } */
export const POST = authed(async (req, { user, params }) => {
  const d = await one('SELECT * FROM clinical_diagnoses WHERE id = $1', [Number(params.id)]);
  if (!d) return err('Diagnosa klinis tidak ditemukan.', 404);
  const b = await body(req);
  if (!(await one(`SELECT 1 FROM cts_concepts WHERE system_code = 'ICD10' AND code = $1`, [b.code]))) return err('Kode ICD-10 tidak ditemukan.');
  if (b.is_primary) await q('UPDATE clinical_diagnosis_icd SET is_primary = false WHERE clinical_id = $1', [d.id]);
  await q(`INSERT INTO clinical_diagnosis_icd (clinical_id, icd_code, include_descendants, is_primary, added_by) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (clinical_id, icd_code) DO UPDATE SET include_descendants = $3, is_primary = $4`, [d.id, b.code, !!b.include_descendants, !!b.is_primary, user.id]);
  // Kode yang sama juga ada di diagnosa klinis lain → kembalikan sebagai peringatan (bukan larangan)
  // termasuk yang mencakup kode ini lewat induk bertanda "termasuk turunan"
  const others = (await clinicalForCode('ICD10', b.code)).filter(x => x.id !== d.id).map(x => ({ kode: x.kode, nama: x.nama, via: x.via }));
  await audit(user.id, 'CLINICAL_DX_ICD_ADD', 'clinical_dx', d.id, `${d.kode} + ICD-10 ${b.code}${b.include_descendants ? ' (+turunan)' : ''}${b.is_primary ? ' [utama]' : ''}`);
  return json({ ok: true, alsoIn: others });
}, MENU);

export const DELETE = authed(async (req, { user, params }) => {
  const code = req.nextUrl.searchParams.get('code');
  const r = await one('DELETE FROM clinical_diagnosis_icd WHERE clinical_id = $1 AND icd_code = $2 RETURNING icd_code', [Number(params.id), code]);
  if (!r) return err('Kode tidak ada dalam kelompok.', 404);
  await audit(user.id, 'CLINICAL_DX_ICD_REMOVE', 'clinical_dx', params.id, `- ICD-10 ${code}`);
  return json({ ok: true });
}, MENU);
