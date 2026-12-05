import { bedRoute, json, err } from '@/lib/rwm-http';
import { confirmReservation, releaseReservation, allocate, MENU } from '@/lib/rwm';

/* confirm  : ruangan menyatakan siap menerima (svc.bed.denah.ward)
   allocate : alokasi final & perpindahan lokasi (svc.bed.request.allocate atau ruangan)
   release  : lepas reservasi (alokasi/ruangan) */
export const POST = bedRoute(async (req, { params, user, can }) => {
  const { action, reason } = await req.json();
  if (action === 'confirm') { if (!can(MENU.ward, 'write')) return err('Konfirmasi hanya oleh ruangan tujuan.', 403); await confirmReservation(params.id, user); return json({ ok: true }); }
  if (action === 'allocate') return json({ ok: true, ...(await allocate(params.id, user)) });
  if (action === 'release') { await releaseReservation(params.id, reason, user); return json({ ok: true }); }
  return err('Aksi tidak dikenal.');
}, [MENU.allocate, MENU.ward]);
