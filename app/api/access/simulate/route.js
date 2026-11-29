import { authed, body, json, err } from '@/lib/http';
import { loadUser } from '@/lib/auth';
import { getAccess } from '@/lib/access';

/* Simulator akses: hitung hak efektif user untuk konteks tertentu (metode login, waktu, IP)
   beserta alasan keputusan — untuk menguji kebijakan ABAC sebelum/ sesudah diaktifkan. */
export const POST = authed(async req => {
  const { user_id, method = 'PASSWORD', ip = '', datetime } = await body(req);
  const u = await loadUser(Number(user_id));
  if (!u) return err('User tidak ditemukan.', 404);
  const now = datetime ? new Date(`${datetime}:00+07:00`) : new Date();
  if (Number.isNaN(now.getTime())) return err('Waktu tidak valid.');
  const access = await getAccess(u, { method, ip, now });
  return json({ user: { id: u.id, nama: u.nama, group_nama: u.group_nama }, attrs: access.attrs, effective: access.perms });
}, { menu: 'master.iam.policies', action: 'read' });
