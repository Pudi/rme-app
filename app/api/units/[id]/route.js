import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { logAuth } from '@/lib/security';

export const PUT = authed(async (req, { user, params }) => {
  const u = await one('SELECT * FROM units WHERE id = $1', [Number(params.id)]);
  if (!u) return err('Unit tidak ditemukan.', 404);
  const b = await body(req);
  const nama = String(b.nama ?? u.nama).trim();
  if (!nama) return err('Nama unit wajib diisi.');
  const jenis = ['PELAYANAN', 'PENUNJANG', 'ADMINISTRASI', 'OPERASIONAL'].includes(b.jenis) ? b.jenis : u.jenis;
  const instalasi = b.instalasi === undefined ? u.instalasi : String(b.instalasi).trim().slice(0, 120);
  await q('UPDATE units SET nama=$2, jenis=$3, is_active=$4, instalasi=$5, updated_at=now() WHERE id=$1', [u.id, nama, jenis, b.is_active === undefined ? u.is_active : !!b.is_active, instalasi]);
  await logAuth(req, { username: u.kode, method: 'ADMIN', event: 'UNIT_UPDATE', status: 'SUCCESS', reason: `oleh ${user.username}` });
  return json({ ok: true });
}, 'master.services.units');
