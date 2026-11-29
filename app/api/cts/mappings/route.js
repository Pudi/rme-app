import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { audit } from '@/lib/cts';

const RELATIONSHIPS = ['equivalent', 'source-is-broader-than-target', 'source-is-narrower-than-target', 'related-to', 'not-related-to'];

// FR-007: Mapping Workbench — daftar & filter
export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const st = sp.get('status') || '';
  const text = `%${(sp.get('q') || '').toLowerCase()}%`;
  return json(await q(`SELECT m.*, cu.nama AS created_by_nama, ru.nama AS reviewed_by_nama,
      (SELECT display FROM cts_concepts x WHERE x.system_code = m.source_system AND x.code = m.source_code) AS source_display,
      (SELECT display FROM cts_concepts x WHERE x.system_code = m.target_system AND x.code = m.target_code) AS target_display
    FROM cts_mappings m LEFT JOIN users cu ON cu.id = m.created_by LEFT JOIN users ru ON ru.id = m.reviewed_by
    WHERE ($1 = '' OR m.status = $1) AND lower(m.source_code || ' ' || m.target_code || ' ' || m.purpose || ' ' || m.note) LIKE $2
    ORDER BY m.id DESC LIMIT 300`, [st, text]));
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
