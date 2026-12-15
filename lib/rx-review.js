/* Telaah resep oleh apoteker (alur TRES, v0.91.1) — logika murni tanpa DB, dipakai Pharmacy.js (klien) dan uji otomatis.
   Tujuan: tombol "Validasi" tidak pernah diam. Setiap hal yang menghalangi validasi dikembalikan sebagai daftar
   masalah yang dapat ditunjukkan langsung di samping kolom yang perlu diisi. */
import { allergyAlerts } from './allergy-match.js';

export const REVIEW_CHECKS = ['administratif', 'farmasetik', 'klinis'];
export const MIN_REASON = 5;

/* "10", "1,5", " 2.5 " → angka; selain itu NaN */
export const parseQty = v => { const s = String(v ?? '').trim().replace(',', '.'); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; };

/* Peringatan alergi untuk satu obat (nama + ATC) terhadap daftar alergi pasien → alert pertama atau null */
export function drugAllergy(drug, allergies = []) {
  if (!drug?.name) return null;
  return allergyAlerts([{ idx: 0, name: drug.name, atc: drug.atc_code || drug.atc || null }], allergies || [])[0] || null;
}

/* items: item resep dari antrean farmasi · edit: { [item_id]: { drug, qty, signa, excluded, reason, allergy_ack: id obat yang dikonfirmasi } }
   → { changes, issues } — changes dikirim ke server; issues: [{ item_id, field, msg }] */
export function reviewChanges(items = [], edit = {}, allergies = []) {
  const changes = [], issues = [];
  for (const i of items) {
    const e = edit[i.id]; if (!e) continue;
    const c = { item_id: i.id, reason: String(e.reason || '').trim() };
    let qtyBad = false;
    if (e.drug && e.drug.id !== i.drug_id) c.drug_id = e.drug.id;
    if (e.qty !== undefined && String(e.qty).trim() !== '') {
      const n = parseQty(e.qty);
      if (!(n > 0) || n > 1000) qtyBad = true;
      else if (n !== Number(i.qty)) c.qty = n;
    }
    if (e.signa !== undefined && String(e.signa).trim() && String(e.signa).trim() !== (i.signa || '')) c.signa = String(e.signa).trim();
    if (e.excluded !== undefined && !!e.excluded !== !!i.excluded) c.excluded = !!e.excluded;
    const changed = Object.keys(c).length > 2;
    const label = e.drug?.name || i.name;
    if (qtyBad) issues.push({ item_id: i.id, field: 'qty', msg: `Jumlah ${label} harus angka lebih dari 0 (maks. 1000).` });
    if (!changed) continue;
    if (c.drug_id) {
      const al = drugAllergy(e.drug, allergies);
      if (al?.level === 'danger') {
        // konfirmasi hanya berlaku untuk obat pengganti yang sedang dipilih (berisi id obat itu), bukan pilihan sebelumnya
        if (e.allergy_ack && e.allergy_ack === e.drug.id) c.allergy_ack = true;
        else issues.push({ item_id: i.id, field: 'allergy', msg: `${e.drug.name} bersinggungan dengan alergi pasien — konfirmasi penilaian klinis atau pilih obat lain.` });
      }
    }
    if (c.reason.length < MIN_REASON) issues.push({ item_id: i.id, field: 'reason', msg: `Isi alasan perubahan ${i.name} (min. ${MIN_REASON} karakter) — dikirim ke dokter penulis resep.` });
    changes.push(c);
  }
  return { changes, issues };
}

/* Semua penghalang validasi, berurutan sesuai letaknya di layar → [{ item_id?, field, msg }] (kosong = boleh validasi) */
export function reviewBlockers({ items = [], checks = {}, changes = [], issues = [] }) {
  const out = [...issues];
  const allOut = changes.length > 0 && items.every(i => (changes.find(c => c.item_id === i.id)?.excluded ?? !!i.excluded));
  if (allOut) out.push({ field: 'excluded', msg: 'Semua obat ditandai tidak diberikan — gunakan "Kembalikan ke dokter".' });
  const n = REVIEW_CHECKS.filter(k => checks[k]).length;
  if (n < REVIEW_CHECKS.length) out.push({ field: 'checks', msg: `Centang telaah administratif, farmasetik, dan klinis (${n}/${REVIEW_CHECKS.length}).` });
  return out;
}
