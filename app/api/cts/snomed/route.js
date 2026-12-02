import { authed, json } from '@/lib/http';
import { q, one } from '@/lib/db';

/* SNOMED CT & Terminologi Klinis Kemkes yang dipakai di Lampiran Terminologi SATUSEHAT (per use case).
   GET ?view=summary | concepts&system=SNOMED|KEMKES&q=&usecase=&page= | usage&usecase=&q=&page= */
const SIZE = 25;
export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const view = sp.get('view') || 'concepts';
  const t = (sp.get('q') || '').trim().toLowerCase(), like = `%${t}%`;
  const usecase = sp.get('usecase') || '';
  const page = Math.max(1, Number(sp.get('page')) || 1), off = (page - 1) * SIZE;
  if (view === 'summary') {
    const [uc, cnt, full] = await Promise.all([
      q(`SELECT usecase_key, usecase, COUNT(*) FILTER (WHERE system_code = 'SNOMED')::int AS snomed, COUNT(*) FILTER (WHERE system_code = 'KEMKES')::int AS kemkes
         FROM cts_term_usage GROUP BY 1, 2 ORDER BY 2`),
      q(`SELECT system_code, COUNT(DISTINCT code)::int AS n FROM cts_term_usage GROUP BY 1`),
      one(`SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'SNOMED' AND kind <> 'satusehat-subset'`),
    ]);
    const n = s => cnt.find(x => x.system_code === s)?.n || 0;
    return json({ usecases: uc, snomed: n('SNOMED'), kemkes: n('KEMKES'), usage: (await one('SELECT COUNT(*)::int AS n FROM cts_term_usage')).n, fullRelease: full.n });
  }
  if (view === 'concepts') {
    const system = sp.get('system') === 'KEMKES' ? 'KEMKES' : 'SNOMED';
    const where = `u.system_code = $1 AND ($2 = '' OR lower(u.code) LIKE $3 OR lower(u.display) LIKE $3 OR lower(u.label) LIKE $3) AND ($4 = '' OR u.usecase_key = $4)`;
    const params = [system, t, like, usecase];
    const total = (await one(`SELECT COUNT(DISTINCT u.code)::int AS n FROM cts_term_usage u WHERE ${where}`, params)).n;
    const rows = await q(`SELECT u.code, MIN(u.display) AS display, array_agg(DISTINCT u.usecase ORDER BY u.usecase) AS usecases,
        array_agg(DISTINCT NULLIF(u.label, '')) FILTER (WHERE u.label <> '') AS labels, array_agg(DISTINCT u.element) FILTER (WHERE u.element <> '') AS elements
      FROM cts_term_usage u WHERE ${where} GROUP BY u.code ORDER BY CASE WHEN lower(u.code) = $2 THEN 0 ELSE 1 END, MIN(u.display) LIMIT ${SIZE} OFFSET ${off}`, params);
    return json({ rows, total, page, size: SIZE });
  }
  if (view === 'usage') {
    const where = `($1 = '' OR u.usecase_key = $1) AND ($2 = '' OR lower(u.code) LIKE $3 OR lower(u.display) LIKE $3 OR lower(u.section) LIKE $3 OR lower(u.element) LIKE $3)`;
    const params = [usecase, t, like];
    const total = (await one(`SELECT COUNT(*)::int AS n FROM cts_term_usage u WHERE ${where}`, params)).n;
    const rows = await q(`SELECT u.id, u.system_code, u.code, u.display, u.usecase, u.section, u.element, u.label FROM cts_term_usage u WHERE ${where}
      ORDER BY u.usecase, u.id LIMIT ${SIZE} OFFSET ${off}`, params);
    return json({ rows, total, page, size: SIZE });
  }
  return json({ error: 'Tampilan tidak dikenal.' }, 400);
}, 'master.cts.snomed');
