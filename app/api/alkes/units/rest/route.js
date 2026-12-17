import { wlRoute, json, err } from '@/lib/wl-http';
import * as A from '@/lib/alkes';
import { testRest } from '@/lib/alkes-rest';
const body = async req => { try { return await req.json(); } catch { return {}; } };
/* REST client unit alat: uji koneksi / ambil data dari konfigurasi (draf form atau tersimpan). Memanggil jaringan keluar → hak ubah (write) wajib. */
export const POST = wlRoute(async (req, { user }) => {
  const b = await body(req);
  if (b.action === 'test') return json(await testRest(user, b));
  return err('Aksi tidak dikenal.');
}, [A.MENU_ALKES]);
