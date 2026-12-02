import { authed, json } from '@/lib/http';
import { q, one } from '@/lib/db';

/* Master KPTL (SATUSEHAT): daftar kode, mapping ICD-9-CM → KPTL, modifier, perubahan kode lama → baru.
   GET ?view=codes|map|modifiers|changes&q=&kind=&status=&category=&page= */
const SIZE = 25;
export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const view = sp.get('view') || 'codes';
  const t = (sp.get('q') || '').trim().toLowerCase();
  const like = `%${t}%`;
  const page = Math.max(1, Number(sp.get('page')) || 1), off = (page - 1) * SIZE;
  const paged = async (where, params, select, from, order) => {
    const total = (await one(`SELECT COUNT(*)::int AS n FROM ${from} WHERE ${where}`, params)).n;
    const rows = await q(`SELECT ${select} FROM ${from} WHERE ${where} ORDER BY ${order} LIMIT ${SIZE} OFFSET ${off}`, params);
    return { rows, total, page, size: SIZE };
  };

  if (view === 'summary') {
    const [stats, rel, mods] = await Promise.all([
      q(`SELECT kind, status, COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'KPTL' GROUP BY 1, 2`),
      one(`SELECT version, source, activated_at FROM cts_releases WHERE system_code = 'KPTL' AND status = 'ACTIVE' ORDER BY id DESC LIMIT 1`),
      q(`SELECT category, COUNT(*)::int AS n FROM cts_kptl_modifiers GROUP BY 1 ORDER BY 1`),
    ]);
    const n = (k, s) => stats.filter(x => (!k || x.kind === k) && (!s || x.status === s)).reduce((a, x) => a + x.n, 0);
    return json({
      release: rel, base: n('base'), tindakan: n('tindakan'), kamar: n('kamar'), active: n(null, 'active'), inactive: n(null, 'inactive'),
      mappings: (await one(`SELECT COUNT(*)::int AS n FROM cts_mappings WHERE source_system = 'ICD9CM' AND target_system = 'KPTL'`)).n,
      changes: (await one('SELECT COUNT(*)::int AS n FROM cts_kptl_changes')).n,
      modifiers: mods.reduce((a, x) => a + x.n, 0), modifierCategories: mods,
    });
  }
  if (view === 'codes') {
    const kind = sp.get('kind') || '', status = sp.get('status') ?? 'active';
    return json(await paged(
      `c.system_code = 'KPTL' AND ($1 = '' OR lower(c.code) LIKE $2 OR lower(c.display) LIKE $2
        OR EXISTS (SELECT 1 FROM cts_designations d WHERE d.system_code = 'KPTL' AND d.code = c.code AND lower(d.term) LIKE $2))
        AND ($3 = '' OR c.kind = $3) AND ($4 = '' OR c.status = $4)`,
      [t, like, kind, status],
      `c.code, c.display, c.kind, c.status, c.parent_code, p.display AS parent_display, c.properties->>'allowedModifiers' AS modifiers,
        c.properties->>'version' AS version, (SELECT term FROM cts_designations d WHERE d.system_code = 'KPTL' AND d.code = c.code LIMIT 1) AS nama,
        (SELECT COUNT(*)::int FROM cts_mappings m WHERE m.target_system = 'KPTL' AND m.target_code = c.code) AS icd9`,
      `cts_concepts c LEFT JOIN cts_concepts p ON p.system_code = 'KPTL' AND p.code = c.parent_code`,
      `CASE WHEN lower(c.code) = $1 THEN 0 WHEN lower(c.code) LIKE $1 || '%' THEN 1 ELSE 2 END, c.code`));
  }
  if (view === 'map') {
    return json(await paged(
      `m.source_system = 'ICD9CM' AND m.target_system = 'KPTL' AND ($1 = '' OR lower(m.source_code) LIKE $2 OR lower(m.target_code) LIKE $2
        OR lower(i.display) LIKE $2 OR lower(k.display) LIKE $2)`,
      [t, like],
      `m.id, m.source_code AS icd9, i.display AS icd9_display, m.target_code AS kptl, COALESCE(k.display, substr(m.note, 28)) AS kptl_display,
        k.status AS kptl_status, m.status, m.purpose`,
      `cts_mappings m LEFT JOIN cts_concepts i ON i.system_code = 'ICD9CM' AND i.code = m.source_code
        LEFT JOIN cts_concepts k ON k.system_code = 'KPTL' AND k.code = m.target_code`,
      `CASE WHEN lower(m.source_code) LIKE $1 || '%' THEN 0 ELSE 1 END, m.source_code, m.target_code`));
  }
  if (view === 'modifiers') {
    const cat = sp.get('category') || '';
    return json(await paged(`($1 = '' OR lower(code) LIKE $2 OR lower(item) LIKE $2 OR lower(category) LIKE $2) AND ($3 = '' OR category = $3)`,
      [t, like, cat], 'code, category, item', 'cts_kptl_modifiers', 'category, code'));
  }
  if (view === 'changes') {
    return json(await paged(`($1 = '' OR lower(code_before) LIKE $2 OR lower(code_after) LIKE $2 OR lower(display_before) LIKE $2 OR lower(display_after) LIKE $2)`,
      [t, like], 'id, code_before, display_before, code_after, display_after, version', 'cts_kptl_changes', 'code_before, code_after'));
  }
  return json({ error: 'Tampilan tidak dikenal.' }, 400);
}, 'master.cts.kptl');
