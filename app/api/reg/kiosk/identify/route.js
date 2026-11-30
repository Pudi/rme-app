import { regRoute, json, err } from '@/lib/reg-http';
import { kioskIdentify, audit } from '@/lib/registration';

// Kiosk: NIK/No.RM + tanggal lahir → data tersamarkan + token pendaftaran 10 menit
export const POST = regRoute(async (req, { user }) => {
  const r = await kioskIdentify(await req.json());
  await audit(user.id, 'KIOSK_IDENTIFY', { patientId: r?.patient_id || null, resourceType: 'patient', outcome: r ? 'success' : 'not_found', channel: 'kiosk' });
  if (!r) return err('Data tidak ditemukan atau tanggal lahir tidak sesuai. Silakan ke loket pendaftaran bila perlu bantuan.', 404, { code: 'NOT_FOUND' });
  return json(r);
}, ['svc.pendaftaran.mandiri']);
