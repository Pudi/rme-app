/* Perangkai kalimat asuhan keperawatan (v0.78) — dipakai SOAP (P perawat) & SIMKEP.
   Mengacu pada master askep: ekspektasi & arah indikator SLKI, jenis aktivitas SIKI, etiologi/gejala/faktor risiko SDKI.
   Contoh luaran : "Setelah dilakukan intervensi keperawatan selama 3 x 24 jam, maka Tingkat Nyeri menurun dengan kriteria hasil:
                    keluhan nyeri menurun, meringis menurun, dan frekuensi nadi membaik."
   Contoh intervensi: "Manajemen Nyeri (I.08238), meliputi observasi: identifikasi skala nyeri dan monitor efek samping analgetik;
                    terapeutik: …; edukasi: …; kolaborasi: …." */
const TYPE_ORDER = ['observasi', 'terapeutik', 'edukasi', 'kolaborasi'];
const clean = s => String(s || '').replace(/\s+/g, ' ').trim().replace(/[.;,\s]+$/, '');
/* huruf pertama kecil, kecuali akronim (mis. "TTV", "ADL", "SpO2") */
export const lcFirst = s => { const t = clean(s); const w = t.split(' ')[0] || ''; if (w.length > 1 && (w === w.toUpperCase() || /[A-Z]/.test(w.slice(1)))) return t; return t.charAt(0).toLowerCase() + t.slice(1); };
const ucFirst = s => { const t = clean(s); return t.charAt(0).toUpperCase() + t.slice(1); };
export const listJoin = (arr, sep = ', ', last = ' dan ') => { const a = arr.filter(Boolean); return a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(sep)}${a.length > 2 ? ',' : ''}${last}${a[a.length - 1]}`; };
const sorted = x => [...(x.items || [])].sort((a, b) => (x.order?.[a] ?? 999) - (x.order?.[b] ?? 999));

/* Lama intervensi bawaan per jenis kunjungan */
export const defaultDuration = d => (d?.type === 'RI' ? '3 x 24 jam' : d?.type === 'IGD' ? '1 x 6 jam' : '1 x 1 jam');

/* Kalimat tujuan & kriteria hasil (SLKI) */
export function slkiSentence(o, duration) {
  const exp = clean(o.expectation);
  const crit = sorted(o).map(i => { const d = o.dirs?.[i]; const t = lcFirst(i); return d && !new RegExp(`\\b${d}$`, 'i').test(t) ? `${t} ${d}` : t; });
  return `Setelah dilakukan intervensi keperawatan selama ${clean(duration) || '1 x 24 jam'}, maka ${clean(o.name)}${exp ? ` ${exp}` : ' tercapai'}${crit.length ? ` dengan kriteria hasil: ${listJoin(crit)}` : ''}.`;
}
/* Kalimat intervensi (SIKI) dikelompokkan observasi → terapeutik → edukasi → kolaborasi */
export function sikiSentence(i) {
  const g = {};
  for (const it of sorted(i)) { const t = String(i.types?.[it] || 'lainnya').toLowerCase(); (g[t] ||= []).push(lcFirst(it)); }
  const keys = [...TYPE_ORDER.filter(k => g[k]), ...Object.keys(g).filter(k => !TYPE_ORDER.includes(k))];
  const parts = keys.map(k => `${k === 'lainnya' ? 'tindakan' : k}: ${listJoin(g[k])}`);
  return `${clean(i.name)}${i.code ? ` (${i.code})` : ''}${parts.length ? `, meliputi ${parts.join('; ')}` : ''}.`;
}
/* Pernyataan diagnosis PES: aktual "… berhubungan dengan … dibuktikan dengan …"; risiko "… dibuktikan dengan faktor risiko …" */
export function pesStatement({ code, name, type, etiology = [], signs = [] }) {
  const dx = `${clean(name)}${code ? ` (${code})` : ''}`;
  const e = etiology.map(lcFirst), s = signs.map(lcFirst);
  if (type === 'risiko') return `${dx}${e.length ? ` dibuktikan dengan faktor risiko ${listJoin(e)}` : ''}.`;
  return `${dx}${e.length ? ` berhubungan dengan ${listJoin(e)}` : ''}${s.length ? ` dibuktikan dengan ${listJoin(s)}` : ''}.`;
}
/* Rencana lengkap satu diagnosis (P) */
export function careSentences(n, duration, { impl = true } = {}) {
  const lines = [`${n.sdki_code} ${n.sdki_name}`];
  (n.outcomes || []).forEach(o => lines.push(`Tujuan: ${slkiSentence(o, duration)}`));
  if (n.interventions?.length) { lines.push('Intervensi:'); n.interventions.forEach((i, k) => lines.push(`${k + 1}. ${sikiSentence(i)}`)); }
  if (impl && n.implementation) lines.push(`Implementasi: ${ucFirst(n.implementation)}.`);
  return lines.join('\n');
}
export const planText = (list, duration, opt) => (list || []).map(n => careSentences(n, duration, opt)).join('\n\n');
