/* Etiket obat farmasi (TRES · E) — satu sumber tata letak untuk halaman cetak browser & cetak langsung QZ Tray (printer direct thermal).
   Modul murni (tanpa akses server/browser) agar dapat dipakai halaman server maupun komponen klien. */

import { rm7 } from './mrn';
import { labelItems } from './etiket-racik';
import { etiketSigna } from './signa-id';
import { rxItemCode, qrSvg } from './inv-qr';

export const LABEL_SIZES = [
  { id: '58x40', w: 58, h: 40, label: '58 × 40 mm (umum)' },
  { id: '50x30', w: 50, h: 30, label: '50 × 30 mm (kecil)' },
  { id: '70x50', w: 70, h: 50, label: '70 × 50 mm' },
  { id: '80x50', w: 80, h: 50, label: '80 × 50 mm (lebar)' },
];
export const sizeOf = id => LABEL_SIZES.find(s => s.id === id) || LABEL_SIZES[0];

const LUAR = /(topik|luar|kulit|mata|telinga|hidung|inhal|nebul|supp|rekt|vagin|tetes|salep|krim|gel\b)/i;
const SUNTIK = /(inj|infus|suntik|intravena|\biv\b|\bim\b|\bsc\b|ampul|vial)/i;
/* Etiket putih = obat dalam (oral), etiket biru = obat luar DAN obat suntik (blueprint SIM-Farmasi bab 4: injeksi berlabel biru; v0.106.0 — dulu injeksi diperlakukan sebagai obat dalam) */
export const labelKind = (route, form) => { const t = `${route || ''} ${form || ''}`; return LUAR.test(t) ? 'luar' : SUNTIK.test(t) ? 'suntik' : 'dalam'; };

/* "3x1" → "3 × sehari 1 tablet"; selain pola baku, signa ditampilkan apa adanya */
export function signaText(signa, unit) {
  const s = String(signa || '').trim();
  const m = s.match(/^(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?|½|1\/2)\s*(.*)$/i);
  if (!m) return { main: s, times: '' };
  const n = Number(m[1]);
  const dose = m[2].replace(',', '.').replace('1/2', '½');
  const rest = m[3].trim();
  // Petunjuk waktu hanya bila signa tidak menyebut waktu sendiri (mis. "1x1 malam")
  const times = /(pagi|siang|sore|malam|jam|tidur)/i.test(rest) ? '' : ({ 2: 'pagi · malam', 3: 'pagi · siang · malam', 4: 'tiap 6 jam' }[n] || '');
  return { main: `${n} × sehari ${dose} ${(unit || '').toLowerCase()}`.trim() + (rest ? ` ${rest}` : ''), times };
}

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = n => String(n).padStart(2, '0');
// Tanggal lahir: string ISO (JSON klien) atau objek Date (driver pg di server)
const ymd = d => (d instanceof Date ? `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}` : String(d).slice(0, 10));
const fmtD = d => (d ? new Date(`${ymd(d)}T00:00:00`).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-');
const fmtT = t => (t ? new Date(t).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: '2-digit', year: '2-digit' }) : '');

export { labelItems };

/* Satu etiket per item obat. CSS memakai satuan mm agar ukuran fisik tepat di printer thermal (203 dpi). */
export function labelCss(w, h) {
  const fs = Math.max(6.5, Math.min(8.5, w / 7.5));
  return `.et{box-sizing:border-box;width:${w}mm;height:${h}mm;padding:1.6mm 2mm;font:${fs}pt/1.2 Arial,Helvetica,sans-serif;color:#000;background:#fff;display:flex;flex-direction:column;gap:.5mm;overflow:hidden;page-break-after:always;break-after:page}
.et:last-child{page-break-after:auto;break-after:auto}
.et *{margin:0;box-sizing:border-box}
.et-h{display:flex;justify-content:space-between;gap:1mm;border-bottom:.3mm solid #000;padding-bottom:.4mm;font-weight:700;font-size:.92em}
.et-h small{font-weight:400;white-space:nowrap}
.et-p{display:flex;justify-content:space-between;gap:1mm;font-size:.95em}
.et-p b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.et-d{font-weight:700;font-size:1.02em;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.et-s{font-weight:800;font-size:1.45em;line-height:1.1;text-align:center;border:.35mm solid #000;border-radius:1mm;padding:.6mm 1mm;flex:1 1 auto;display:flex;flex-direction:column;justify-content:center}
.et-s small{display:block;font-size:.58em;font-weight:600}
.et-f{display:flex;justify-content:space-between;gap:1mm;font-size:.85em;align-items:flex-end}
.et-f b{border:.3mm solid #000;padding:0 .8mm;border-radius:.6mm;white-space:nowrap}
.et.luar .et-f b,.et.suntik .et-f b{background:#000;color:#fff}
.et-x{font-size:.82em;display:flex;justify-content:space-between;gap:1mm}
.et-s.sm{font-size:1.1em}.et-s.xs{font-size:.9em}.et-s.pend{border-style:dashed}
.et-dq{display:flex;gap:1mm;align-items:flex-start}.et-dq .et-d{flex:1 1 auto;min-width:0}.et-q{flex:none;display:block}`;
}
export function labelHtml(d, opts = {}) {
  const { w = 58, h = 40, rs = 'RSUD R.T. NOTOPURO', unit = 'Instalasi Farmasi' } = opts;
  const items = labelItems(d.items, opts.items);
  return items.map(i => {
    const kind = labelKind(i.route, i.drug_form);
    // Teks etiket: teks final apoteker, atau terjemahan mesin signa → kalimat Indonesia (v0.106.0). Item yang butuh persetujuan diberi tanda putus-putus.
    const ts = etiketSigna(i.signa, { name: i.name, form: i.drug_form, unit: i.signa_unit ?? i.unit, route: i.route, atc: i.atc_code, highAlert: i.high_alert }, i.signa_final);
    const useEngine = ts.text && (ts.final || !ts.blocked);
    const sg = useEngine ? { main: ts.text, times: '' } : signaText(i.signa, i.signa_unit ?? i.unit);
    const sz = sg.main.length > 80 ? 'xs' : sg.main.length > 42 ? 'sm' : '';
    const shake = /(sirup|suspensi|emulsi)/i.test(`${i.drug_form || ''} ${i.name}`);
    const notes = [kind === 'luar' ? 'OBAT LUAR' : kind === 'suntik' ? 'OBAT SUNTIK' : 'OBAT DALAM', i.racik ? 'RACIKAN' : '', shake && !/kocok/i.test(sg.main) ? 'KOCOK DAHULU' : '', i.high_alert ? 'HIGH ALERT' : ''].filter(Boolean);
    const bt = Array.isArray(i.batches) && i.batches.length ? i.batches.slice(0, 2).map(b => `${esc(b.batch_no)} · ED ${esc(String(b.expiry).slice(5, 7))}/${esc(String(b.expiry).slice(0, 4))}`).join(' ; ') : '';
    return `<section class="et ${kind}">
<div class="et-h"><span>${esc(rs)}</span><small>${esc(unit)}</small></div>
<div class="et-p"><b>${esc(d.full_name)}</b><span>RM ${esc(rm7(d.mrn) || '-')}</span></div>
<div class="et-p"><span>Tgl lahir ${esc(fmtD(d.birth_date))}</span><span>${esc(d.number)} · ${esc(fmtT(d.created_at))}</span></div>
<div class="et-dq"><div class="et-d">${esc(i.name)} — ${esc(Number(i.qty))} ${esc(i.unit || '')}</div>${opts.qr === false || !d.number ? '' : qrSvg(rxItemCode(d.number, i.seq), { size: w < 55 ? 7.5 : 9 })}</div>
<div class="et-s ${sz}${ts.needsApproval && !useEngine ? ' pend' : ''}">${esc(sg.main)}${sg.times ? `<small>${esc(sg.times)}</small>` : ''}</div>
${bt ? `<div class="et-x"><span>Batch ${bt}</span></div>` : ''}
<div class="et-f"><span>${esc(i.note || i.route || '')}</span><span>${notes.map(n => `<b>${esc(n)}</b>`).join(' ')}</span></div>
</section>`;
  }).join('\n');
}
/* Dokumen HTML lengkap untuk QZ Tray (pixel/html) */
export function labelDocument(d, opts = {}) {
  const { w = 58, h = 40 } = opts;
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${w}mm ${h}mm;margin:0}html,body{margin:0;padding:0;background:#fff}${labelCss(w, h)}</style></head><body>${labelHtml(d, opts)}</body></html>`;
}
