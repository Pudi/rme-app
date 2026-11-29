import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { validatePolicy } from '@/lib/policy';
import { loadMenus } from '@/lib/access';
import { logAuth } from '@/lib/security';

const MENU = 'master.iam.policies';

// Daftar kebijakan + daftar menu (untuk pemilih cakupan & label simulator)
export const GET = authed(async () => json({
  policies: await q(`SELECT p.*, u.nama AS updated_by_nama, m.label AS menu_label
    FROM access_policies p LEFT JOIN users u ON u.id = p.updated_by LEFT JOIN menus m ON m.code = p.menu_scope ORDER BY p.id`),
  menus: await loadMenus(true),
}), MENU);

export const POST = authed(async (req, { user }) => {
  const p = validatePolicy(await body(req));
  if (p.error) return err(p.error);
  if (p.menu_scope !== '*' && !(await one('SELECT 1 FROM menus WHERE code = $1', [p.menu_scope]))) return err('Menu cakupan tidak ditemukan.');
  const r = await one(`INSERT INTO access_policies (name, description, menu_scope, action, conditions, is_active, updated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (name) DO NOTHING RETURNING id`,
    [p.name, p.description, p.menu_scope, p.action, JSON.stringify(p.conditions), p.is_active, user.id]);
  if (!r) return err('Nama kebijakan sudah dipakai.');
  await logAuth(req, { username: p.name, method: 'ADMIN', event: 'POLICY_CREATE', status: 'SUCCESS', reason: `oleh ${user.username}` });
  return json({ ok: true, id: r.id });
}, MENU);
