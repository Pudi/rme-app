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

/* Kategori diagnosa klinis = flag yang ditetapkan langsung pada diagnosa klinis
   ∪ flag efektif kode ICD-10 anggotanya (auto: true, source: kode asal). */
export async function clinicalFlags(ids) {
  if (!ids.length) return {};
  const [direct, rows] = await Promise.all([
    q(`SELECT f.clinical_id, f.flag, t.label, t.color FROM clinical_diagnosis_flags f JOIN cts_flag_types t ON t.code = f.flag AND t.is_active
       WHERE f.clinical_id = ANY($1::int[]) ORDER BY t.sort_order`, [ids]),
    q('SELECT clinical_id, icd_code FROM clinical_diagnosis_icd WHERE clinical_id = ANY($1::int[]) ORDER BY is_primary DESC, icd_code', [ids]),
  ]);
  const flags = await effectiveFlags('ICD10', [...new Set(rows.map(r => r.icd_code))]);
  const out = {};
  for (const r of direct) (out[r.clinical_id] ||= []).push({ flag: r.flag, label: r.label, color: r.color, auto: false });
  for (const r of rows) for (const f of flags[r.icd_code] || []) {
    const list = (out[r.clinical_id] ||= []);
    if (!list.some(x => x.flag === f.flag)) list.push({ flag: f.flag, label: f.label, color: f.color, auto: true, source: f.source });
  }
  return out;
}

export const nextClinicalCode = async () => {
  const r = await q(`SELECT COALESCE(MAX(substring(kode from '(\\d+)$')::int), 0) + 1 AS n FROM clinical_diagnoses WHERE kode ~ '^DX?K?-\\d+$'`);
  return `DK-${String(r[0].n).padStart(6, '0')}`;
};

/* Simpan diagnosa klinis lengkap (form panel): identitas, kelompok, status, flag langsung,
   dan daftar kode ICD-10. `icd`/`flags` yang tidak dikirim dibiarkan apa adanya.
   Mengembalikan { id, kode } atau { error }. */
export async function saveClinical(existing, b, user) {
  const nama = String(b.nama ?? existing?.nama ?? '').trim();
  if (nama.length < 3) return { error: 'Nama diagnosa klinis minimal 3 karakter.' };
  const kode = String(b.kode ?? existing?.kode ?? '').trim().toUpperCase() || await nextClinicalCode();
  if (!/^[A-Z0-9-]{3,20}$/.test(kode)) return { error: 'Kode 3–20 karakter (huruf besar, angka, tanda hubung).' };
  const dupNama = await q('SELECT 1 FROM clinical_diagnoses WHERE lower(nama) = lower($1) AND id <> $2', [nama, existing?.id || 0]);
  if (dupNama.length) return { error: 'Diagnosa klinis dengan nama ini sudah ada — tambahkan kode ICD-10 ke diagnosa tersebut.' };
  const dupKode = await q('SELECT 1 FROM clinical_diagnoses WHERE kode = $1 AND id <> $2', [kode, existing?.id || 0]);
  if (dupKode.length) return { error: `Kode ${kode} sudah dipakai.` };
  let icd = Array.isArray(b.icd) ? b.icd.filter(x => x && x.code).map(x => ({ code: String(x.code), include_descendants: !!x.include_descendants, is_primary: !!x.is_primary })) : null;
  if (icd) {
    icd = icd.filter((x, i) => icd.findIndex(y => y.code === x.code) === i);
    if (icd.length && !icd.some(x => x.is_primary)) icd[0].is_primary = true;
    icd.forEach((x, i) => { if (x.is_primary && icd.findIndex(y => y.is_primary) !== i) x.is_primary = false; });
    const known = await q(`SELECT code FROM cts_concepts WHERE system_code = 'ICD10' AND code = ANY($1::text[])`, [icd.map(x => x.code)]);
    const missing = icd.filter(x => !known.some(k => k.code === x.code)).map(x => x.code);
    if (missing.length) return { error: `Kode ICD-10 tidak ditemukan: ${missing.join(', ')}` };
  }
  let flags = Array.isArray(b.flags) ? [...new Set(b.flags.map(String))] : null;
  if (flags?.length) {
    const ok = await q('SELECT code FROM cts_flag_types WHERE code = ANY($1::text[]) AND is_active', [flags]);
    flags = flags.filter(f => ok.some(o => o.code === f));
  }
  const status = ['ACTIVE', 'INACTIVE'].includes(b.status) ? b.status : (existing?.status || 'ACTIVE');
  const kelompok = String(b.kelompok ?? existing?.kelompok ?? '').slice(0, 10);
  const vals = [nama, String(b.sinonim ?? existing?.sinonim ?? '').trim(), String(b.deskripsi ?? existing?.deskripsi ?? '').trim(), status, kelompok, kode];
  const row = existing
    ? (await q(`UPDATE clinical_diagnoses SET nama=$1, sinonim=$2, deskripsi=$3, status=$4, kelompok=$5, kode=$6, updated_at=now() WHERE id=$7 RETURNING id, kode`, [...vals, existing.id]))[0]
    : (await q(`INSERT INTO clinical_diagnoses (nama, sinonim, deskripsi, status, kelompok, kode, source_icd, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, kode`,
      [...vals, icd?.find(x => x.is_primary)?.code || null, user.id]))[0];
  if (icd) {
    await q('DELETE FROM clinical_diagnosis_icd WHERE clinical_id = $1 AND NOT (icd_code = ANY($2::text[]))', [row.id, icd.map(x => x.code)]);
    if (icd.length) await q(`INSERT INTO clinical_diagnosis_icd (clinical_id, icd_code, include_descendants, is_primary, added_by)
      SELECT $1, c, d, p, $5 FROM unnest($2::text[], $3::bool[], $4::bool[]) AS t(c, d, p)
      ON CONFLICT (clinical_id, icd_code) DO UPDATE SET include_descendants = EXCLUDED.include_descendants, is_primary = EXCLUDED.is_primary`,
      [row.id, icd.map(x => x.code), icd.map(x => x.include_descendants), icd.map(x => x.is_primary), user.id]);
  }
  if (flags) {
    await q('DELETE FROM clinical_diagnosis_flags WHERE clinical_id = $1 AND NOT (flag = ANY($2::text[]))', [row.id, flags]);
    if (flags.length) await q(`INSERT INTO clinical_diagnosis_flags (clinical_id, flag, set_by) SELECT $1, f, $3 FROM unnest($2::text[]) f ON CONFLICT DO NOTHING`, [row.id, flags, user.id]);
  }
  return { id: row.id, kode: row.kode, icd, flags };
}
