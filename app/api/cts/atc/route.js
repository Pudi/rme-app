import { authed, json } from '@/lib/http';
import { q, one } from '@/lib/db';

/* ATC (Anatomical Therapeutic Chemical, WHOCC) — 5 level: 1 kelompok anatomi · 2 terapeutik · 3 farmakologi · 4 kimia · 5 zat kimia (+ DDD)
   GET ?view=summary | list&q=&level=&page= */
const SIZE = 25;
export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const view = sp.get('view') || 'list';
  const t = (sp.get('q') || '').trim().toLowerCase(), like = `%${t}%`;
  const page = Math.max(1, Number(sp.get('page')) || 1);
  if (view === 'summary') {
    const [lv, rel, kfa] = await Promise.all([
      q(`SELECT kind, COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'ATC' GROUP BY 1`),
      one(`SELECT version, activated_at FROM cts_releases WHERE system_code = 'ATC' AND status = 'ACTIVE' ORDER BY id DESC LIMIT 1`),
      one(`SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'KFA' AND coalesce(properties->>'atc', '') <> ''`),
    ]);
    const demo = (await one(`SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'ATC' AND properties->>'contoh' = 'true'`)).n;
    return json({ levels: Object.fromEntries(lv.map(x => [x.kind, x.n])), total: lv.reduce((a, x) => a + x.n, 0), release: rel, kfaLinked: kfa.n, demo });
  }
  const level = sp.get('level') || '';
  const where = `c.system_code = 'ATC' AND ($1 = '' OR lower(c.code) LIKE $1 || '%' OR lower(c.display) LIKE $2) AND ($3 = '' OR c.kind = $3)`;
  const params = [t, like, level];
  const total = (await one(`SELECT COUNT(*)::int AS n FROM cts_concepts c WHERE ${where}`, params)).n;
  const rows = await q(`SELECT c.code, c.display, c.kind, c.parent_code, c.properties AS p,
      (SELECT string_agg(a.display, ' › ' ORDER BY length(a.code)) FROM cts_concepts a WHERE a.system_code = 'ATC' AND a.code <> c.code AND c.code LIKE a.code || '%') AS path,
      (SELECT COUNT(*)::int FROM cts_concepts k WHERE k.system_code = 'KFA' AND k.properties->>'atc' = c.code) AS kfa
    FROM cts_concepts c WHERE ${where} ORDER BY c.code LIMIT ${SIZE} OFFSET ${(page - 1) * SIZE}`, params);
  return json({ rows, total, page, size: SIZE });
}, 'master.pharmacy.atc');
