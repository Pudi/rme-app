import { regRoute, json } from '@/lib/reg-http';
import { q } from '@/lib/db';
import { todayJakarta } from '@/lib/registration';
import { piiConfigured } from '@/lib/pii';
import { ssConfig } from '@/lib/satusehat';
import { vclaimConfig } from '@/lib/vclaim';

// Master pendaftaran (poli, penjamin) + status konfigurasi
export const GET = regRoute(async () => {
  const [clinics, payers] = await Promise.all([
    q('SELECT code, name, queue_prefix, location_code, service_type, service_line FROM reg.clinic WHERE is_active ORDER BY sort_order, name'),
    q('SELECT code, name, needs_referral, payer_group FROM reg.payer WHERE is_active ORDER BY sort_order, name'),
  ]);
  const ss = ssConfig();
  return json({ clinics, payers, today: todayJakarta(), pii_configured: piiConfigured(), satusehat: { configured: ss.configured, env: ss.env },
    devices: { ocr: true, biometric: false }, vclaim: { configured: vclaimConfig().configured, env: vclaimConfig().env } });
});
