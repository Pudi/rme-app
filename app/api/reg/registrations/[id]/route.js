import { regRoute, json, err } from '@/lib/reg-http';
import { q, tx } from '@/lib/db';
import { registrationDetail, audit, todayJakarta } from '@/lib/registration';
import { createControlLetter, lettersOf, recordSep, switchToIgd } from '@/lib/admission';

export const GET = regRoute(async (req, { params }) => {
  const r = await registrationDetail(params.id);
  return r ? json({ ...r, letters: await lettersOf(r.registration_id) }) : err('Registrasi tidak ditemukan.', 404);
});

// Batalkan registrasi (bukan hapus): status cancelled, encounter cancelled, antrean dibatalkan
export const POST = regRoute(async (req, { user, params, can }) => {
  const body = await req.json();
  const { action, reason, level } = body;
  if (action === 'switch_igd') return json({ ok: true, ...(await switchToIgd(params.id, body, user)) });
  if (action === 'sep') return json({ ok: true, ...(await recordSep(params.id, body, user)) });
  if (action === 'skdp') return json({ ok: true, ...(await createControlLetter(params.id, body, user)) });
  if (action === 'triage') {
    // Triase IGD (ESI 1–5): hanya kunjungan IGD aktif
    const lv = Number(level);
    if (![1, 2, 3, 4, 5].includes(lv)) return err('Pilih level triase 1–5.');
    const r = await registrationDetail(params.id);
    if (!r || r.visit_type !== 'emergency') return err('Kunjungan IGD tidak ditemukan.', 404);
    if (r.registration_status === 'cancelled') return err('Kunjungan sudah dibatalkan.', 409);
    await q(`UPDATE reg.encounter SET triage_level = $2, triage_at = now(), triage_by = $3 WHERE encounter_id = $1`, [r.encounter_id, lv, user.id]);
    await audit(user.id, 'TRIAGE_SET', { patientId: r.patient_id, resourceType: 'encounter', resourceId: r.encounter_id, detail: { from: r.triage_level ?? null, to: lv } });
    return json({ ok: true });
  }
  if (action === 'checkin') {
    // Pendaftaran mandiri (kiosk/web/mobile): pasien datang ke loket → verifikasi identitas dengan dokumen asli & tandai hadir
    if (!can('svc.pendaftaran.loket', 'write')) return err('Check-in pendaftaran mandiri hanya oleh petugas Loket Admisi.', 403, { code: 'ACC-403' });
    if (body.identity_verified !== true) return err('Konfirmasi identitas telah dicocokkan dengan dokumen asli (KTP/KK/kartu).', 400, { field: 'identity_verified' });
    const r = await registrationDetail(params.id);
    if (!r) return err('Registrasi tidak ditemukan.', 404);
    if (r.registration_status === 'cancelled') return err('Registrasi sudah dibatalkan.', 409);
    if (r.service_date !== todayJakarta()) return err(`Check-in hanya pada tanggal layanan (${r.service_date}).`, 409, { code: 'CHECKIN_DATE' });
    await tx([
      [`UPDATE reg.patient SET verification_status = 'verified', updated_at = now(), updated_by = $2 WHERE patient_id = $1 AND verification_status NOT IN ('verified', 'needs_review')`, [r.patient_id, user.id]],
      [`UPDATE reg.patient_identifier SET verification_status = 'verified' WHERE patient_id = $1 AND identifier_type = 'NIK' AND verification_status IN ('pending','unverified')`, [r.patient_id]],
      [`UPDATE reg.registration SET arrival_at = COALESCE(arrival_at, now()), identity_verified_by = COALESCE(identity_verified_by, $2), identity_verified_at = COALESCE(identity_verified_at, now()) WHERE registration_id = $1`, [r.registration_id, user.id]],
      [`UPDATE reg.encounter SET status = 'arrived', period_start = COALESCE(period_start, now()) WHERE registration_id = $1 AND status = 'planned'`, [r.registration_id]],
    ]);
    await audit(user.id, 'REGISTRATION_CHECKIN', { patientId: r.patient_id, resourceType: 'registration', resourceId: r.registration_id, channel: r.registration_channel, detail: { registration: r.registration_number } });
    return json({ ok: true });
  }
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
