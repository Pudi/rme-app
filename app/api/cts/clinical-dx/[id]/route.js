import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { audit } from '@/lib/cts';
import { clinicalFlags, effectiveFlags, saveClinical } from '@/lib/clinical';

const MENU = 'master.cts.icd10.clinical_dx';

// Detail: kode ICD anggota (display, flag, jumlah turunan yang ikut) + kategori turunan
export const GET = authed(async (req, { params }) => {
  const d = await one('SELECT d.*, u.nama AS created_by_nama FROM clinical_diagnoses d LEFT JOIN users u ON u.id = d.created_by WHERE d.id = $1', [Number(params.id)]);
  if (!d) return err('Diagnosa klinis tidak ditemukan.', 404);
  const icd = await q(`SELECT i.*, c.display, c.kind,
      CASE WHEN i.include_descendants THEN (WITH RECURSIVE x AS (SELECT code FROM cts_concepts WHERE system_code = 'ICD10' AND parent_code = i.icd_code
        UNION SELECT c2.code FROM cts_concepts c2 JOIN x ON c2.system_code = 'ICD10' AND c2.parent_code = x.code) SELECT COUNT(*)::int FROM x) ELSE 0 END AS turunan
    FROM clinical_diagnosis_icd i JOIN cts_concepts c ON c.system_code = i.system_code AND c.code = i.icd_code
    WHERE i.clinical_id = $1 ORDER BY i.is_primary DESC, i.icd_code`, [d.id]);
  const [flags, df] = await Promise.all([effectiveFlags('ICD10', icd.map(i => i.icd_code)), clinicalFlags([d.id])]);
  const direct = await q('SELECT flag FROM clinical_diagnosis_flags WHERE clinical_id = $1', [d.id]);
  return json({ ...d, flags: df[d.id] || [], direct_flags: direct.map(x => x.flag), icd: icd.map(i => ({ ...i, flags: flags[i.icd_code] || [] })) });
}, MENU);

/* Ubah diagnosa klinis. Field yang tidak dikirim tetap; `icd`/`flags` bila dikirim menggantikan seluruh daftar. */
export const PUT = authed(async (req, { user, params }) => {
  const d = await one('SELECT * FROM clinical_diagnoses WHERE id = $1', [Number(params.id)]);
  if (!d) return err('Diagnosa klinis tidak ditemukan.', 404);
  const b = await body(req);
  const r = await saveClinical(d, b, user);
  if (r.error) return err(r.error);
  const parts = [b.status && b.status !== d.status ? `status ${b.status}` : '', r.icd ? `ICD-10: ${r.icd.map(x => x.code + (x.include_descendants ? '+' : '')).join(', ') || '-'}` : '', r.flags ? `kategori: ${r.flags.join(', ') || '-'}` : ''].filter(Boolean);
  await audit(user.id, 'CLINICAL_DX_UPDATE', 'clinical_dx', d.id, `${r.kode} ${String(b.nama ?? d.nama).trim()}${parts.length ? '; ' + parts.join('; ') : ''}`);
  return json({ ok: true, id: r.id, kode: r.kode });
}, MENU);
