/* Engine pemilihan penyebab dasar kematian (Underlying Cause of Death / UCoD) — v0.103.0.
   Terinspirasi cara kerja sistem otomatis WHO (Iris/MUSE, ACME/TRANSAX): sertifikat medis dikodekan ICD-10 lalu UCoD dipilih oleh aturan,
   bukan ditebak. Murni (tanpa DB/jaringan) dan deterministik: masukan sama + tabel aturan sama = hasil sama. Setiap keputusan dicatat di `trace`.

   Alur (ICD-10 WHO Volume 2, "Rules and guidelines for mortality coding"):
     1. SELEKSI   Prinsip Umum → Aturan 1 → Aturan 2 → Aturan 3 (jelas merupakan akibat langsung kondisi lain, Bagian I atau II)
     2. MODIFIKASI A kondisi tidak jelas · B kondisi remeh · C keterkaitan (linkage) · D spesifisitas · E tahap awal/lanjut · F sekuele
     3. Cedera/keracunan → penyebab dasar = penyebab eksternal (Bab XX)
     4. UJI KEWAJARAN umur/jenis kelamin/kehamilan/selang waktu, lalu status: otomatis | perlu tinjauan koder | tidak lengkap

   Keterbatasan (lihat juga lib/ucod-rules.js): MUSE/Iris resmi memakai tabel keputusan WHO yang jauh lebih lengkap. Engine ini hanya otomatis penuh
   bila setiap hubungan sebab-akibat yang dipakai ada di tabel; selebihnya hasil diberi status "perlu tinjauan koder". Bukan pengganti koder bersertifikat. */
import { normCode, isIcd10, matchAny, cat3, intervalDays } from './ucod-codes.js';
import { compileRules, verdict } from './ucod-rules.js';
import { dxEdits } from './icd-edit.js';
import { chapterOf } from './icd-chapters.js';

export const ENGINE_VERSION = '1.0.0';
const lbl = i => String.fromCharCode(97 + i);
const INJURY = ['S00-T98'], EXTERNAL = ['V01-Y98'];

/* Bentuk masukan (sama dengan isi sertifikat tersimpan):
   { sex: 'male'|'female'|null, age_days: number|null,
     part1: [{ conditions: [{ code, text, interval_value, interval_unit, late_effect }] }, …],   // baris a, b, c, d
     part2: [{ code, text, late_effect }],
     external: { code, manner },                         // manner: natural|accident|suicide|homicide|undetermined|pending
     pregnancy: none|pregnant|within42d|43d_1y|unknown } */
export function buildEntries(cert = {}) {
  const out = []; let order = 0;
  const mk = (o, c) => { const code = normCode(c.code); return { ...o, code, text: String(c.text || '').trim(), coded: isIcd10(code), lateEffect: !!c.late_effect, order: order++ }; };
  (cert.part1 || []).forEach((line, li) => (line?.conditions || []).forEach((c, pi) => {
    if (!normCode(c.code) && !String(c.text || '').trim()) return;
    out.push(mk({ id: `I${li + 1}.${pi + 1}`, part: 'I', line: li, pos: pi, intervalDays: intervalDays(c.interval_value, c.interval_unit) }, c));
  }));
  (cert.part2 || []).forEach((c, pi) => { if (!normCode(c.code) && !String(c.text || '').trim()) return; out.push(mk({ id: `II.${pi + 1}`, part: 'II', line: 9, pos: pi, intervalDays: null }, c)); });
  const x = cert.external;
  if (x && normCode(x.code)) out.push(mk({ id: 'EXT', part: 'X', line: 10, pos: 0, intervalDays: null }, x));
  return out;
}

export function codeCertificate(cert = {}, T = compileRules(), opts = {}) {
  const entries = buildEntries(cert);
  const trace = [], flags = [];
  const step = (id, title, detail, codes = [], extra = {}) => trace.push({ id, title, detail, codes, ...extra });
  const flag = (level, code, message, extra = {}) => { if (!flags.some(f => f.code === code && f.message === message)) flags.push({ level, code, message, ...extra }); };
  const V = (a, b) => verdict(T, a.code, b.code);
  const byOrder = (a, b) => a.order - b.order;
  const isIll = c => matchAny(c, T.illdefined) || matchAny(c, T.mode);
  const sex = cert.sex === 'male' || cert.sex === 'female' ? cert.sex : null;
  const ageDays = Number.isFinite(cert.age_days) ? cert.age_days : null;

  const unc = entries.filter(e => !e.coded);
  for (const e of unc) flag('review', 'UNCODED', e.code ? `"${e.code}" bukan kode ICD-10 yang sah (${e.part === 'I' ? `Bagian I baris ${lbl(e.line)}` : e.part === 'II' ? 'Bagian II' : 'penyebab eksternal'}).` : `Kondisi "${e.text}" belum diberi kode ICD-10; engine mengabaikannya.`);
  const part1 = entries.filter(e => e.part === 'I' && e.coded);
  const base = { engineVersion: ENGINE_VERSION, rulesCount: T.count, ucod: null, sequence: [], multiple: [], trace, flags, status: 'incomplete', queryCertifier: false };
  if (!part1.length) {
    flag('review', 'NO_PART1', 'Bagian I belum memuat kondisi berkode ICD-10; penyebab dasar tidak dapat ditentukan.');
    return { ...base, queryCertifier: true };
  }

  /* ---------- Baris Bagian I (tanpa entri yang dikecualikan) ---------- */
  const linesOf = ex => {
    const m = new Map();
    for (const e of part1) if (!ex.has(e.id)) { if (!m.has(e.line)) m.set(e.line, []); m.get(e.line).push(e); }
    return [...m.keys()].sort((a, b) => a - b).map(k => m.get(k).sort((a, b) => a.pos - b.pos));
  };
  /* Rantai ke bawah dari `start`: tiap langkah memilih kondisi di baris berikutnya yang boleh menjadi sebab (diterima lebih dulu daripada tidak diketahui, lalu urutan tulis) */
  function chainFrom(start, lines) {
    const chain = [start], unknown = []; let cur = start;
    let i = lines.findIndex(l => l.includes(start));
    if (i < 0) return { chain, unknown };
    for (i += 1; i < lines.length; i++) {
      const c = lines[i].map(Y => ({ Y, v: V(Y, cur) })).filter(x => x.v.v !== 'no').sort((a, b) => (a.v.v === 'yes' ? 0 : 1) - (b.v.v === 'yes' ? 0 : 1) || a.Y.pos - b.Y.pos);
      if (!c.length) break;
      if (c[0].v.v === 'unknown') unknown.push([c[0].Y.code, cur.code]);
      chain.push(c[0].Y); cur = c[0].Y;
    }
    return { chain, unknown };
  }

  /* ---------- Seleksi: Prinsip Umum, Aturan 1, Aturan 2 ---------- */
  function select(ex) {
    const lines = linesOf(ex); if (!lines.length) return null;
    const last = lines[lines.length - 1];
    let gpWhy = last.length > 1 ? `baris terendah Bagian I (${lbl(last[0].line)}) memuat lebih dari satu kondisi` : '';
    if (last.length === 1) {
      const unknown = []; const rejected = [];
      for (let i = lines.length - 2; i >= 0; i--) for (const X of lines[i]) {
        const links = lines[i + 1].map(Y => ({ Y, v: V(Y, X) }));
        const okl = links.filter(l => l.v.v !== 'no');
        if (!okl.length) rejected.push([links[0].Y.code, X.code]);
        else if (!okl.some(l => l.v.v === 'yes')) unknown.push([okl[0].Y.code, X.code]);
      }
      if (!rejected.length) return { entry: last[0], rule: 'GP', lines, chain: lines.length > 1 ? lines.map(l => l[0]).reverse() : [last[0]], unknown };
      gpWhy = `urutan ${rejected.map(([a, b]) => `${a} → ${b}`).join(', ')} tidak diterima sebagai sebab-akibat`;
      for (const [a, b] of rejected) flag('review', 'LINK_REJECTED', `Urutan yang dituliskan ${a} → ${b} tidak masuk akal menurut tabel aturan; tanyakan kembali kepada dokter penanda tangan.`, { cause: a, effect: b });
    }
    const F = lines[0][0];
    const { chain, unknown } = chainFrom(F, lines);
    const rev = [...chain].reverse();
    return chain.length > 1 ? { entry: rev[0], rule: 'R1', lines, chain: rev, unknown, gpWhy, first: F } : { entry: F, rule: 'R2', lines, chain: [F], unknown, gpWhy, first: F };
  }

  /* ---------- Aturan 3: jelas akibat langsung kondisi lain (Bagian I atau II) ---------- */
  function rule3(S0, ex, lines) {
    let S = S0; const hops = []; const seen = new Set([S.id]);
    for (let n = 0; n < 8; n++) {
      const cands = entries.filter(Y => Y.coded && Y.part !== 'X' && !ex.has(Y.id) && Y.id !== S.id && Y.code !== S.code && V(Y, S).v === 'yes' && V(S, Y).v !== 'yes').sort(byOrder);
      if (!cands.length) break;
      const Y = cands[0];
      const O = Y.part === 'I' ? chainFrom(Y, lines).chain.at(-1) : Y;
      if (seen.has(O.id)) break;
      hops.push({ from: S, via: Y, to: O, rule: V(Y, S).rule }); seen.add(O.id); S = O;
    }
    return { S, hops };
  }

  /* ---------- Satu putaran: seleksi + Aturan A/B (dengan pemilihan ulang) ---------- */
  const ex = new Set(); let sel = null, S = null;
  for (let pass = 0; pass < 6; pass++) {
    sel = select(ex);
    if (!sel) break;
    const e = sel.entry;
    const txt = sel.rule === 'GP' ? `Prinsip Umum: ${e.code} sendirian di baris terendah Bagian I (${lbl(e.line)}) dan dapat menjadi sebab seluruh kondisi di atasnya.`
      : sel.rule === 'R1' ? `Prinsip Umum tidak berlaku${sel.gpWhy ? ` (${sel.gpWhy})` : ''}. Aturan 1: ada urutan yang berakhir pada kondisi pertama (${sel.first.code}); dipilih penyebab awal urutan pertama, ${e.code}.`
        : `Prinsip Umum tidak berlaku${sel.gpWhy ? ` (${sel.gpWhy})` : ''}. Aturan 2: tidak ada urutan yang berakhir pada kondisi pertama; kondisi yang disebut pertama dipilih, ${e.code}.`;
    step(sel.rule, sel.rule === 'GP' ? 'Prinsip Umum' : sel.rule === 'R1' ? 'Aturan 1' : 'Aturan 2', txt, sel.chain.map(x => x.code), { entryId: e.id, pass });
    const r3 = isIll(e.code) ? { S: e, hops: [] } : rule3(e, ex, sel.lines); // cara meninggal/kondisi tidak jelas tidak dipakai untuk Aturan 3 (ditangani Aturan A)
    for (const h of r3.hops) step('R3', 'Aturan 3', `${h.from.code} jelas merupakan akibat langsung ${h.via.code}${h.via.part === 'II' ? ' (Bagian II)' : ''} [${h.rule}]; dipilih ${h.to.code}.`, [h.from.code, h.via.code, h.to.code], { entryId: h.to.id, pass });
    S = r3.S;

    if (isIll(S.code)) { // Aturan A — kondisi tidak jelas
      const exNew = new Set([...ex, ...entries.filter(x => isIll(x.code)).map(x => x.id)]);
      const others = entries.filter(x => x.coded && x.part !== 'X' && !exNew.has(x.id));
      if (others.length && linesOf(exNew).length) { exNew.forEach(id => ex.add(id)); step('A', 'Aturan A (kondisi tidak jelas)', `${S.code} adalah gejala/kondisi tidak jelas atau cara meninggal, sedangkan ada kondisi yang terklasifikasi di sertifikat; pilih ulang seolah-olah ${S.code} tidak dilaporkan.`, [S.code], { pass, reselect: true }); continue; }
      if (others.length) step('A', 'Aturan A (kondisi tidak jelas)', `${S.code} adalah kondisi tidak jelas dan Bagian I tidak memuat kondisi lain. Kondisi di Bagian II tidak boleh diasumsikan sebagai penyebabnya.`, [S.code], { pass });
    }
    if (matchAny(S.code, T.trivial)) { // Aturan B — kondisi remeh
      const comp = sel.chain.length > 1 && S === sel.entry ? sel.chain.at(-1) : null; // komplikasi = kondisi yang disebut pertama pada urutan yang berpangkal di kondisi remeh
      if (comp) { step('B', 'Aturan B (kondisi remeh)', `${S.code} kondisi remeh, tetapi kematian akibat komplikasinya; dipilih komplikasi ${comp.code}.`, [S.code, comp.code], { entryId: comp.id, pass }); S = comp; }
      else {
        const exNew = new Set([...ex, ...entries.filter(x => matchAny(x.code, T.trivial)).map(x => x.id)]);
        const others = entries.filter(x => x.coded && x.part !== 'X' && !exNew.has(x.id));
        if (others.length && linesOf(exNew).length) { exNew.forEach(id => ex.add(id)); step('B', 'Aturan B (kondisi remeh)', `${S.code} adalah kondisi remeh yang jarang menyebabkan kematian dan ada kondisi yang lebih serius; pilih ulang tanpa kondisi remeh.`, [S.code], { pass, reselect: true }); continue; }
      }
    }
    break;
  }
  if (!S) { flag('review', 'NO_PART1', 'Tidak ada kondisi Bagian I yang dapat dipilih.'); return { ...base, queryCertifier: true }; }
  const selectedEntry = S;
  const unknownUsed = [...(sel?.unknown || [])];
  if (unknownUsed.length) flag('review', 'LINK_UNKNOWN', `Hubungan sebab-akibat ${unknownUsed.map(([a, b]) => `${a} → ${b}`).join(', ')} tidak ada di tabel aturan; urutan dokter diterima apa adanya. Koder perlu memastikan.`, { pairs: unknownUsed });

  /* ---------- Modifikasi C–F ---------- */
  let code = S.code; const derived = [];
  const others = () => entries.filter(x => x.coded && x.part !== 'X' && x.id !== S.id);
  // C — keterkaitan (linkage)
  for (const r of T.linkage) {
    if (!matchAny(code, r.base)) continue;
    if (r.baseUnspecified && !/^[A-Z]\d{2}(\.9|)?$/.test(code)) continue;
    const pool = others().sort(byOrder); let res = null, via = [];
    const fill = s => s.replace('{cat}', cat3(code));
    if (r.all) { const hit = r.all.map(g => pool.find(x => matchAny(x.code, g))); if (hit.every(Boolean)) { res = r.result; via = hit; } }
    else if (r.links) {
      const m = r.links.map(l => ({ l, x: pool.find(x => matchAny(x.code, l.with)) })).filter(z => z.x);
      if (m.length === 1 || (m.length > 1 && !r.multiple)) { res = m[0].l.result; via = [m[0].x]; }
      else if (m.length > 1) { const groups = new Set(m.map(z => z.l.group)); res = typeof r.multiple === 'string' ? r.multiple : groups.size === 1 ? r.multiple.same?.[[...groups][0]] || null : r.multiple.mixed; via = m.map(z => z.x); }
    } else if (r.result) { const x = pool.find(y => matchAny(y.code, r.with || [])); if (x) { res = r.result; via = [x]; } }
    if (!res) continue;
    res = fill(res);
    if (res !== code) { step('C', 'Aturan C (keterkaitan)', `${code} berkaitan dengan ${via.map(v => v.code).join(', ')} menurut klasifikasi; dikodekan sebagai kombinasi ${res} [${r.key}].`, [code, ...via.map(v => v.code), res], { entryId: S.id }); derived.push({ rule: 'C', from: code, to: res }); code = res; }
    break;
  }
  // D — spesifisitas
  for (const r of T.specific) {
    if (!matchAny(code, r.general)) continue;
    const x = others().sort(byOrder).find(y => matchAny(y.code, r.specific));
    if (x && x.code !== code) { step('D', 'Aturan D (spesifisitas)', `${code} bersifat umum, sedangkan ${x.code} memberi informasi lebih tepat dan dilaporkan di sertifikat; dipilih ${x.code} [${r.key}].`, [code, x.code], { entryId: x.id }); derived.push({ rule: 'D', from: code, to: x.code }); code = x.code; break; }
  }
  // E — tahap awal dan lanjut
  for (const r of T.earlyLate) {
    if (!matchAny(code, r.early)) continue;
    const x = others().sort(byOrder).find(y => matchAny(y.code, r.late));
    if (x) { step('E', 'Aturan E (tahap awal & lanjut)', `${code} adalah tahap awal, sedangkan tahap lanjut (${x.code}) dilaporkan; dipilih ${x.code} [${r.key}].`, [code, x.code], { entryId: x.id }); derived.push({ rule: 'E', from: code, to: x.code }); code = x.code; break; }
  }
  // F — sekuele
  for (const r of T.sequela) {
    if (!matchAny(code, r.from)) continue;
    const late = S.lateEffect || (r.minIntervalDays && S.intervalDays != null && S.intervalDays >= r.minIntervalDays);
    if (!late) continue;
    const to = r.to.find(([p]) => matchAny(code, [p]))?.[1]; if (!to) continue;
    step('F', 'Aturan F (sekuele)', `${code} dinyatakan sebagai sisa penyakit lama (sekuele${S.lateEffect ? '' : `, selang ≥ ${r.minIntervalDays} hari`}); dikodekan sebagai ${to} [${r.key}].`, [code, to], { entryId: S.id });
    derived.push({ rule: 'F', from: code, to }); code = to; break;
  }

  /* ---------- Cedera / keracunan → penyebab eksternal ---------- */
  const manner = cert.external?.manner || null;
  const ext = entries.filter(x => x.coded && matchAny(x.code, EXTERNAL)).sort((a, b) => (a.part === 'X') - (b.part === 'X') || a.order - b.order);
  if (matchAny(code, INJURY)) {
    if (ext.length) { step('EXT', 'Cedera → penyebab eksternal', `Penyebab dasar kematian akibat cedera/keracunan adalah penyebab eksternalnya (Bab XX): ${ext[0].code} menggantikan ${code}.`, [code, ext[0].code], { entryId: ext[0].id }); derived.push({ rule: 'EXT', from: code, to: ext[0].code }); code = ext[0].code; }
    else {
      const sug = manner === 'accident' ? 'X59' : manner === 'undetermined' ? 'Y34' : null;
      flag('review', 'EXT_MISSING', `UCoD ${code} adalah cedera/keracunan tetapi penyebab eksternal (kecelakaan/bunuh diri/pembunuhan, V01–Y98) belum diisi.${sug ? ` Bila keterangan tidak ada, ${sug} dapat dipakai.` : ''}`, { suggest: sug });
    }
  }
  const finalExt = matchAny(code, EXTERNAL) || matchAny(code, INJURY);
  if (manner && manner !== 'natural' && manner !== 'pending' && !finalExt) flag('review', 'MANNER_MISMATCH', `Cara kematian "${MANNER[manner] || manner}" tetapi penyebab dasar ${code} bukan penyebab eksternal. Periksa sertifikat.`);
  if (manner === 'natural' && finalExt) flag('review', 'MANNER_MISMATCH', `Cara kematian "alami" tetapi penyebab dasar ${code} adalah cedera/penyebab eksternal. Periksa sertifikat.`);

  /* ---------- Uji kewajaran ---------- */
  if (isIll(code)) flag('review', 'ILL_DEFINED', `Penyebab dasar ${code} tidak spesifik (gejala/tanda/cara meninggal). Minta dokter melengkapi penyebab yang mendasarinya.`);
  if (matchAny(code, T.unlikely)) flag('review', 'UNLIKELY', `${code} jarang menjadi penyebab dasar kematian; pastikan kodenya benar.`);
  for (const f of dxEdits(code, { sex, ageDays })) flag('review', `EDIT_${f.code}`, `${f.title}. ${f.detail}`);
  const preg = cert.pregnancy || null;
  const inO = /^O/.test(code);
  if (sex === 'female') {
    if (['pregnant', 'within42d', '43d_1y'].includes(preg)) {
      if (inO) flag('info', 'MATERNAL', `Kematian maternal${preg === '43d_1y' ? ' lambat' : ''} (penyebab dasar ${code}). Notifikasi MPDN 1×24 jam tetap dilakukan petugas KIA/RM.`);
      else flag('review', 'MATERNAL_NOT_O', `Pasien perempuan dengan status kehamilan "${PREG[preg]}", tetapi penyebab dasar ${code} bukan Bab O. Koder menilai apakah kehamilan memperberat (pertimbangkan O95/O98/O99 sesuai ICD-MM) atau kebetulan.`);
    } else if (preg == null || preg === 'unknown') {
      if (ageDays != null && ageDays >= 10 * 365.25 && ageDays <= 55 * 365.25) flag('warn', 'PREG_UNKNOWN', 'Status kehamilan belum diisi untuk perempuan usia 10–54 tahun.');
    }
  }
  if (ageDays != null && ageDays <= 28 && !/^[PQ]/.test(code) && !finalExt) flag('info', 'NEONATAL', 'Usia ≤ 28 hari: periksa apakah memerlukan sertifikat perinatal/neonatal (ICD-PM) dan lapor MPDN.');
  // urutan selang waktu: baris bawah seharusnya sama atau lebih lama daripada baris di atasnya
  const iv = part1.filter(x => x.intervalDays != null);
  for (const a of iv) for (const b of iv) if (b.line === a.line + 1 && b.intervalDays + 1e-9 < a.intervalDays) { flag('warn', 'INTERVAL', `Selang waktu ${b.code} (baris ${lbl(b.line)}) lebih singkat daripada ${a.code} (baris ${lbl(a.line)}); penyebab biasanya lebih dulu muncul.`); }

  /* ---------- Hasil ---------- */
  const seq = sel?.chain || [];
  const roleOf = x => (x.id === selectedEntry.id ? 'ucod' : seq.some(s => s.id === x.id) ? 'sequence' : x.part === 'I' ? 'part1' : x.part === 'II' ? 'part2' : 'external');
  const multiple = entries.filter(x => x.coded).map(x => ({ entryId: x.id, code: x.code, role: roleOf(x), part: x.part, line: x.part === 'I' ? lbl(x.line) : null }));
  const final = { code, entryId: selectedEntry.id, rule: sel.rule, text: selectedEntry.text, derivedFrom: code !== selectedEntry.code ? selectedEntry.code : null, derived, chapter: chapterOf(code)?.code || null };
  const review = flags.some(f => f.level === 'review');
  return { ...base, ucod: final, sequence: seq.map(x => ({ entryId: x.id, code: x.code })), multiple, status: review ? 'review' : 'auto',
    queryCertifier: flags.some(f => ['LINK_REJECTED', 'ILL_DEFINED', 'UNCODED', 'NO_PART1', 'EXT_MISSING', 'MANNER_MISMATCH'].includes(f.code)) };
}

export const MANNER = { natural: 'Alami (penyakit)', accident: 'Kecelakaan', suicide: 'Bunuh diri', homicide: 'Pembunuhan', undetermined: 'Tidak dapat ditentukan', pending: 'Menunggu penyelidikan' };
export const PREG = { none: 'Tidak hamil', pregnant: 'Hamil saat meninggal', within42d: 'Dalam 42 hari setelah akhir kehamilan', '43d_1y': '43 hari – 1 tahun setelah akhir kehamilan', unknown: 'Tidak diketahui' };
export const STATUS_LABEL = { auto: 'Otomatis', review: 'Perlu tinjauan koder', incomplete: 'Tidak lengkap', confirmed: 'Dikonfirmasi koder', overridden: 'Diubah koder' };
