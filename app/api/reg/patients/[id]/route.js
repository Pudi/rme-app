import { regRoute, json, err, STAFF_MENUS } from '@/lib/reg-http';
import { patientSummary, patientHistory, updatePatient, audit } from '@/lib/registration';
import { q } from '@/lib/db';

export const GET = regRoute(async (req, { user, params }) => {
  const p = await patientSummary(params.id);
  if (!p) return err('Pasien tidak ditemukan.', 404);
  const [history, identifiers, merges] = await Promise.all([
    patientHistory(p.patient_id),
    q(`SELECT identifier_type, display_masked, verification_status, source_system, is_active, valid_from, valid_to FROM reg.patient_identifier WHERE patient_id = $1 ORDER BY is_active DESC, created_at`, [p.patient_id]),
    q(`SELECT h.*, u.nama AS approved_by_nama, s.full_name AS survivor_name, s.mrn AS survivor_mrn, m.full_name AS merged_name
       FROM reg.patient_merge_history h JOIN users u ON u.id = h.approved_by JOIN reg.patient s ON s.patient_id = h.survivor_patient_id JOIN reg.patient m ON m.patient_id = h.merged_patient_id
       WHERE h.survivor_patient_id = $1 OR h.merged_patient_id = $1 ORDER BY merged_at DESC`, [p.patient_id]),
  ]);
  await audit(user.id, 'PATIENT_VIEW', { patientId: p.patient_id, resourceType: 'patient', resourceId: p.patient_id });
  return json({ ...p, history, identifiers, merges });
}, [...STAFF_MENUS, 'svc.pendaftaran.antrean']);

export const PUT = regRoute(async (req, { user, params }) => {
  await updatePatient(params.id, await req.json(), user);
  return json({ ok: true, patient: await patientSummary(params.id) });
}, ['svc.pendaftaran.loket', 'svc.pendaftaran.pasien']);
