import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { hashPassword, userView, USER_SELECT } from '@/lib/auth';

export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const search = `%${(sp.get('q') || '').toLowerCase()}%`;
  const groupId = Number(sp.get('group_id')) || null;
  const rows = await q(`${USER_SELECT}
    WHERE ($1::int IS NULL OR u.group_id = $1)
      AND lower(u.username || ' ' || u.nama || ' ' || u.nip) LIKE $2
    ORDER BY u.nama`, [groupId, search]);
  return json(rows.map(userView));
}, 'master_user');

export const POST = authed(async req => {
  const { username = '', nama = '', nip = '', email = '', phone = '', group_id, password = '' } = await body(req);
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) return err('Username 3-30 karakter (huruf, angka, . _ -).');
  if (!String(nama).trim()) return err('Nama wajib diisi.');
  if (String(password).length < 8) return err('Password awal minimal 8 karakter.');
  if (!(await one('SELECT 1 FROM user_groups WHERE id = $1', [Number(group_id)]))) return err('Golongan tidak valid.');
  const r = await one(`INSERT INTO users (username, nama, nip, email, phone, group_id, password_hash, must_change)
    VALUES ($1,$2,$3,$4,$5,$6,$7,true) ON CONFLICT DO NOTHING RETURNING id`,
    [username, String(nama).trim(), String(nip), String(email), String(phone), Number(group_id), hashPassword(String(password))]);
  return r ? json({ ok: true, id: r.id }) : err('Username sudah dipakai.');
}, 'master_user');
