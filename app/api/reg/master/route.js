import { regRoute, json } from '@/lib/reg-http';
import { q } from '@/lib/db';
import { todayJakarta } from '@/lib/registration';
import { piiConfigured } from '@/lib/pii';
import { ssConfig } from '@/lib/satusehat';

// Master pendaftaran (poli, penjamin) + status konfigurasi
export const GET = regRoute(async () => {
  const [clinics, payers] = await Promise.all([
    q('SELECT code, name, queue_prefix, location_code, service_type FROM reg.clinic WHERE is_active ORDER BY sort_order, name'),
    q('SELECT code, name, needs_referral FROM reg.payer WHERE is_active ORDER BY sort_order, name'),
  ]);
  const ss = ssConfig();
  return json({ clinics, payers, today: todayJakarta(), pii_configured: piiConfigured(), satusehat: { configured: ss.configured, env: ss.env },
    devices: { ocr: false, biometric: false } });
});
