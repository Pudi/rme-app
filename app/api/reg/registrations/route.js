import { regRoute, json } from '@/lib/reg-http';
import { q } from '@/lib/db';
import { todayJakarta } from '@/lib/registration';

// Daftar registrasi per tanggal (riwayat loket / IGD). channel boleh beberapa, dipisah koma (loket = admission_desk + kanal mandiri)
export const GET = regRoute(async req => {
  const sp = req.nextUrl.searchParams;
  const date = sp.get('date') || todayJakarta();
  const rows = await q(`SELECT r.registration_id, r.registration_number, r.registration_channel, r.visit_type, r.registration_status, r.temporary_identity,
      r.service_date::text AS service_date, r.created_at, c.name AS clinic_name, py.name AS payer_name, p.full_name, p.mrn, p.patient_status,
      p.gender_code, p.birth_date::text AS birth_date, p.verification_status, r.arrival_at, r.identity_verified_at, r.arrival_source, r.payer_code, r.temp_reason, r.notes,
      r.clinic_code, r.service_line, r.sep_number, r.sep_status, r.link_type, r.end_reason, r.parent_registration_id, py.payer_group, pr.registration_number AS parent_number, pc.name AS parent_clinic,
      (SELECT x.registration_number FROM reg.registration x WHERE x.parent_registration_id = r.registration_id AND x.link_type = 'switch_igd' LIMIT 1) AS switched_to,
      (SELECT display_masked FROM reg.patient_identifier i WHERE i.patient_id = p.patient_id AND i.identifier_type = 'TEMP' ORDER BY created_at DESC LIMIT 1) AS temp_id,
      e.encounter_id, e.triage_level, e.triage_at, tu.nama AS triage_by_nama,
      e.encounter_number, e.status AS encounter_status, qt.queue_number, qt.status AS queue_status, u.nama AS created_by_nama,
      (SELECT status FROM integ.satusehat_integration_log l WHERE l.local_resource_type = 'encounter' AND l.local_resource_id = e.encounter_id ORDER BY created_at DESC LIMIT 1) AS ss_status
    FROM reg.registration r JOIN reg.patient p ON p.patient_id = r.patient_id LEFT JOIN reg.clinic c ON c.code = r.clinic_code
    LEFT JOIN reg.payer py ON py.code = r.payer_code LEFT JOIN reg.encounter e ON e.registration_id = r.registration_id
    LEFT JOIN reg.queue_ticket qt ON qt.registration_id = r.registration_id LEFT JOIN users u ON u.id = r.created_by LEFT JOIN users tu ON tu.id = e.triage_by
    LEFT JOIN reg.registration pr ON pr.registration_id = r.parent_registration_id LEFT JOIN reg.clinic pc ON pc.code = pr.clinic_code
    WHERE r.service_date = $1::date AND (cardinality($2::text[]) = 0 OR r.registration_channel = ANY($2::text[])) AND ($3 = '' OR r.visit_type = $3)
    ORDER BY r.created_at DESC LIMIT 300`, [/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayJakarta(), (sp.get('channel') || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 6), sp.get('visit') || '']);
  return json({ date, rows });
});
