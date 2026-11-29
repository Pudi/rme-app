import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { audit } from '@/lib/cts';
import { validateValueSet } from '@/lib/cts-valueset';

export const PUT = authed(async (req, { user, params }) => {
  const cur = await one('SELECT * FROM cts_valuesets WHERE id = $1', [Number(params.id)]);
  if (!cur) return err('ValueSet tidak ditemukan.', 404);
  const v = await validateValueSet({ ...cur, ...(await body(req)) });
  if (v.error) return err(v.error);
  if (cur.status === 'active' && v.status === 'active' && JSON.stringify(v.compose) !== JSON.stringify(cur.compose) && v.version === cur.version) {
    return err('ValueSet aktif tidak boleh diubah isinya tanpa menaikkan versi.');
  }
  try {
    await q(`UPDATE cts_valuesets SET url=$2, name=$3, title=$4, version=$5, purpose=$6, status=$7, compose=$8, updated_at=now() WHERE id=$1`,
      [cur.id, v.url, v.name, v.title, v.version, v.purpose, v.status, JSON.stringify(v.compose)]);
  } catch { return err('URL kanonis ValueSet sudah dipakai.'); }
  await audit(user.id, 'VALUESET_UPDATE', 'valueset', cur.id, `${v.url}|${v.version} (${v.status})`);
  return json({ ok: true });
}, 'master.cts.valueset');
