/* Status meninggal pasien (v0.81.3) — dipakai Status Pasien (EHR) dan Selesaikan IGD (worklist).
   Disposisi "Meninggal" menandai master pasien (reg.patient.deceased) sehingga pendaftaran baru diblokir,
   dan wajib mencatat waktu serta sebab kematian. Pembatalan disposisi mengembalikan tanda HANYA bila tanda itu
   berasal dari episode yang sama. Modul murni (tanpa DB) agar bisa diuji. */

/* b: { death_at, death_cause } → { at: Date, cause } atau { error, field } */
export function deathInput(b = {}, now = new Date()) {
  const raw = String(b.death_at ?? '').trim();
  const at = raw ? new Date(raw) : null;
  if (!at || Number.isNaN(at.getTime())) return { error: 'Isi waktu kematian.', field: 'death_at' };
  if (at.getTime() > now.getTime() + 5 * 60000) return { error: 'Waktu kematian tidak boleh di masa depan.', field: 'death_at' };
  if (now.getTime() - at.getTime() > 7 * 864e5) return { error: 'Waktu kematian lebih dari 7 hari lalu. Koreksi melalui Rekam Medis.', field: 'death_at' };
  const cause = String(b.death_cause ?? '').trim().replace(/\s+/g, ' ').slice(0, 500);
  if (cause.length < 3) return { error: 'Isi sebab kematian (sebab langsung).', field: 'death_cause' };
  return { at, cause };
}

export const markDeceasedQ = (patientId, encounterId, { at, cause }, userId) => [`UPDATE reg.patient SET deceased = true, deceased_at = $3, deceased_cause = $4, deceased_encounter_id = $2,
    updated_at = now(), updated_by = $5 WHERE patient_id = $1`, [patientId, encounterId, at.toISOString(), cause, userId]];

export const unmarkDeceasedQ = (patientId, encounterId, userId) => [`UPDATE reg.patient SET deceased = false, deceased_at = NULL, deceased_cause = NULL, deceased_encounter_id = NULL,
    updated_at = now(), updated_by = $3 WHERE patient_id = $1 AND deceased_encounter_id = $2`, [patientId, encounterId, userId]];
