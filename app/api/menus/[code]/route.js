import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { logAuth } from '@/lib/security';

const MENU = 'master.iam.menus';
const STATUS = ['ACTIVE', 'PLANNED', 'HIDDEN'];

// Ubah label, ikon, status, urutan, deskripsi. Menu sistem: path & kode tidak boleh diubah.
export const PUT = authed(async (req, { user, params }) => {
  const m = await one('SELECT * FROM menus WHERE code = $1', [params.code]);
  if (!m) return err('Menu tidak ditemukan.', 404);
  const b = await body(req);
  const label = String(b.label ?? m.label).trim();
  if (!label) return err('Label wajib diisi.');
  const status = STATUS.includes(b.status) ? b.status : m.status;
  if (m.is_system && ['master.iam.access', 'master.iam.menus'].includes(m.code) && status !== 'ACTIVE') return err('Menu ini wajib aktif agar pengaturan akses tetap bisa dilakukan.');
  let path = m.path;
  if (!m.is_system && m.kind === 'PAGE' && b.path !== undefined) {
    path = b.path ? String(b.path).trim() : null;
    if (path && !/^\/[a-z0-9/_-]*$/i.test(path)) return err('Path harus diawali "/".');
  }
  await q(`UPDATE menus SET label=$2, status=$3, path=$4, icon=$5, description=$6, doc_ref=$7, sort_order=$8, updated_at=now() WHERE code=$1`,
    [m.code, label, status, path, String(b.icon ?? m.icon ?? '').trim() || null, String(b.description ?? m.description),
      String(b.doc_ref ?? m.doc_ref ?? '').trim() || null, Number.isFinite(Number(b.sort_order)) ? Number(b.sort_order) : m.sort_order]);
  await logAuth(req, { username: m.code, method: 'ADMIN', event: 'MENU_UPDATE', status: 'SUCCESS', reason: `oleh ${user.username}${status !== m.status ? `, status ${m.status} → ${status}` : ''}` });
  return json({ ok: true });
}, MENU);

export const DELETE = authed(async (req, { user, params }) => {
  const m = await one('SELECT * FROM menus WHERE code = $1', [params.code]);
  if (!m) return err('Menu tidak ditemukan.', 404);
  if (m.is_system) return err('Menu bawaan tidak dapat dihapus. Ubah status menjadi Tersembunyi bila tidak dipakai.');
  if (await one('SELECT 1 FROM menus WHERE parent_code = $1', [m.code])) return err('Hapus/pindahkan sub-menu terlebih dahulu.');
  await q('DELETE FROM menus WHERE code = $1', [m.code]);
  await logAuth(req, { username: m.code, method: 'ADMIN', event: 'MENU_DELETE', status: 'SUCCESS', reason: `oleh ${user.username}` });
  return json({ ok: true });
}, MENU);
