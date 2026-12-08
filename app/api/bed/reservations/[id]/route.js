import { bedRoute, json, err } from '@/lib/rwm-http';
import { confirmReservation, releaseReservation, allocate, reservationWardId, MENU } from '@/lib/rwm';

/* confirm  : ruangan menyatakan siap menerima (svc.bed.denah.ward) — hanya ruangan tujuan reservasi
   allocate : alokasi final & perpindahan lokasi (svc.bed.request.allocate, atau perawat ruangan tujuan)
   release  : lepas reservasi (alokasi, atau perawat ruangan tujuan) */
export const POST = bedRoute(async (req, { params, user, can, wards }) => {
  const { action, reason } = await req.json();
  if (!['confirm', 'allocate', 'release'].includes(action)) return err('Aksi tidak dikenal.');
  if (action === 'confirm' && !can(MENU.ward, 'write')) return err('Konfirmasi hanya oleh ruangan tujuan.', 403);
  const scope = await wards();
  if (!scope.all && !scope.ids.includes(await reservationWardId(params.id))) return err('Reservasi ini untuk ruangan lain — hanya perawat ruangan tujuan atau Admisi yang dapat memprosesnya.', 403, { code: 'WARD-SCOPE' });
  if (action === 'confirm') { await confirmReservation(params.id, user); return json({ ok: true }); }
  if (action === 'allocate') return json({ ok: true, ...(await allocate(params.id, user)) });
  await releaseReservation(params.id, reason, user); return json({ ok: true });
}, [MENU.allocate, MENU.ward]);
