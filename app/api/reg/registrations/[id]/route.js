import { regRoute, json, err } from '@/lib/reg-http';
import { q, tx } from '@/lib/db';
import { registrationDetail, audit } from '@/lib/registration';

export const GET = regRoute(async (req, { params }) => {
  const r = await registrationDetail(params.id);
  return r ? json(r) : err('Registrasi tidak ditemukan.', 404);
});

// Batalkan registrasi (bukan hapus): status cancelled, encounter cancelled, antrean dibatalkan
export const POST = regRoute(async (req, { user, params }) => {
  const { action, reason } = await req.json();
  if (action !== 'cancel') return err('Aksi tidak dikenal.');
  if (String(reason || '').trim().length < 5) return err('Alasan pembatalan wajib diisi (min. 5 karakter).');
  const r = await registrationDetail(params.id);
  if (!r) return err('Registrasi tidak ditemukan.', 404);
  if (r.registration_status === 'cancelled') return err('Registrasi sudah dibatalkan.', 409);
  if (['in-progress', 'finished'].includes(r.encounter_status)) return err('Pelayanan sudah berjalan; pembatalan tidak dapat dilakukan dari pendaftaran.', 409);
  await tx([
    [`UPDATE reg.registration SET registration_status = 'cancelled', cancelled_at = now(), cancel_reason = $2 WHERE registration_id = $1`, [r.registration_id, String(reason).trim().slice(0, 300)]],
    [`UPDATE reg.encounter SET status = 'cancelled' WHERE registration_id = $1`, [r.registration_id]],
    [`UPDATE reg.queue_ticket SET status = 'cancelled' WHERE registration_id = $1 AND status IN ('waiting','called')`, [r.registration_id]],
    [`UPDATE integ.satusehat_integration_log SET status = 'failed', last_error_code = 'CANCELLED', last_error_message = 'Registrasi dibatalkan sebelum dikirim.'
      WHERE local_resource_type = 'encounter' AND local_resource_id = $1 AND status IN ('queued','retry')`, [r.encounter_id]],
  ]);
  await audit(user.id, 'REGISTRATION_CANCEL', { patientId: r.patient_id, resourceType: 'registration', resourceId: r.registration_id, detail: { registration: r.registration_number } });
  return json({ ok: true });
}, ['svc.pendaftaran.loket', 'svc.pendaftaran.igd']);
