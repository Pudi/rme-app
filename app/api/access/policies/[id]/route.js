import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { logAuth } from '@/lib/security';
import { validatePolicy } from '@/lib/policy';

const MENU = 'master.iam.policies';

export const PUT = authed(async (req, { user, params }) => {
  const cur = await one('SELECT * FROM access_policies WHERE id = $1', [Number(params.id)]);
  if (!cur) return err('Kebijakan tidak ditemukan.', 404);
  const p = validatePolicy({ ...cur, ...(await body(req)) });
  if (p.error) return err(p.error);
  if (p.menu_scope !== '*' && !(await one('SELECT 1 FROM menus WHERE code = $1', [p.menu_scope]))) return err('Menu cakupan tidak ditemukan.');
  try {
    await q(`UPDATE access_policies SET name=$2, description=$3, menu_scope=$4, action=$5, conditions=$6, is_active=$7, updated_by=$8, updated_at=now() WHERE id=$1`,
      [cur.id, p.name, p.description, p.menu_scope, p.action, JSON.stringify(p.conditions), p.is_active, user.id]);
  } catch { return err('Nama kebijakan sudah dipakai.'); }
  await logAuth(req, { username: p.name, method: 'ADMIN', event: 'POLICY_UPDATE', status: 'SUCCESS',
    reason: `oleh ${user.username}${cur.is_active !== p.is_active ? (p.is_active ? ', diaktifkan' : ', dinonaktifkan') : ''}` });
  return json({ ok: true });
}, MENU);

export const DELETE = authed(async (req, { user, params }) => {
  const cur = await one('DELETE FROM access_policies WHERE id = $1 RETURNING name', [Number(params.id)]);
  if (!cur) return err('Kebijakan tidak ditemukan.', 404);
  await logAuth(req, { username: cur.name, method: 'ADMIN', event: 'POLICY_DELETE', status: 'SUCCESS', reason: `oleh ${user.username}` });
  return json({ ok: true });
}, MENU);
