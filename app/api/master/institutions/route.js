import { authed, body, json, err } from '@/lib/http';
import { one } from '@/lib/db';

// Master institusi pendidikan (extensible, mis. selain UWK Surabaya)
export const POST = authed(async req => {
  const { kode = '', nama = '' } = await body(req);
  const k = String(kode).trim().toUpperCase();
  if (!/^[A-Z0-9_]{2,15}$/.test(k) || !String(nama).trim()) return err('Kode (2-15 huruf/angka) dan nama wajib diisi.');
  const r = await one(`INSERT INTO institutions (kode, nama) VALUES ($1, $2) ON CONFLICT (kode) DO NOTHING RETURNING id`, [k, String(nama).trim()]);
  return r ? json({ ok: true, id: r.id }) : err('Kode institusi sudah ada.');
}, 'master.iam.ppds');
