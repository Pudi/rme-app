import { authed, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { audit } from '@/lib/cts';

// FR-002: aktifkan versi rilis tertentu (rilis lain pada sistem yang sama menjadi tidak aktif)
export const POST = authed(async (req, { user, params }) => {
  const r = await one('SELECT * FROM cts_releases WHERE id = $1', [Number(params.id)]);
  if (!r) return err('Rilis tidak ditemukan.', 404);
  if (!['ACTIVE', 'INACTIVE'].includes(r.status)) return err('Hanya rilis yang selesai diimpor dapat diaktifkan.');
  await q(`UPDATE cts_releases SET status = 'INACTIVE' WHERE system_code = $1 AND status = 'ACTIVE'`, [r.system_code]);
  await q(`UPDATE cts_releases SET status = 'ACTIVE', activated_at = now() WHERE id = $1`, [r.id]);
  await audit(user.id, 'RELEASE_ACTIVATE', 'release', r.id, `${r.system_code} ${r.version}`);
  return json({ ok: true });
}, { menu: 'master.cts.search.systems', action: 'write' });
