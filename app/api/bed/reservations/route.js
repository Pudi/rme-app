import { bedRoute, json, err } from '@/lib/rwm-http';
import { reserve, confirmReservation, allocate, bedWardId, MENU } from '@/lib/rwm';

/* Reservasi ber-TTL (atomik; bentrok = 409). Memilih selain rekomendasi teratas = override beralasan.
   - Petugas alokasi (Admisi/koordinator bed): semua ruangan, alur reservasi → konfirmasi ruangan → alokasi.
   - Perawat ruangan tujuan: "Terima pasien" (accept) — hanya bed di ruangan unit kerjanya; reservasi,
     konfirmasi kesiapan, dan alokasi dijalankan berurutan sehingga pasien langsung tampil di worklist ruangan. */
export const POST = bedRoute(async (req, { user, can, wards }) => {
  const b = await req.json();
  const alloc = can(MENU.allocate, 'write');
  const ward = can(MENU.ward, 'write');
  const scope = await wards();
  if (!alloc || b.accept) {
    if (!ward && !alloc) return err('Anda tidak memiliki kewenangan untuk aksi ini.', 403, { code: 'ACC-403' });
    if (!scope.all && !scope.ids.includes(await bedWardId(b.bed_id))) return err('Bed ini bukan di ruangan unit kerja Anda. Hubungi Admisi/koordinator bed, atau periksa Penempatan unit di Master User.', 403, { code: 'WARD-SCOPE' });
  }
  const r = await reserve(b, user);
  if (!b.accept) return json({ ok: true, ...r });
  await confirmReservation(r.reservation_id, user);
  return json({ ok: true, ...r, ...(await allocate(r.reservation_id, user)), accepted: true });
}, [MENU.allocate, MENU.ward]);
