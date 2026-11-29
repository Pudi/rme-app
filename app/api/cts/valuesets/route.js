import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { audit } from '@/lib/cts';
import { validateValueSet } from '@/lib/cts-valueset';

// FR-008: ValueSet — subset kode per tujuan/use case dan versi
export const GET = authed(async () => json(await q(`SELECT v.*, u.nama AS oleh FROM cts_valuesets v LEFT JOIN users u ON u.id = v.created_by ORDER BY v.id DESC`)),
  'master.cts.valueset');

export const POST = authed(async (req, { user }) => {
  const v = await validateValueSet(await body(req));
  if (v.error) return err(v.error);
  const r = await one(`INSERT INTO cts_valuesets (url, name, title, version, purpose, status, compose, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT (url) DO NOTHING RETURNING id`, [v.url, v.name, v.title, v.version, v.purpose, v.status, JSON.stringify(v.compose), user.id]);
  if (!r) return err('URL kanonis ValueSet sudah dipakai.');
  await audit(user.id, 'VALUESET_CREATE', 'valueset', r.id, `${v.url}|${v.version}`);
  return json({ ok: true, id: r.id });
}, 'master.cts.valueset');
