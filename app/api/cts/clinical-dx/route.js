import { authed, body, json, err } from '@/lib/http';
import { q } from '@/lib/db';
import { audit } from '@/lib/cts';
import { clinicalFlags, saveClinical } from '@/lib/clinical';

const MENU = 'master.cts.icd10.clinical_dx';

/* Daftar diagnosa klinis + kode ICD-10 terhubung + kategori (langsung ∪ dari ICD-10).
   Filter: q, flag, status. Halaman: page (mulai 1), size (maks 100). */
export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const rows = await q(`SELECT d.*,
      COALESCE((SELECT json_agg(json_build_object('code', i.icd_code, 'display', c.display, 'include_descendants', i.include_descendants, 'is_primary', i.is_primary)
        ORDER BY i.icd_code) FROM clinical_diagnosis_icd i JOIN cts_concepts c ON c.system_code = i.system_code AND c.code = i.icd_code
        WHERE i.clinical_id = d.id), '[]') AS icd
    FROM clinical_diagnoses d
    WHERE ($1 = '' OR lower(d.nama || ' ' || d.sinonim || ' ' || d.kode || ' ' || d.deskripsi) LIKE '%' || $1 || '%'
      OR EXISTS (SELECT 1 FROM clinical_diagnosis_icd i WHERE i.clinical_id = d.id AND lower(i.icd_code) LIKE $1 || '%'))
      AND ($2 = '' OR d.status = $2)
    ORDER BY d.nama LIMIT 5000`, [String(sp.get('q') || '').toLowerCase().trim(), sp.get('status') || '']);
  const flags = await clinicalFlags(rows.map(r => r.id));
  const flag = sp.get('flag');
  const all = rows.map(r => ({ ...r, flags: flags[r.id] || [] })).filter(r => !flag || r.flags.some(f => f.flag === flag));
  const size = Math.min(Math.max(Number(sp.get('size')) || 10, 1), 100);
  const page = Math.max(Number(sp.get('page')) || 1, 1);
  return json({ total: all.length, page, size, rows: all.slice((page - 1) * size, page * size) });
}, MENU);

/* Buat diagnosa klinis: { kode?, nama, deskripsi, sinonim, kelompok, status, flags:[], icd:[{code, include_descendants, is_primary}] }
   Kompatibel: { from_icd, include_descendants } dari detail kode ICD-10. */
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  if (b.from_icd && !b.icd) b.icd = [{ code: b.from_icd, include_descendants: !!b.include_descendants, is_primary: true }];
  const r = await saveClinical(null, b, user);
  if (r.error) return err(r.error);
  await audit(user.id, 'CLINICAL_DX_CREATE', 'clinical_dx', r.id,
    `${r.kode} ${String(b.nama).trim()}; ICD-10: ${(r.icd || []).map(x => x.code + (x.include_descendants ? '+' : '')).join(', ') || '-'}; kategori: ${(r.flags || []).join(', ') || '-'}`);
  return json({ ok: true, id: r.id, kode: r.kode });
}, MENU);
