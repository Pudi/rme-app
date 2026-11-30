import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { audit, denyUnless, getSystem } from '@/lib/cts';

// Daftar kategori flag (untuk tombol & filter)
export const GET = authed(async () => json(await q(`SELECT t.*, (SELECT COUNT(*)::int FROM cts_concept_flags f WHERE f.flag = t.code) AS jumlah
  FROM cts_flag_types t WHERE t.is_active ORDER BY sort_order`)));

/* Set / ubah flag sebuah kode: { system, code, flag, include_descendants, note }
   Butuh hak TULIS pada menu sistem tersebut (mis. ICD-10 (Diagnosis)). */
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  const s = await getSystem(b.system);
  if (!s) return err('Sistem tidak ditemukan.', 404);
  const denied = await denyUnless(req, user, s.menu_code, 'write');
  if (denied) return denied;
  if (!(await one('SELECT 1 FROM cts_flag_types WHERE code = $1 AND is_active', [b.flag]))) return err('Kategori tidak dikenal.');
  if (!(await one('SELECT 1 FROM cts_concepts WHERE system_code = $1 AND code = $2', [s.code, b.code]))) return err('Kode tidak ditemukan.');
  await q(`INSERT INTO cts_concept_flags (system_code, code, flag, include_descendants, note, set_by) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (system_code, code, flag) DO UPDATE SET include_descendants = $4, note = $5, set_by = $6, set_at = now()`,
    [s.code, b.code, b.flag, b.include_descendants !== false, String(b.note || '').trim().slice(0, 300), user.id]);
  await audit(user.id, 'FLAG_SET', 'concept', `${s.code}|${b.code}`, `${b.flag}${b.include_descendants !== false ? ' (+turunan)' : ''}${b.note ? `: ${b.note}` : ''}`);
  return json({ ok: true });
});

export const DELETE = authed(async (req, { user }) => {
  const sp = req.nextUrl.searchParams;
  const s = await getSystem(sp.get('system'));
  if (!s) return err('Sistem tidak ditemukan.', 404);
  const denied = await denyUnless(req, user, s.menu_code, 'write');
  if (denied) return denied;
  const r = await one('DELETE FROM cts_concept_flags WHERE system_code = $1 AND code = $2 AND flag = $3 RETURNING code', [s.code, sp.get('code'), sp.get('flag')]);
  if (!r) return err('Flag tidak ditemukan (mungkin diwariskan dari kode induk).', 404);
  await audit(user.id, 'FLAG_REMOVE', 'concept', `${s.code}|${r.code}`, sp.get('flag'));
  return json({ ok: true });
});
