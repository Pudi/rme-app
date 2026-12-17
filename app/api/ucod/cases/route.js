import { wlRoute, json } from '@/lib/wl-http';
import { listCases, MENU_UC } from '@/lib/ucod';

/* Daftar pasien meninggal + status sertifikat & pengodean penyebab dasar (UCoD). Filter: f = belum|draf|terbit|review|final, s = cari, from/to = tanggal kematian */
export const GET = wlRoute(async (req, { user }) => {
  const s = new URL(req.url).searchParams;
  return json(await listCases(user, { f: s.get('f') || '', s: s.get('s') || '', from: s.get('from') || '', to: s.get('to') || '', page: s.get('page') || 1 }));
}, [MENU_UC.read]);
