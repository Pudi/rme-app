import { regRoute, json } from '@/lib/reg-http';
import { q } from '@/lib/db';
import { todayJakarta } from '@/lib/registration';

// Worklist antrean per tanggal & poli
export const GET = regRoute(async req => {
  const sp = req.nextUrl.searchParams;
  const date = sp.get('date') || todayJakarta();
  const clinic = sp.get('clinic') || '';
  const rows = await q(`SELECT qt.queue_id, qt.queue_number, qt.queue_sequence, qt.status, qt.issued_at, qt.called_at, qt.completed_at, qt.service_point_code,
      c.name AS clinic_name, r.registration_id, r.registration_number, r.registration_channel, r.payer_code, p.full_name, p.mrn, e.encounter_number, e.status AS encounter_status
    FROM reg.queue_ticket qt JOIN reg.registration r ON r.registration_id = qt.registration_id JOIN reg.patient p ON p.patient_id = r.patient_id
    LEFT JOIN reg.clinic c ON c.code = qt.service_point_code LEFT JOIN reg.encounter e ON e.encounter_id = qt.encounter_id
    WHERE qt.queue_date = $1::date AND ($2 = '' OR qt.service_point_code = $2)
    ORDER BY qt.service_point_code, qt.queue_sequence`, [date, clinic]);
  const stats = rows.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
  return json({ date, rows, stats });
}, ['svc.pendaftaran.mandiri.antrean', 'svc.pendaftaran.loket']);
