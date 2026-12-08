/* Parser workbook "SIMKAR - Sistem Informasi Monitoring Kamar" (rekap agregat berbasis billing).
   Struktur tiap sheet: blok per unit → baris header (NO | NAMA RUANG | RINCIAN | JUMLAH SESUAI SK | REAL TT | URAIAN UTILITY |
   JUMLAH YANG TERISI … | KETERANGAN), baris sub-header label kolom terisi, baris rincian + baris utility, lalu "JUMLAH TOTAL".
   Di akhir: "RESUME TOTAL" (TT SK, TT REAL, tambahan, titip/naik kelas).
   Prinsip blueprint SIMKAR v2 §2.3: nilai asli disimpan apa adanya (sel kosong ≠ 0), setiap baris membawa nomor baris sumber,
   dan ketidaksesuaian tidak diputuskan otomatis. Dipakai di browser (impor) dan Node (seed baseline). */

const norm = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = v => (v === '' || v == null || (typeof v === 'string' && !norm(v)) ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const C = { unit: 1, line: 2, sk: 3, real: 4, util: 5, occ: [6, 7, 8, 9], note: 10 };

/* Unit induk: "MAWAR MERAH PUTIH LANTAI 2" → "MAWAR MERAH PUTIH" (area lantai disimpan di nama rincian) */
export const unitOf = s => norm(s).replace(/\s+LANTAI\s+\d+$/i, '').toUpperCase();
export const kindOf = name => (/transit/i.test(name) ? 'transit' : /renovasi/i.test(name) ? 'renovation' : 'regular');

/* Label tanggal sheet: 30-11-2026, 08112026, 261026 (ddmmyy). Bulan/hari tidak valid → invalid; > hari ini → future. */
export function sheetDate(name, today = new Date()) {
  const s = norm(name).replace(/[^\d-]/g, '');
  let d, m, y;
  let mm = /^(\d{2})-(\d{2})-(\d{4})$/.exec(s) || /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  if (mm) [, d, m, y] = mm;
  else if ((mm = /^(\d{2})(\d{2})(\d{2})$/.exec(s))) { [, d, m, y] = mm; y = `20${y}`; }
  else return { date: null, flag: 'tanpa_tanggal' };
  const dt = new Date(Date.UTC(+y, +m - 1, +d));
  if (+m < 1 || +m > 12 || dt.getUTCDate() !== +d) return { date: null, flag: 'tidak_valid' };
  const iso = dt.toISOString().slice(0, 10);
  const t = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  return { date: iso, flag: dt > t ? 'masa_depan' : 'ok' };
}

export function parseSimkarSheet(rows) {
  const units = []; const resume = { items: [] };
  let blk = null, line = null, area = '', occLabels = [], mode = 'scan';
  const occOf = r => { const o = {}; C.occ.forEach((c, i) => { const v = num(r[c]); if (v != null) o[occLabels[i] || `Kolom ${'GHIJ'[i]}`] = v; }); return o; };
  rows.forEach((r, i) => {
    const rowNo = r.r || i + 1;
    const b = norm(r[C.unit]), c = norm(r[C.line]), cu = c.toUpperCase();
    if (/^NAMA RUANG$/i.test(b) || /^RINCIAN$/i.test(c)) { blk = { unit: '', lines: [], total: null, row: rowNo }; units.push(blk); line = null; area = ''; mode = 'sub'; return; }
    if (mode === 'sub') { occLabels = C.occ.map(k => norm(r[k])); mode = 'body'; if (!b && !c) return; }
    if (cu === 'RESUME TOTAL') { mode = 'resume'; resume.row = rowNo; return; }
    if (mode === 'resume') {
      if (!c && (num(r[C.sk]) != null || num(r[C.real]) != null) && resume.sk == null) { resume.sk = num(r[C.sk]); resume.real = num(r[C.real]); return; }
      if (c && num(r[C.sk]) != null) resume.items.push({ label: c, value: num(r[C.sk]), row: rowNo });
      return;
    }
    if (!blk) return;
    if (b) { area = b; if (!blk.unit) blk.unit = unitOf(b); }
    if (cu === 'JUMLAH TOTAL') { blk.total = { sk: num(r[C.sk]), real: num(r[C.real]), occ: occOf(r), row: rowNo }; line = null; return; }
    if (c) {
      const lantai = /LANTAI\s+(\d+)$/i.exec(area);
      line = { area, name: c, label: lantai ? `Lt ${lantai[1]} · ${c}` : c,
        sk: num(r[C.sk]), real: num(r[C.real]), note: norm(r[C.note]), kind: kindOf(c), utils: [], row: rowNo };
      blk.lines.push(line);
    }
    const util = norm(r[C.util]);
    if (!line) return;
    if (!c && num(r[C.real]) != null) {   // baris lanjutan berisi tambahan TT (mis. 6 TT HCU VIP)
      line.real = (line.real || 0) + num(r[C.real]);
      line.addon = [...(line.addon || []), { util, real: num(r[C.real]), row: rowNo }];
    }
    if (util || Object.keys(occOf(r)).length) line.utils.push({ util, occ: occOf(r), row: rowNo });
    if (!c && norm(r[C.note])) line.note = [line.note, norm(r[C.note])].filter(Boolean).join(' · ');
  });
  const out = units.filter(u => u.unit && u.lines.length);
  return { units: out, resume, lines: out.reduce((n, u) => n + u.lines.length, 0) };
}

/* Ringkas satu sheet: total SK/real (dari rincian), total resume, dan jumlah terisi per unit (penjumlahan kolom terisi) */
export function summarize(p) {
  const sum = (a, f) => a.reduce((n, x) => n + (f(x) || 0), 0);
  const units = p.units.map(u => {
    const occ = sum(u.lines, l => sum(l.utils, x => sum(Object.values(x.occ), v => v)));
    return { unit: u.unit, sk: sum(u.lines, l => l.sk), real: sum(u.lines, l => l.real), occupied: occ, sk_total: u.total?.sk ?? null, real_total: u.total?.real ?? null };
  });
  return { units, sk: sum(units, u => u.sk), real: sum(units, u => u.real), occupied: sum(units, u => u.occupied), resume_sk: p.resume.sk ?? null, resume_real: p.resume.real ?? null };
}

/* Sidik konten sederhana (FNV-1a) agar impor ulang sheet yang sama tidak menggandakan data */
export function hashOf(obj) {
  const s = JSON.stringify(obj); let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
