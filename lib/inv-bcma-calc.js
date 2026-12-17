/* BCMA — logika murni pencocokan hasil pindai (v0.107.0), tanpa DB agar dapat diuji. Dipakai lib/inv-bcma.js. */
import { rm7 } from './mrn.js';
export const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/* Bandingkan hasil pindai dengan item. info = baris ITEM_SQL; scanned = { patient, label: { number, seq, error }, labelOwner, labelItem, batches } */
export function evaluateScan(info, scanned) {
  const problems = [];
  const add = (code, level, msg) => problems.push({ code, level, msg });
  const p = norm(scanned.patient);
  const ids = [norm(info.encounter_number), norm(info.mrn), norm(rm7(info.mrn))].filter(Boolean);
  let pasien = false, obat = false;
  if (!p) add('BCMA-NOPAT', 'block', 'Gelang pasien belum dipindai.');
  else if (ids.includes(p)) pasien = true;
  else add('BCMA-PATIENT', 'block', 'Gelang yang dipindai BUKAN milik pasien ini — hentikan, periksa identitas pasien.');
  const l = scanned.label || {};
  if (!scanned.labelRaw) add('BCMA-NODRUG', 'block', 'Etiket obat belum dipindai.');
  else if (l.error) add('BCMA-LABEL', 'block', l.error === 'checksum' ? 'Kode etiket rusak/terbaca salah — pindai ulang.' : 'Kode bukan etiket obat farmasi RS ini.');
  else if (l.number !== info.rx_number) {
    if (scanned.labelOwner && scanned.labelOwner !== info.patient_id) add('BCMA-OTHERPT', 'block', 'Etiket obat ini milik PASIEN LAIN.');
    else add('BCMA-RX', 'block', `Etiket berasal dari resep ${l.number}, bukan resep yang sedang diberikan (${info.rx_number}).`);
  } else {
    const same = info.racik_no != null ? scanned.labelItem?.racik_no === info.racik_no : Number(l.seq) === Number(info.seq);
    if (!same) add('BCMA-ITEM', 'block', `Etiket ini untuk obat lain${scanned.labelItem?.name ? ` (${scanned.labelItem.name})` : ''}, bukan ${info.name}.`);
    else obat = true;
  }
  for (const b of scanned.batches || []) {
    if (b.expired) add('BCMA-ED', 'block', `Batch ${b.batch_no} sudah kedaluwarsa (${b.expiry}) — jangan diberikan.`);
    if (b.recall) add('BCMA-RECALL', 'block', `Batch ${b.batch_no} sedang DITARIK (recall) — jangan diberikan, hubungi farmasi.`);
  }
  if (obat && !(scanned.batches || []).length) add('BCMA-NOBATCH', 'info', 'Batch obat tidak tercatat (mode stok belum dipakai) — ED/recall tidak dapat diperiksa otomatis.');
  return { ok: !problems.some(x => x.level === 'block'), checks: { pasien, obat }, problems };
}

