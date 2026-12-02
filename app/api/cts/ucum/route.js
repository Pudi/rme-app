import { authed, json } from '@/lib/http';
import { q, one } from '@/lib/db';

/* UCUM: satuan (NLM ucum-lhc), validasi satuan yang dipakai pada lampiran lab SATUSEHAT, dan pengelompokan per besaran.
   GET ?view=summary | units&q=&category=&property=&page= | lab&q=&status= | properties&q= */
const SIZE = 25;
// Validasi resmi UCUM (NLM ucum-lhc) + normalisasi ejaan lokal yang lazim (saran; keputusan akhir oleh tim lab)
const LOCAL = { detik: 's', menit: 'min', jam: 'h', hari: 'd', minggu: 'wk', bulan: 'mo', tahun: 'a', '0c': 'Cel', '°c': 'Cel', oc: 'Cel',
  index: '{index}', indeks: '{index}', '/lpb': '/[HPF]', '/lpk': '/[LPF]', '/mmk': '/mm3', 'telur/gram': '{eggs}/g', 'ru/ml': '{RU}/mL' };
const normalize = raw => {
  let s = String(raw).trim();
  if (LOCAL[s.toLowerCase()]) return LOCAL[s.toLowerCase()];
  s = s.replace(/µ|μ/g, 'u').replace(/\^/g, '*').replace(/²/g, '2').replace(/³/g, '3')
    .replace(/\/\s*24\s*jam/gi, '/(24.h)').replace(/\s*jam\b/gi, 'h').replace(/\s*menit\b/gi, 'min').replace(/\s*detik\b/gi, 's')
    .replace(/1\.73\s*m2/g, '{1.73_m2}').replace(/mmHg/g, 'mm[Hg]').replace(/(^|[^[a-zA-Z])(m|u|n)?IU(?![\]a-zA-Z])/g, (m0, a, p) => `${a}${p || ''}[IU]`)
    .replace(/^10\*?3\//, '10*3/').replace(/\s+/g, '');
  return s;
};
let utils;
const validator = async () => utils || (utils = (await import('@lhncbc/ucum-lhc')).default.UcumLhcUtils.getInstance());
export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const view = sp.get('view') || 'units';
  const t = (sp.get('q') || '').trim().toLowerCase(), like = `%${t}%`;
  const page = Math.max(1, Number(sp.get('page')) || 1), off = (page - 1) * SIZE;

  const labUnits = async () => {
    const used = await q(`SELECT properties->>'satuan' AS satuan, COUNT(*)::int AS n, array_agg(DISTINCT coalesce(NULLIF(properties->>'namaPemeriksaan', ''), display)) AS contoh
      FROM cts_concepts WHERE system_code IN ('LOINC', 'KEMKES') AND coalesce(properties->>'satuan', '') <> '' GROUP BY 1 ORDER BY 2 DESC`);
    const v = await validator();
    const check = x => { try { return v.validateUnitString(x, true); } catch { return { status: 'error' }; } };
    return used.map(u => {
      const raw = u.satuan.trim(), contoh = (u.contoh || []).slice(0, 3);
      const r0 = check(raw);
      if (r0.status === 'valid') return { ...u, contoh, status: 'valid', ucum: r0.ucumCode, name: r0.unit?.name || '' };
      const n = normalize(raw), r1 = n !== raw ? check(n) : r0;
      if (r1.status === 'valid') return { ...u, contoh, status: 'saran', ucum: r1.ucumCode, name: r1.unit?.name || '' };
      const fix = [r0, r1].find(r => r.ucumCode);
      if (fix) { const r2 = check(fix.ucumCode); if (r2.status === 'valid') return { ...u, contoh, status: 'saran', ucum: r2.ucumCode, name: r2.unit?.name || '' }; }
      if (!/[a-z0-9]{2}/i.test(raw)) return { ...u, contoh, status: 'tidak', ucum: null, name: null };
      const sug = [r0, r1].flatMap(r => (Array.isArray(r.suggestions) ? r.suggestions : [])).flatMap(x => x.units || [])[0];
      if (sug) return { ...u, contoh, status: 'saran', ucum: sug[0], name: `${sug[1]} (kemungkinan)` };
      return { ...u, contoh, status: 'tidak', ucum: null, name: null };
    });
  };

  if (view === 'summary') {
    const [cat, props, rel] = await Promise.all([
      q(`SELECT properties->>'category' AS category, COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'UCUM' GROUP BY 1 ORDER BY 2 DESC`),
      q(`SELECT properties->>'property' AS property, COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'UCUM' AND coalesce(properties->>'property', '') <> '' GROUP BY 1 ORDER BY 1`),
      one(`SELECT version, activated_at FROM cts_releases WHERE system_code = 'UCUM' AND status = 'ACTIVE' ORDER BY id DESC LIMIT 1`),
    ]);
    const lab = await labUnits();
    return json({ categories: cat, properties: props, total: cat.reduce((a, x) => a + x.n, 0), release: rel,
      lab: { total: lab.length, valid: lab.filter(x => x.status === 'valid').length, saran: lab.filter(x => x.status === 'saran').length, tidak: lab.filter(x => x.status === 'tidak').length } });
  }
  if (view === 'units') {
    const category = sp.get('category') || '', property = sp.get('property') || '';
    const where = `c.system_code = 'UCUM' AND ($1 = '' OR lower(c.code) LIKE $2 OR lower(c.display) LIKE $2 OR lower(c.properties->>'printSymbol') LIKE $2
      OR EXISTS (SELECT 1 FROM cts_designations d WHERE d.system_code = 'UCUM' AND d.code = c.code AND lower(d.term) LIKE $2))
      AND ($3 = '' OR c.properties->>'category' = $3) AND ($4 = '' OR c.properties->>'property' = $4)`;
    const params = [t, like, category, property];
    const total = (await one(`SELECT COUNT(*)::int AS n FROM cts_concepts c WHERE ${where}`, params)).n;
    const rows = await q(`SELECT c.code, c.display, c.kind, c.properties AS p,
        (SELECT COUNT(*)::int FROM cts_concepts l WHERE l.system_code IN ('LOINC', 'KEMKES') AND l.properties->>'satuan' = c.code) AS lab
      FROM cts_concepts c WHERE ${where}
      ORDER BY CASE WHEN c.code = $1 OR lower(c.code) = $1 THEN 0 WHEN lower(c.code) LIKE $1 || '%' THEN 1 ELSE 2 END,
        CASE c.properties->>'category' WHEN 'Clinical' THEN 0 ELSE 1 END, c.display LIMIT ${SIZE} OFFSET ${off}`, params);
    return json({ rows, total, page, size: SIZE });
  }
  if (view === 'lab') {
    const status = sp.get('status') || '';
    let rows = (await labUnits()).filter(u => (!status || u.status === status) && (!t || u.satuan.toLowerCase().includes(t) || (u.ucum || '').toLowerCase().includes(t)));
    const total = rows.length;
    rows = rows.slice(off, off + SIZE);
    return json({ rows, total, page, size: SIZE });
  }
  if (view === 'properties') {
    const rows = await q(`SELECT properties->>'property' AS property, COUNT(*)::int AS n, MIN(properties->>'loincProperty') AS loinc,
        (array_agg(code ORDER BY (properties->>'category') = 'Clinical' DESC, length(code)))[1:8] AS contoh
      FROM cts_concepts WHERE system_code = 'UCUM' AND coalesce(properties->>'property', '') <> '' AND ($1 = '' OR lower(properties->>'property') LIKE $2)
      GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${SIZE} OFFSET ${off}`, [t, like]);
    const total = (await one(`SELECT COUNT(DISTINCT properties->>'property')::int AS n FROM cts_concepts WHERE system_code = 'UCUM' AND coalesce(properties->>'property', '') <> ''
      AND ($1 = '' OR lower(properties->>'property') LIKE $2)`, [t, like])).n;
    return json({ rows, total, page, size: SIZE });
  }
  return json({ error: 'Tampilan tidak dikenal.' }, 400);
}, 'master.cts.ucum');
