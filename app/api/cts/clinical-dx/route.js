import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { audit } from '@/lib/cts';
import { clinicalFlags, nextClinicalCode } from '@/lib/clinical';

const MENU = 'master.cts.clinical_dx';

// Daftar diagnosa klinis (+ jumlah kode ICD, kategori turunan dari ICD). Filter: q, flag, status
export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const rows = await q(`SELECT d.*, (SELECT COUNT(*)::int FROM clinical_diagnosis_icd i WHERE i.clinical_id = d.id) AS jumlah_icd,
      (SELECT string_agg(i.icd_code, ', ' ORDER BY i.is_primary DESC, i.icd_code) FROM clinical_diagnosis_icd i WHERE i.clinical_id = d.id) AS icd_codes
    FROM clinical_diagnoses d
    WHERE ($1 = '' OR lower(d.nama || ' ' || d.sinonim || ' ' || d.kode) LIKE '%' || $1 || '%'
      OR EXISTS (SELECT 1 FROM clinical_diagnosis_icd i WHERE i.clinical_id = d.id AND lower(i.icd_code) LIKE $1 || '%'))
      AND ($2 = '' OR d.status = $2)
    ORDER BY d.nama LIMIT 500`, [String(sp.get('q') || '').toLowerCase().trim(), sp.get('status') || '']);
  const flags = await clinicalFlags(rows.map(r => r.id));
  const flag = sp.get('flag');
  return json(rows.map(r => ({ ...r, flags: flags[r.id] || [] })).filter(r => !flag || r.flags.some(f => f.flag === flag)));
}, MENU);

/* Buat diagnosa klinis. Inisialisasi dari ICD-10: { from_icd: 'E11', nama, include_descendants } */
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  const nama = String(b.nama || '').trim();
  if (nama.length < 3) return err('Nama diagnosa klinis minimal 3 karakter.');
  if (b.from_icd && !(await one(`SELECT 1 FROM cts_concepts WHERE system_code = 'ICD10' AND code = $1`, [b.from_icd]))) return err('Kode ICD-10 tidak ditemukan.');
  if (await one('SELECT 1 FROM clinical_diagnoses WHERE lower(nama) = lower($1)', [nama])) return err('Diagnosa klinis dengan nama ini sudah ada — tambahkan kode ICD ke diagnosa tersebut.');
  const kode = String(b.kode || '').trim().toUpperCase() || await nextClinicalCode();
  if (!/^[A-Z0-9-]{3,20}$/.test(kode)) return err('Kode 3-20 karakter (huruf besar, angka, tanda hubung).');
  const r = await one(`INSERT INTO clinical_diagnoses (kode, nama, sinonim, deskripsi, source_icd, created_by) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (kode) DO NOTHING RETURNING id, kode`, [kode, nama, String(b.sinonim || '').trim(), String(b.deskripsi || '').trim(), b.from_icd || null, user.id]);
  if (!r) return err('Kode sudah dipakai.');
  if (b.from_icd) {
    await q(`INSERT INTO clinical_diagnosis_icd (clinical_id, icd_code, include_descendants, is_primary, added_by) VALUES ($1,$2,$3,true,$4)`,
      [r.id, b.from_icd, !!b.include_descendants, user.id]);
  }
  await audit(user.id, 'CLINICAL_DX_CREATE', 'clinical_dx', r.id, `${r.kode} ${nama}${b.from_icd ? ` ← ICD-10 ${b.from_icd}${b.include_descendants ? ' (+turunan)' : ''}` : ''}`);
  return json({ ok: true, id: r.id, kode: r.kode });
}, MENU);
