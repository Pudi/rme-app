import { authed, json } from '@/lib/http';
import { q, one } from '@/lib/db';

/* LOINC SATUSEHAT: pemeriksaan laboratorium & radiologi/nuklir (kode LOINC + kode lokal Kemkes) dan answer list.
   GET ?view=summary | tests&group=lab|imaging&domain=&q=&page= | answers&q=&list=&page= */
const SIZE = 25;
export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const view = sp.get('view') || 'tests';
  const t = (sp.get('q') || '').trim().toLowerCase(), like = `%${t}%`;
  const page = Math.max(1, Number(sp.get('page')) || 1), off = (page - 1) * SIZE;
  if (view === 'summary') {
    const [dom, ans, rel] = await Promise.all([
      q(`SELECT CASE WHEN properties->>'domain' IN ('RAD', 'GIGI', 'NUKLIR') THEN 'imaging' ELSE 'lab' END AS kind, properties->>'domain' AS domain, system_code, COUNT(*)::int AS n
          FROM cts_concepts WHERE system_code IN ('LOINC', 'KEMKES') AND properties ? 'domain' GROUP BY 1, 2, 3`),
      one('SELECT COUNT(*)::int AS n, COUNT(DISTINCT loinc_code)::int AS tests FROM cts_loinc_answers'),
      one(`SELECT version, activated_at FROM cts_releases WHERE system_code = 'LOINC' AND status = 'ACTIVE' ORDER BY id DESC LIMIT 1`),
    ]);
    const sum = f => dom.filter(f).reduce((a, x) => a + x.n, 0);
    const all = await one(`SELECT COUNT(*) FILTER (WHERE kind <> 'answer')::int AS n, COUNT(*) FILTER (WHERE kind <> 'answer' AND NOT properties ? 'domain')::int AS imported FROM cts_concepts WHERE system_code = 'LOINC'`);
    return json({ all: all.n, imported: all.imported, domains: dom, lab: sum(x => x.kind === 'lab'), imaging: sum(x => x.kind === 'imaging'), loinc: sum(x => x.system_code === 'LOINC'),
      lokal: sum(x => x.system_code === 'KEMKES'), answers: ans.n, answerTests: ans.tests, release: rel,
      lists: await q(`SELECT list_name, COUNT(*)::int AS n FROM cts_loinc_answers WHERE loinc_code IS NULL GROUP BY 1 ORDER BY 1`) });
  }
  if (view === 'tests') {
    const group = sp.get('group') === 'imaging' ? 'imaging' : 'lab', domain = sp.get('domain') || '';
    const where = `c.system_code IN ('LOINC', 'KEMKES') AND c.properties ? 'domain'
      AND (CASE WHEN c.properties->>'domain' IN ('RAD', 'GIGI', 'NUKLIR') THEN 'imaging' ELSE 'lab' END) = $1 AND ($2 = '' OR c.properties->'domains' ? $2 OR c.properties->>'domain' = $2)
      AND ($3 = '' OR lower(c.code) LIKE $4 OR lower(c.display) LIKE $4 OR lower(c.properties->>'namaPemeriksaan') LIKE $4 OR lower(c.properties->>'kategori') LIKE $4)`;
    const params = [group, domain, t, like];
    const total = (await one(`SELECT COUNT(*)::int AS n FROM cts_concepts c WHERE ${where}`, params)).n;
    const rows = await q(`SELECT c.system_code, c.code, c.display, c.properties AS p,
        (SELECT COUNT(*)::int FROM cts_loinc_answers a WHERE a.loinc_code = c.code) AS answers
      FROM cts_concepts c WHERE ${where}
      ORDER BY CASE WHEN lower(c.code) = $3 THEN 0 ELSE 1 END, c.properties->>'domain', c.properties->>'kategori', c.properties->>'namaPemeriksaan', c.code LIMIT ${SIZE} OFFSET ${off}`, params);
    return json({ rows, total, page, size: SIZE });
  }
  if (view === 'all') {
    // Semua kode LOINC di CTS: dari lampiran SATUSEHAT maupun import berkas Loinc.csv
    const src = sp.get('src') || '', status = sp.get('status') ?? 'active';
    const where = `c.system_code = 'LOINC' AND c.kind <> 'answer' AND ($1 = '' OR lower(c.code) LIKE $2 OR lower(c.display) LIKE $2 OR lower(coalesce(c.properties->>'COMPONENT', c.properties->>'component', '')) LIKE $2
      OR EXISTS (SELECT 1 FROM cts_designations d WHERE d.system_code = 'LOINC' AND d.code = c.code AND lower(d.term) LIKE $2))
      AND ($3 = '' OR ($3 = 'satusehat' AND c.properties ? 'domain') OR ($3 = 'import' AND NOT c.properties ? 'domain')) AND ($4 = '' OR c.status = $4)`;
    const params = [t, like, src, status];
    const total = (await one(`SELECT COUNT(*)::int AS n FROM cts_concepts c WHERE ${where}`, params)).n;
    const rows = await q(`SELECT c.code, c.display, c.kind, c.status, c.properties AS p, r.version AS release FROM cts_concepts c LEFT JOIN cts_releases r ON r.id = c.release_id
      WHERE ${where} ORDER BY CASE WHEN lower(c.code) = $1 THEN 0 ELSE 1 END, c.display LIMIT ${SIZE} OFFSET ${off}`, params);
    return json({ rows, total, page, size: SIZE });
  }
  if (view === 'answers') {
    const list = sp.get('list') || '', loinc = sp.get('loinc') || '';
    const where = `($1 = '' OR lower(a.answer_code) LIKE $2 OR lower(a.display) LIKE $2 OR lower(coalesce(a.loinc_code, '')) LIKE $2 OR lower(coalesce(c.display, '')) LIKE $2
      OR lower(coalesce(c.properties->>'namaPemeriksaan', '')) LIKE $2) AND ($3 = '' OR ($3 = '__test' AND a.loinc_code IS NOT NULL) OR a.list_name = $3) AND ($4 = '' OR a.loinc_code = $4)`;
    const from = `cts_loinc_answers a LEFT JOIN cts_concepts c ON c.system_code = 'LOINC' AND c.code = a.loinc_code`;
    const params = [t, like, list, loinc];
    const total = (await one(`SELECT COUNT(*)::int AS n FROM ${from} WHERE ${where}`, params)).n;
    const rows = await q(`SELECT a.id, a.loinc_code, c.display AS loinc_display, c.properties->>'namaPemeriksaan' AS nama, a.answer_code, a.display, a.seq, a.list_name, a.domain
      FROM ${from} WHERE ${where} ORDER BY a.loinc_code NULLS LAST, a.list_name, a.seq NULLS LAST, a.display LIMIT ${SIZE} OFFSET ${off}`, params);
    return json({ rows, total, page, size: SIZE });
  }
  return json({ error: 'Tampilan tidak dikenal.' }, 400);
}, 'master.cts.loinc');
