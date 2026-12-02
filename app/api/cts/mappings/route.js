import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { audit } from '@/lib/cts';

const RELATIONSHIPS = ['equivalent', 'source-is-broader-than-target', 'source-is-narrower-than-target', 'related-to', 'not-related-to'];

// FR-007: Mapping Workbench — daftar berhalaman, filter status/sistem, ringkasan per status
const SIZE = 20;
export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const st = sp.get('status') || '', sys = sp.get('system') || '';
  const t = (sp.get('q') || '').trim().toLowerCase(), text = `%${t}%`;
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const where = `($1 = '' OR m.status = $1) AND ($3 = '' OR m.source_system = $3 OR m.target_system = $3)
    AND ($4 = '' OR lower(m.source_code || ' ' || m.target_code || ' ' || m.purpose || ' ' || m.note) LIKE $2
      OR lower(coalesce(s.display, '')) LIKE $2 OR lower(coalesce(g.display, '')) LIKE $2)`;
  const from = `cts_mappings m LEFT JOIN cts_concepts s ON s.system_code = m.source_system AND s.code = m.source_code
    LEFT JOIN cts_concepts g ON g.system_code = m.target_system AND g.code = m.target_code`;
  const params = [st, text, sys, t];
  const [total, rows, counts, systems] = await Promise.all([
    one(`SELECT COUNT(*)::int AS n FROM ${from} WHERE ${where}`, params),
    q(`SELECT m.*, cu.nama AS created_by_nama, ru.nama AS reviewed_by_nama, s.display AS source_display, g.display AS target_display
      FROM ${from} LEFT JOIN users cu ON cu.id = m.created_by LEFT JOIN users ru ON ru.id = m.reviewed_by
      WHERE ${where} ORDER BY CASE m.status WHEN 'IN_REVIEW' THEN 0 WHEN 'DRAFT' THEN 1 WHEN 'REJECTED' THEN 2 ELSE 3 END, m.source_system, m.source_code, m.id
      LIMIT ${SIZE} OFFSET ${(page - 1) * SIZE}`, params),
    q(`SELECT status, COUNT(*)::int AS n FROM cts_mappings GROUP BY 1`),
    q(`SELECT source_system || ' → ' || target_system AS pair, source_system, target_system, COUNT(*)::int AS n FROM cts_mappings GROUP BY 1, 2, 3 ORDER BY 4 DESC`),
  ]);
  return json({ rows, total: total.n, page, size: SIZE, counts, systems });
}, 'master.cts.mapping');

// Ajukan mapping baru (status DRAFT). Kedua konsep harus ada di CTS.
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  const rel = RELATIONSHIPS.includes(b.relationship) ? b.relationship : null;
  if (!rel) return err('Jenis relasi tidak valid.');
  if (b.source_system === b.target_system) return err('Mapping harus antar-sistem yang berbeda.');
  for (const [sys, code] of [[b.source_system, b.source_code], [b.target_system, b.target_code]]) {
    if (!(await one('SELECT 1 FROM cts_concepts WHERE system_code = $1 AND code = $2', [sys, code]))) return err(`Konsep ${sys}|${code} tidak ditemukan di CTS.`);
  }
  if (String(b.purpose || '').trim().length < 3) return err('Tujuan mapping wajib diisi (mis. SATUSEHAT Condition, klaim, pelaporan).');
  const r = await one(`INSERT INTO cts_mappings (source_system, source_code, target_system, target_code, relationship, purpose, note, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id`,
    [b.source_system, b.source_code, b.target_system, b.target_code, rel, String(b.purpose).trim(), String(b.note || '').trim(), user.id]);
  if (!r) return err('Mapping antara kedua kode ini sudah ada.');
  await audit(user.id, 'MAPPING_CREATE', 'mapping', r.id, `${b.source_system}|${b.source_code} ${rel} ${b.target_system}|${b.target_code}`);
  return json({ ok: true, id: r.id });
}, 'master.cts.mapping');
