import { authed, json, err } from '@/lib/http';
import { q } from '@/lib/db';
import { denyUnless, getSystem, searchConcepts } from '@/lib/cts';
import { effectiveFlags } from '@/lib/clinical';

/* Penjelajahan satu sistem (hak sesuai menu sistem tersebut):
   - ?system=ICD10            → konsep akar (tanpa induk) + jumlah turunan
   - ?system=ICD10&parent=I   → turunan langsung
   - ?system=ICD10&q=diabetes → pencarian di dalam sistem */
export const GET = authed(async (req, { user }) => {
  const sp = req.nextUrl.searchParams;
  const s = await getSystem(sp.get('system'));
  if (!s) return err('Sistem tidak ditemukan.', 404);
  const denied = await denyUnless(req, user, s.menu_code);
  if (denied) return denied;
  const stats = await q(`SELECT COUNT(*)::int AS concepts,
      (SELECT row_to_json(r) FROM (SELECT version, effective_date, activated_at FROM cts_releases WHERE system_code = $1 AND status = 'ACTIVE' ORDER BY id DESC LIMIT 1) r) AS release
    FROM cts_concepts WHERE system_code = $1`, [s.code]);
  const withFlags = async items => { const f = await effectiveFlags(s.code, items.map(i => i.code)); return items.map(i => ({ ...i, flags: f[i.code] || [] })); };
  // Daftar kode yang ditandai kategori tertentu (flag langsung; turunan ikut bila "termasuk turunan")
  if (sp.get('flag')) {
    const items = await q(`SELECT c.code, c.display, c.kind, c.status, f.include_descendants, f.note, u.nama AS set_by_nama, f.set_at,
        (SELECT COUNT(*)::int FROM cts_concepts x WHERE x.system_code = c.system_code AND x.parent_code = c.code) AS children
      FROM cts_concept_flags f JOIN cts_concepts c ON c.system_code = f.system_code AND c.code = f.code LEFT JOIN users u ON u.id = f.set_by
      WHERE f.system_code = $1 AND f.flag = $2 ORDER BY c.code`, [s.code, sp.get('flag')]);
    return json({ system: s, stats: stats[0], items: await withFlags(items) });
  }
  if (sp.get('q')) {
    return json({ system: s, stats: stats[0], items: await withFlags(await searchConcepts({ q: sp.get('q'), system: s.code, status: sp.get('status') ?? '', limit: 100 })) });
  }
  const parent = sp.get('parent');
  const items = await q(`SELECT c.code, c.display, c.kind, c.status,
      (SELECT COUNT(*)::int FROM cts_concepts x WHERE x.system_code = c.system_code AND x.parent_code = c.code) AS children
    FROM cts_concepts c WHERE c.system_code = $1 AND (CASE WHEN $2::text IS NULL
      THEN (c.parent_code IS NULL OR NOT EXISTS (SELECT 1 FROM cts_concepts p WHERE p.system_code = c.system_code AND p.code = c.parent_code))
      ELSE c.parent_code = $2 END)
    ORDER BY c.code LIMIT 1000`, [s.code, parent || null]);
  return json({ system: s, stats: stats[0], items: await withFlags(items) });
});
