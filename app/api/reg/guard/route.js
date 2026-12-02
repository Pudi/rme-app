import { regRoute, json, err } from '@/lib/reg-http';
import { one } from '@/lib/db';
import { evaluateGuard } from '@/lib/jkn-guard';
import { audit, revealIdentifier, todayJakarta } from '@/lib/registration';
import { vclaimConfig } from '@/lib/vclaim';


/* Cek langsung proteksi klaim JKN & readmisi untuk form kunjungan (dipanggil saat isian berubah).
   Aturan yang sama ditegakkan lagi di server saat simpan. online=1 → cek kepesertaan ke V-Claim (bila aktif). */
export const POST = regRoute(async (req, { user }) => {
  const b = await req.json().catch(() => ({}));
  const visitType = b.channel === 'igd_desk' ? 'emergency' : ['outpatient', 'control'].includes(b.visit_type) ? b.visit_type : 'outpatient';
  const [clinic, payer] = await Promise.all([
    one('SELECT * FROM reg.clinic WHERE code = $1 AND is_active', [b.channel === 'igd_desk' ? 'IGD' : b.clinic_code || '']),
    one('SELECT * FROM reg.payer WHERE code = $1 AND is_active', [b.payer_code || 'UMUM']),
  ]);
  if (!clinic || !payer) return json({ checks: [], blocked: false, needAck: [] });
  const pid = /^[0-9a-f-]{36}$/i.test(b.patient_id || '') ? b.patient_id : null;
  const jkn = payer.payer_group === 'jkn';
  const online = jkn && b.online && vclaimConfig().configured && pid;
  const r = await evaluateGuard({
    patientId: pid, clinic, payer, serviceDate: /^\d{4}-\d{2}-\d{2}$/.test(b.service_date || '') ? b.service_date : todayJakarta(), visitType,
    referral: String(b.referral_number || '').trim(), referralDate: /^\d{4}-\d{2}-\d{2}$/.test(b.referral_date || '') ? b.referral_date : null,
    skdp: String(b.skdp_number || '').trim().toUpperCase(), parentId: b.parent_registration_id || null, linkType: b.link_type || null,
    bpjsCard: b.bpjs || null, bpjsCardValue: online ? await revealIdentifier(pid, 'BPJS') : null,
  }, { online });
  if (online) await audit(user.id, 'BPJS_ELIGIBILITY_CHECK', { patientId: pid, resourceType: 'patient', resourceId: pid });
  return json(r);
}, ['svc.pendaftaran.loket', 'svc.pendaftaran.igd']);
export const GET = () => err('Gunakan POST.', 405);
