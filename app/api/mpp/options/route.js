import { mppRoute, json } from '@/lib/mpp-http';
import { q } from '@/lib/db';
import { CASE_STATUS, CLAIM_STATUS, DISCHARGE_STATUS, DISCHARGE_NEEDS, TRANSITIONS } from '@/lib/mpp';

/* Referensi form MPP: PIC (user aktif), unit, kategori hambatan, kriteria manual, status. */
export const GET = mppRoute(async () => {
  const [users, units, barriers, criteria] = await Promise.all([
    q(`SELECT u.id, u.nama, g.nama AS group_nama FROM users u LEFT JOIN user_groups g ON g.id = u.group_id WHERE u.active ORDER BY u.nama LIMIT 2000`),
    q(`SELECT id, kode, nama FROM units WHERE is_active ORDER BY nama`),
    q(`SELECT code, label, owner_hint, is_discharge FROM mpp.barrier_category WHERE is_active ORDER BY sort, code`),
    q(`SELECT code, label, domain, kind, weight, description FROM mpp.screening_criterion WHERE is_active ORDER BY sort, code`),
  ]);
  return json({ users, units, barriers, criteria, case_status: CASE_STATUS, claim_status: CLAIM_STATUS, discharge_status: DISCHARGE_STATUS, needs: DISCHARGE_NEEDS, transitions: TRANSITIONS });
});
