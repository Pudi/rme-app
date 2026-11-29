import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { loadMenus } from '@/lib/access';
import { logAuth } from '@/lib/security';

const MENU = 'master.iam.menus';
const MENU_KINDS = ['SECTION', 'GROUP', 'PAGE'];
const MENU_STATUS = ['ACTIVE', 'PLANNED', 'HIDDEN'];

export const GET = authed(async () => json(await loadMenus(true)), MENU);

/* Tambah menu/fitur baru. Kode hierarkis: <kode induk>.<segmen>. Begitu dibuat, menu langsung
   muncul di matriks Hak Akses Menu (tanpa hak untuk siapa pun kecuali golongan sistem). */
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  const parent = String(b.parent_code || '').trim();
  const seg = String(b.segment || '').trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{1,30}$/.test(seg)) return err('Segmen kode: huruf kecil/angka/garis bawah, 2-31 karakter, diawali huruf.');
  const code = parent ? `${parent}.${seg}` : seg;
  if (parent && !(await one('SELECT 1 FROM menus WHERE code = $1 AND kind <> $2', [parent, 'PAGE']))) return err('Induk tidak valid (induk harus Section/Group).');
  const kind = MENU_KINDS.includes(b.kind) ? b.kind : 'PAGE';
  const status = MENU_STATUS.includes(b.status) ? b.status : 'PLANNED';
  if (!String(b.label || '').trim()) return err('Label wajib diisi.');
  const path = b.path ? String(b.path).trim() : null;
  if (path && !/^\/[a-z0-9/_-]*$/i.test(path)) return err('Path harus diawali "/" (mis. /master/obat).');
  const sort = (await one(`SELECT COALESCE(MAX(sort_order), 0) + 10 AS n FROM menus WHERE parent_code IS NOT DISTINCT FROM $1`, [parent || null])).n;
  const r = await one(`INSERT INTO menus (code, parent_code, label, kind, status, path, icon, description, doc_ref, sort_order)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (code) DO NOTHING RETURNING code`,
    [code, parent || null, String(b.label).trim(), kind, status, kind === 'PAGE' ? path : null, String(b.icon || '').trim() || null,
      String(b.description || '').trim(), String(b.doc_ref || '').trim() || null, sort]);
  if (!r) return err('Kode menu sudah ada.');
  await logAuth(req, { username: code, method: 'ADMIN', event: 'MENU_CREATE', status: 'SUCCESS', reason: `oleh ${user.username}` });
  return json({ ok: true, code });
}, MENU);
