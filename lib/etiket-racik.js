/* Etiket obat racik (fungsi murni tanpa impor, agar dapat diuji otomatis). Dipakai lib/etiket.js. */

/* v0.98: obat racik (beberapa baris berbagi racik_no) dicetak SATU etiket per racikan: "Racikan 1 (puyer): A + B", jumlah = sediaan (bungkus/kapsul/pot).
   v0.99: sirup racik → jumlah = volume botol (mL), "KOCOK DAHULU", catatan pembawa (racik_note) di baris bawah; aturan pakai tanpa satuan obat (sendok takar).
   Satu etiket dibuat bila salah satu komponennya dipilih; komponen yang tidak diberikan farmasi dilewati. */
const RACIK_UNIT = { puyer: 'bungkus', kapsul: 'kapsul', salep: 'pot', sirup: 'mL' };
export function labelItems(all, ids) {
  const sel = Array.isArray(ids) ? all.filter(i => ids.includes(i.id)) : all;
  const out = []; const seen = new Set();
  for (const i of sel) {
    const no = Number(i.racik_no);
    if (!(no > 0)) { out.push(i); continue; }
    if (seen.has(no)) continue;
    seen.add(no);
    const g = all.filter(x => Number(x.racik_no) === no && !x.excluded);
    out.push({ ...i, id: `racik-${no}`, name: `Racikan ${no} (${i.racik_form || 'racik'}): ${g.map(x => x.name).join(' + ')}`, qty: Number(i.racik_qty) || i.qty, unit: RACIK_UNIT[i.racik_form] || i.unit,
      drug_form: i.racik_form === 'salep' ? 'salep' : i.racik_form === 'sirup' ? 'sirup' : 'puyer', route: i.racik_form === 'salep' ? 'topikal' : i.route, high_alert: g.some(x => x.high_alert), racik: true, batches: [],
      ...(i.racik_form === 'sirup' ? { signa_unit: '', note: [i.racik_note ? `ad ${Number(i.racik_qty)} mL ${i.racik_note}` : `ad ${Number(i.racik_qty)} mL`, i.note].filter(Boolean).join(' · ') } : {}) });
  }
  return out;
}
