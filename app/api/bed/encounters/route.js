import { bedRoute, json } from '@/lib/rwm-http';
import { q } from '@/lib/db';
import { todayJakarta } from '@/lib/registration';
import { MENU } from '@/lib/rwm';

// Kunjungan aktif (IGD & rawat jalan, 2 hari terakhir) untuk diajukan permintaan bed / ditempatkan di IGD
export const GET = bedRoute(async req => {
  const s = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase();
  // ?id= mengambil satu kunjungan tertentu (mis. dari keputusan MRS) tanpa batas tanggal
  const id = req.nextUrl.searchParams.get('id');
  const uid = id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
  if (id && !uid) return json([]);
  return json(await q(`SELECT e.encounter_id, e.encounter_number, e.encounter_class, e.triage_level, e.status, r.payer_code, r.visit_type, r.created_at, c.name AS clinic_name,
      p.patient_id, p.full_name, p.mrn, p.gender_code, p.birth_date::text AS birth_date, p.patient_status,
      (SELECT display_masked FROM reg.patient_identifier i WHERE i.patient_id = p.patient_id AND i.identifier_type = 'TEMP' LIMIT 1) AS temp_id,
      (SELECT rq.status FROM rwm.bed_request rq WHERE rq.encounter_id = e.encounter_id AND rq.status IN ('submitted','reserved','confirmed') LIMIT 1) AS open_request,
      (SELECT bd.name || ' › ' || w.name || ' › Kamar ' || COALESCE(NULLIF(ro.name, ''), ro.code) || ' › Bed ' || b.label FROM rwm.assignment a JOIN rwm.bed b ON b.bed_id = a.bed_id JOIN rwm.room ro ON ro.room_id = b.room_id
        JOIN rwm.ward w ON w.ward_id = ro.ward_id JOIN rwm.floor f ON f.floor_id = w.floor_id JOIN rwm.building bd ON bd.building_id = f.building_id WHERE a.encounter_id = e.encounter_id AND a.status = 'active' LIMIT 1) AS location,
      (SELECT jsonb_build_object('id', u.id, 'nama', u.nama, 'group', g.nama) FROM wl.provider_assignment pa JOIN users u ON u.id = pa.user_id JOIN user_groups g ON g.id = u.group_id
        WHERE pa.encounter_id = e.encounter_id AND pa.assignment_role = 'PRIMARY_DPJP' AND pa.valid_to IS NULL LIMIT 1) AS dpjp
    FROM reg.encounter e JOIN reg.registration r ON r.registration_id = e.registration_id JOIN reg.patient p ON p.patient_id = e.patient_id LEFT JOIN reg.clinic c ON c.code = r.clinic_code
    WHERE r.registration_status <> 'cancelled' AND e.status NOT IN ('finished','cancelled')
      AND (CASE WHEN $3::uuid IS NULL THEN r.service_date >= $1::date - 1 ELSE e.encounter_id = $3::uuid END)
      AND ($2::text = '' OR lower(p.full_name || ' ' || COALESCE(p.mrn, '') || ' ' || e.encounter_number) LIKE '%' || $2::text || '%')
    ORDER BY (e.encounter_class = 'EMER') DESC, COALESCE(e.triage_level, 9), r.created_at DESC LIMIT 40`, [todayJakarta(), s, uid]));
}, [MENU.request, MENU.ward, MENU.allocate]);
