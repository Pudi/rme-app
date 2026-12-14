'use client';
import { api } from '@/lib/client';

/* Simpan diagnosa ICD-10 (v0.82.0). Bila server menemukan ketidaksesuaian kode dengan jenis kelamin/usia (CWS-DX-EDIT),
   PPA diminta mengonfirmasi dengan alasan; tanpa alasan, penyimpanan dibatalkan. */
export async function postDiagnosis(encounterId, body) {
  try { return await api(`/api/cws/encounters/${encounterId}/diagnoses`, 'POST', body); }
  catch (e) {
    if (e.code !== 'CWS-DX-EDIT') throw e;
    const reason = window.prompt(`${e.message}\n\nAlasan klinis (min. 10 karakter):`);
    if (!reason || reason.trim().length < 10) throw new Error('Diagnosa tidak disimpan: konfirmasi alasan dibatalkan atau kurang dari 10 karakter.');
    return api(`/api/cws/encounters/${encounterId}/diagnoses`, 'POST', { ...body, confirm_edit: true, edit_reason: reason.trim() });
  }
}
