import { regRoute, json, err } from '@/lib/reg-http';
import { register, registrationDetail, CHANNEL_MENU, verifyKioskToken } from '@/lib/registration';

/* Buat registrasi (+ pasien baru / identitas sementara IGD) dalam satu transaksi lokal.
   Hak tulis sesuai kanal: loket → Loket Admisi, igd_desk → IGD, kiosk → Pendaftaran Mandiri. */
export const POST = regRoute(async (req, { user, can }) => {
  const b = await req.json();
  const menu = CHANNEL_MENU[b.channel];
  if (!menu) return err('Kanal pendaftaran tidak dikenal.');
  if (!can(menu, 'write')) return err('Tidak memiliki hak menulis untuk kanal pendaftaran ini.', 403, { code: 'ACC-403' });
  if (b.channel === 'kiosk' && b.patient_id && !verifyKioskToken(b.kiosk_token, b.patient_id)) return err('Sesi identifikasi kiosk berakhir. Ulangi identifikasi pasien.', 400, { code: 'KIOSK_EXPIRED' });
  const r = await register(b, user);
  return json({ ok: true, ...r, detail: await registrationDetail(r.registration_id) });
}, ['svc.pendaftaran.loket', 'svc.pendaftaran.igd', 'svc.pendaftaran.mandiri']);
