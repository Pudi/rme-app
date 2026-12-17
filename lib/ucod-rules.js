/* Tabel aturan engine penyebab dasar kematian (UCoD) — data bawaan + kompilasi (v0.103.0). Murni (tanpa DB), dapat dipakai server, klien, dan uji.

   PENTING — keterbatasan yang jujur:
   - Aturan SELEKSI (Prinsip Umum, Aturan 1–3) dan MODIFIKASI (A–F) mengikuti ICD-10 WHO Volume 2 (bagian "Rules and guidelines for mortality coding").
   - Penentu "apakah A dapat menjadi sebab B" (tabel hubungan sebab-akibat / linkage / spesifisitas) di sistem resmi (ACME/TRANSAX/Iris-MUSE)
     berupa tabel keputusan yang sangat besar dan tidak tersedia bebas. Tabel di bawah ini adalah BENIH KERJA terbatas pada pasangan yang lazim dan
     diterima secara klinis; BELUM divalidasi koder/komite rekam medis. Pasangan yang tidak ada di tabel = "tidak diketahui": engine menerima urutan
     yang dituliskan dokter dan menandai hasilnya "perlu tinjauan koder", bukan menebak.
   - Setiap baris dapat dinonaktifkan/ditambah oleh admin (Master Aturan UCoD); baris buatan admin selalu mengalahkan baris bawaan.

   Jenis baris (kind) & bentuk data:
     causal     { cause: [pola], effect: [pola], verdict: 'yes'|'no' }                         A boleh/tidak boleh menjadi sebab langsung B
     linkage    { order, base: [pola], baseUnspecified?, all?: [[pola],…], result? | links?: [{with:[pola], result, group?}], multiple? }   Aturan C
     specific   { general: [pola], specific: [pola] }                                          Aturan D
     early_late { early: [pola], late: [pola] }                                                Aturan E
     sequela    { from: [pola], to: [[pola, kode], …], minIntervalDays? }                      Aturan F
     trivial / illdefined / mode / unlikely   { codes: [pola] }                                Aturan B, A, "mode of dying", dan kode yang jarang menjadi penyebab dasar
   Pola kode: lihat lib/ucod-codes.js. */
import { matchAny, specificity } from './ucod-codes.js';
import { DEFAULT_RULES } from '../scripts/ucod-rules-default.mjs';

export { DEFAULT_RULES };

export const RULE_KINDS = {
  causal: 'Hubungan sebab-akibat', linkage: 'Aturan C — keterkaitan', specific: 'Aturan D — spesifisitas', early_late: 'Aturan E — tahap awal/lanjut',
  sequela: 'Aturan F — sekuele', trivial: 'Aturan B — kondisi remeh', illdefined: 'Aturan A — kondisi tidak jelas', mode: 'Cara meninggal (mode of dying)', unlikely: 'Kode jarang jadi penyebab dasar',
};

/* Validasi bentuk satu baris aturan (dipakai API admin). Mengembalikan pesan galat atau null. */
const patList = (a, name) => (Array.isArray(a) && a.length && a.every(p => typeof p === 'string' && /^!?(\*|@[A-Z]+|[A-Z]\d{2}(\.[0-9A-Z]{1,4})?(-[A-Z]\d{2})?)$/i.test(p.trim())) ? null : `${name}: isi daftar kode yang sah (mis. I10, I20-I25, E11.2).`);
export function validateRule(kind, data) {
  const d = data || {};
  switch (kind) {
    case 'causal': return patList(d.cause, 'Sebab') || patList(d.effect, 'Akibat') || (['yes', 'no'].includes(d.verdict) ? null : 'Putusan harus "diterima" atau "ditolak".');
    case 'specific': return patList(d.general, 'Kode umum') || patList(d.specific, 'Kode spesifik');
    case 'early_late': return patList(d.early, 'Tahap awal') || patList(d.late, 'Tahap lanjut');
    case 'trivial': case 'illdefined': case 'mode': case 'unlikely': return patList(d.codes, 'Kode');
    case 'sequela': return patList(d.from, 'Kode awal') || (Array.isArray(d.to) && d.to.length && d.to.every(x => Array.isArray(x) && x.length === 2 && /^[A-Z]\d{2}(\.[0-9A-Z]{1,4})?$/i.test(x[1])) ? null : 'Isi pasangan [pola, kode sekuele].');
    case 'linkage': return patList(d.base, 'Kode dasar') || (d.result || (Array.isArray(d.links) && d.links.length) ? null : 'Isi hasil atau daftar keterkaitan.');
    default: return 'Jenis aturan tidak dikenal.';
  }
}

/* Kompilasi baris aturan aktif (dari DB atau bawaan) menjadi struktur siap pakai engine.
   rows: [{ key, kind, data, enabled?, builtin? }] */
export function compileRules(rows = DEFAULT_RULES) {
  const on = rows.filter(r => r.enabled !== false);
  const of = kind => on.filter(r => r.kind === kind);
  const T = {
    causal: of('causal').map(r => ({ key: r.key, cause: r.data.cause, effect: r.data.effect, verdict: r.data.verdict, custom: r.builtin === false, spec: specificity(r.data.cause) + specificity(r.data.effect) })),
    linkage: of('linkage').map(r => ({ key: r.key, ...r.data })).sort((a, b) => (a.order ?? 100) - (b.order ?? 100)),
    specific: of('specific').map(r => ({ key: r.key, ...r.data })),
    earlyLate: of('early_late').map(r => ({ key: r.key, ...r.data })),
    sequela: of('sequela').map(r => ({ key: r.key, ...r.data })),
    trivial: of('trivial').flatMap(r => r.data.codes), illdefined: of('illdefined').flatMap(r => r.data.codes),
    mode: of('mode').flatMap(r => r.data.codes), unlikely: of('unlikely').flatMap(r => r.data.codes),
    count: on.length,
  };
  T.cache = new Map();
  return T;
}

/* Putusan hubungan "cause → effect": { v: 'yes'|'no'|'unknown', rule: key|null }. Baris buatan admin mengalahkan bawaan; lalu yang paling spesifik; seri → 'no'. */
export function verdict(T, cause, effect) {
  const k = `${cause}>${effect}`;
  const hit = T.cache.get(k); if (hit) return hit;
  let best = null;
  for (const r of T.causal) {
    if (!matchAny(cause, r.cause) || !matchAny(effect, r.effect)) continue;
    const score = (r.custom ? 1000 : 0) + r.spec;
    if (!best || score > best.score || (score === best.score && r.verdict === 'no' && best.r.verdict !== 'no')) best = { r, score };
  }
  const out = best ? { v: best.r.verdict === 'no' ? 'no' : 'yes', rule: best.r.key } : { v: 'unknown', rule: null };
  T.cache.set(k, out);
  return out;
}
