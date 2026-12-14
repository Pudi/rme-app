/* Fungsi murni peresepan (tanpa akses DB): rute WHO, konversi satuan, kekuatan sediaan, dan parser signa.
   Dipisah dari lib/ddd.js (v0.82.0) agar bisa diuji otomatis. */


export const ROUTES = { O: 'Oral', P: 'Parenteral', R: 'Rektal', Inhal: 'Inhalasi', SL: 'Sublingual', N: 'Nasal', TD: 'Transdermal', V: 'Vaginal', Implant: 'Implan', Instill: 'Instilasi' };
export const UOMS = ['g', 'mg', 'mcg', 'U', 'TU', 'MU', 'mmol', 'ml'];

/* rute formularium → rute WHO */
export function whoRoute(r) {
  const t = String(r || '').toLowerCase();
  if (/oral|^po$|per ?os|tablet|kapsul/.test(t)) return 'O';
  if (/sublingual|bukal/.test(t)) return 'SL';
  if (/rekt|rect|supp/.test(t)) return 'R';
  if (/inhal|nebul/.test(t)) return 'Inhal';
  if (/nasal|hidung/.test(t)) return 'N';
  if (/transderm|patch/.test(t)) return 'TD';
  if (/vagin/.test(t)) return 'V';
  if (/^(iv|im|sc|ic|it)$|intra|subkutan|parenter|inj|infus|drip/.test(t)) return 'P';
  return null;
}

/* Konversi satuan dalam satu dimensi (massa / unit internasional / mmol / ml) */
const DIM = { g: ['m', 1e6], mg: ['m', 1e3], mcg: ['m', 1], ug: ['m', 1], 'µg': ['m', 1], u: ['u', 1], iu: ['u', 1], ui: ['u', 1], tu: ['u', 1e3], mu: ['u', 1e6], mmol: ['mmol', 1], ml: ['ml', 1] };
export const normU = u => String(u || '').trim().toLowerCase().replace('unit', 'u');
export function convert(v, from, to) {
  const a = DIM[normU(from)], b = DIM[normU(to)];
  if (v == null || !a || !b || a[0] !== b[0]) return null;
  return (Number(v) * a[1]) / b[1];
}
export const num = s => Number(String(s).replace(',', '.'));
/* Kekuatan per satuan resep dari teks sediaan: "500 mg" → 500 mg; "1 g/100 mL" → 1 g; "5000 IU/mL" → tidak dipakai (per mL) */
export function parseStrength(s) {
  const t = String(s || '').trim();
  const m = t.match(/^(\d+(?:[.,]\d+)?)\s*(g|mg|mcg|µg|ug|iu|ui|u|unit|mmol)\b(?:\s*\/\s*(\d+(?:[.,]\d+)?)?\s*(ml|mL))?/i);
  if (!m) return null;
  if (m[4] && !m[3]) return null; // per 1 mL tanpa volume kemasan
  return { value: num(m[1]), uom: normU(m[2]) === 'iu' || normU(m[2]) === 'ui' ? 'U' : m[2].toLowerCase().replace('µg', 'mcg').replace('ug', 'mcg') };
}
const FR = s => (s.includes('/') ? (([a, b]) => num(a) / num(b))(s.split('/')) : num(s));
/* Signa → jumlah satuan per hari. "3 x 1", "3dd1", "2 x 1/2", "1-0-1", "tiap 8 jam", "2 tab tiap 6 jam", "k/p maks 3 x 1" */
/* v0.83.0: penanda dosis tunggal/loading/stat → bukan dosis harian rutin (tidak dinilai sebagai kelipatan DDD) */
const ONCE = /\b(stat|loading|dosis (?:tunggal|awal|muat)|single dose|sekali (?:saja|pemberian|minum)|sekali\b(?! sehari))/;
export function parseSigna(signa) {
  const r = parseSignaCore(signa);
  const t = String(signa || '').toLowerCase();
  return ONCE.test(t) ? { ...r, once: true } : r;
}
function parseSignaCore(signa) {
  const t = String(signa || '').toLowerCase().replace(/½/g, '1/2').replace(/×/g, 'x');
  const prn = /\b(k\/p|kp|prn|bila perlu|jika perlu|bila (?:demam|nyeri|sesak|mual|muntah|kejang)|jika (?:demam|nyeri))\b/.test(t);
  const max = t.match(/maks(?:imal|\.)?\s*(\d+(?:[.,]\d+)?)\s*(?:x|kali)/);
  /* v0.82.0: dosis bersatuan per pemberian ("3 x 10 IU", "2 x 500 mg") → jumlah harian dalam satuan dosis, bukan jumlah kemasan */
  const du = t.match(/(\d+(?:[.,]\d+)?)\s*(?:x|dd|kali)\s*(\d+(?:[.,]\d+)?)\s*(iu|ui|unit|u|mg|mcg|g)\b/);
  if (du) { const f = num(max && prn ? max[1] : du[1]), p = num(du[2]); const u = du[3]; return { perDay: f * p, freq: f, per: p, prn, doseUom: ['iu', 'ui', 'unit', 'u'].includes(u) ? 'U' : u }; }
  let m = t.match(/(\d+(?:[.,]\d+)?)\s*(?:x|dd|kali)\s*(\d+(?:[.,]\d+)?(?:\/\d+)?)/);
  if (m) { const f = num(max && prn ? max[1] : m[1]), p = FR(m[2]); return { perDay: f * p, freq: f, per: p, prn }; }
  m = t.match(/(?:^|\s)(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?)(?:\s*-\s*(\d+(?:[.,]\d+)?))?/);
  if (m) { const v = m.slice(1).filter(x => x != null).map(num); return { perDay: v.reduce((a, b) => a + b, 0), freq: v.filter(Boolean).length, per: null, prn }; }
  m = t.match(/(?:tiap|setiap|per|q)\s*(\d+(?:[.,]\d+)?)\s*(?:jam|h\b)/);
  if (m && num(m[1]) > 0) {
    const pm = t.match(/^\s*(\d+(?:[.,]\d+)?(?:\/\d+)?)\s*(?:tab|tablet|kaps|kapsul|kapl|amp|ampul|vial|botol|flakon|sachet|sdt|cth|puff|tetes|ml|pen|nebul|supp)/);
    const f = 24 / num(m[1]), p = pm ? FR(pm[1]) : 1; return { perDay: f * p, freq: f, per: p, prn };
  }
  if (/\b(sekali|stat|loading|dosis (?:tunggal|awal|muat)|1 kali)\b/.test(t)) {
    /* "4 tab stat", "loading 300 mg", "stat 2 tab" → jumlah satuan/dosis satu kali pemberian */
    const ud = t.match(/(\d+(?:[.,]\d+)?)\s*(iu|ui|unit|u|mg|mcg|g)\b/);
    if (ud) { const u = ud[2]; return { perDay: num(ud[1]), freq: 1, per: num(ud[1]), prn, doseUom: ['iu', 'ui', 'unit', 'u'].includes(u) ? 'U' : u }; }
    const pm = t.match(/(\d+(?:[.,]\d+)?(?:\/\d+)?)\s*(?:tab|tablet|kaps|kapsul|kapl|amp|ampul|vial|sachet|puff|supp)/);
    const p = pm ? FR(pm[1]) : 1; return { perDay: p, freq: 1, per: p, prn };
  }
  if (prn && max) return { perDay: num(max[1]), freq: num(max[1]), per: 1, prn };
  return { perDay: null, prn };
}
