import 'server-only';
import { q } from './db';

/* Flag efektif untuk sekumpulan kode: flag langsung, atau diwariskan dari induk yang
   flag-nya berlaku untuk turunan. Hasil: { [code]: [{ flag, label, color, source, inherited }] } */
export async function effectiveFlags(system, codes) {
  if (!codes.length) return {};
  const rows = await q(`WITH RECURSIVE anc AS (
      SELECT code AS origin, code, parent_code, 0 AS d FROM cts_concepts WHERE system_code = $1 AND code = ANY($2::text[])
      UNION ALL SELECT a.origin, c.code, c.parent_code, a.d + 1 FROM cts_concepts c JOIN anc a ON c.system_code = $1 AND c.code = a.parent_code WHERE a.d < 12)
    SELECT anc.origin, f.flag, f.code AS source, t.label, t.color, anc.d > 0 AS inherited
    FROM anc JOIN cts_concept_flags f ON f.system_code = $1 AND f.code = anc.code AND (anc.d = 0 OR f.include_descendants)
    JOIN cts_flag_types t ON t.code = f.flag AND t.is_active
    ORDER BY anc.origin, t.sort_order, anc.d`, [system, codes]);
  const out = {};
  for (const r of rows) {
    const list = (out[r.origin] ||= []);
    if (!list.some(x => x.flag === r.flag)) list.push({ flag: r.flag, label: r.label, color: r.color, source: r.source, inherited: r.inherited });
  }
  return out;
}

/* Diagnosa klinis yang memuat sebuah kode ICD-10: dipetakan langsung, atau lewat induk
   yang dikelompokkan dengan opsi "termasuk turunan". */
export async function clinicalForCode(system, code) {
  return q(`WITH RECURSIVE anc AS (
      SELECT code, parent_code, 0 AS d FROM cts_concepts WHERE system_code = $1 AND code = $2
      UNION ALL SELECT c.code, c.parent_code, a.d + 1 FROM cts_concepts c JOIN anc a ON c.system_code = $1 AND c.code = a.parent_code WHERE a.d < 12)
    SELECT DISTINCT ON (d.id) d.id, d.kode, d.nama, d.status, ci.icd_code AS via, anc.d > 0 AS inherited, ci.is_primary
    FROM anc JOIN clinical_diagnosis_icd ci ON ci.system_code = $1 AND ci.icd_code = anc.code AND (anc.d = 0 OR ci.include_descendants)
    JOIN clinical_diagnoses d ON d.id = ci.clinical_id ORDER BY d.id, anc.d`, [system, code]);
}

// Flag turunan diagnosa klinis = gabungan flag efektif kode ICD anggotanya
export async function clinicalFlags(ids) {
  if (!ids.length) return {};
  const rows = await q('SELECT clinical_id, icd_code FROM clinical_diagnosis_icd WHERE clinical_id = ANY($1::int[])', [ids]);
  const flags = await effectiveFlags('ICD10', [...new Set(rows.map(r => r.icd_code))]);
  const out = {};
  for (const r of rows) for (const f of flags[r.icd_code] || []) {
    const list = (out[r.clinical_id] ||= []);
    if (!list.some(x => x.flag === f.flag)) list.push({ flag: f.flag, label: f.label, color: f.color });
  }
  return out;
}

export const nextClinicalCode = async () => {
  const r = await q(`SELECT COALESCE(MAX(NULLIF(regexp_replace(kode, '\\D', '', 'g'), '')::int), 0) + 1 AS n FROM clinical_diagnoses WHERE kode LIKE 'DXK-%'`);
  return `DXK-${String(r[0].n).padStart(4, '0')}`;
};
