/* SIM-Farmasi — harga acuan e-Katalog LKPP (v0.107.0). Logika murni (tanpa DB & jaringan) agar dapat diuji.
   Jalur utama = IMPOR berkas (CSV/JSON hasil unduhan e-Katalog/ekspor pengadaan); jalur API hanya adaptor opsional (lib/inv-ekat.js) yang memakai pengurai yang sama.
   Nama kolom dikenali lewat daftar sinonim (Indonesia/Inggris) karena format ekspor e-Katalog berubah-ubah — kolom wajib: kode produk dan harga. */

const ALIAS = {
  ekatalog_code: ['ekatalog_code', 'kode_ekatalog', 'kode_e_katalog', 'kode_produk', 'kode_barang', 'product_code', 'kode', 'id_produk', 'id_produk_ekatalog', 'no_produk'],
  product_name: ['product_name', 'nama_produk', 'nama_barang', 'nama_obat', 'nama', 'name', 'deskripsi'],
  manufacturer: ['manufacturer', 'nama_manufaktur', 'manufaktur', 'produsen', 'pabrik', 'nama_pabrikan'],
  supplier: ['supplier', 'penyedia', 'nama_penyedia', 'distributor', 'pbf', 'nama_pbf', 'vendor'],
  price: ['price', 'harga', 'harga_satuan', 'harga_tayang', 'harga_satuan_produk', 'unit_price', 'harga_terendah'],
  unit: ['unit', 'satuan', 'uom', 'kemasan'],
  valid_from: ['valid_from', 'berlaku_mulai', 'tanggal_mulai', 'tgl_mulai', 'mulai_berlaku', 'start_date', 'tanggal_tayang'],
  valid_to: ['valid_to', 'berlaku_sampai', 'tanggal_akhir', 'tgl_akhir', 'akhir_berlaku', 'end_date', 'masa_berlaku', 'berlaku_hingga'],
};
const norm = h => String(h ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const FIELD_OF = (() => { const m = new Map(); for (const [f, list] of Object.entries(ALIAS)) for (const a of list) if (!m.has(a)) m.set(a, f); return m; })();

/* Angka rupiah: "1.234.567,50" | "1,234,567.50" | "Rp 12.500" | "12500" | "12500.5" */
export function parsePrice(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : NaN;
  let s = String(v ?? '').replace(/rp\.?/i, '').replace(/\s/g, '');
  if (!s || !/^[\d.,]+$/.test(s)) return NaN;
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ',', thou = dec === '.' ? ',' : '.';
    s = s.split(thou).join('').replace(dec, '.');
  } else if (lastComma >= 0) s = /,\d{1,2}$/.test(s) && s.split(',').length === 2 ? s.replace(',', '.') : s.split(',').join('');
  else if (lastDot >= 0) s = /\.\d{1,2}$/.test(s) && s.split('.').length === 2 ? s : s.split('.').join('');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}
/* Tanggal: 2026-12-31 | 31/12/2026 | 31-12-2026 | 31 Des 2026 → 'YYYY-MM-DD' atau null */
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, aug: 8, ags: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 };
export function parseDate(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  let y, m, d, x;
  if ((x = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) [y, m, d] = [x[1], x[2], x[3]];
  else if ((x = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(s))) [d, m, y] = [x[1], x[2], x[3]];
  else if ((x = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})/.exec(s)) && MON[x[2]]) [d, m, y] = [x[1], String(MON[x[2]]), x[3]];
  else return null;
  y = Number(y); m = Number(m); d = Number(d);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/* CSV sederhana tetapi benar: tanda kutip, pemisah , ; tab (terdeteksi dari baris pertama), baris kosong diabaikan */
export function parseCsv(text) {
  const t = String(text ?? '').replace(/^\uFEFF/, '');
  const first = t.split(/\r?\n/, 1)[0] || '';
  const count = c => (first.match(new RegExp(c === '\t' ? '\\t' : `\\${c}`, 'g')) || []).length;
  const sep = [';', ',', '\t'].map(c => [c, count(c)]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some(x => x.trim() !== '')) rows.push(row);
  return rows;
}

/* text: CSV atau JSON (larik objek, atau { data|items|result: [...] }). → { rows, bad: [{line, reason}], columns: {field: namaKolomAsli}, missing: [field wajib yang tak ditemukan] } */
export function parseEkatalog(text, { max = 20000 } = {}) {
  const raw = String(text ?? '').trim();
  let objs;
  if (/^[[{]/.test(raw)) {
    let j; try { j = JSON.parse(raw); } catch { return { rows: [], bad: [{ line: 1, reason: 'JSON tidak valid.' }], columns: {}, missing: ['ekatalog_code', 'price'] }; }
    objs = Array.isArray(j) ? j : j?.data || j?.items?.data || j?.items || j?.result || [];
    if (!Array.isArray(objs)) objs = [];
  } else {
    const grid = parseCsv(raw);
    if (grid.length < 2) return { rows: [], bad: [], columns: {}, missing: ['ekatalog_code', 'price'] };
    const head = grid[0];
    objs = grid.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  }
  const colOf = {}, columns = {};
  const keys = objs.length ? Object.keys(objs[0]) : [];
  for (const k of keys) { const f = FIELD_OF.get(norm(k)); if (f && !colOf[f]) { colOf[f] = k; columns[f] = k; } }
  const missing = ['ekatalog_code', 'price'].filter(f => !colOf[f]);
  if (missing.length) return { rows: [], bad: [], columns, missing };
  const rows = [], bad = [];
  objs.slice(0, max).forEach((o, i) => {
    const line = i + 2, get = f => (colOf[f] ? o[colOf[f]] : '');
    const code = String(get('ekatalog_code') ?? '').trim().slice(0, 60), price = parsePrice(get('price'));
    if (!code) return bad.push({ line, reason: 'kode produk kosong' });
    if (!Number.isFinite(price)) return bad.push({ line, reason: `harga tidak valid (${String(get('price')).slice(0, 20)})` });
    const vf = parseDate(get('valid_from')), vt = parseDate(get('valid_to'));
    if (get('valid_from') && !vf) return bad.push({ line, reason: 'tanggal mulai tidak dikenali' });
    if (get('valid_to') && !vt) return bad.push({ line, reason: 'tanggal akhir tidak dikenali' });
    if (vf && vt && vt < vf) return bad.push({ line, reason: 'tanggal akhir sebelum tanggal mulai' });
    rows.push({ ekatalog_code: code, product_name: String(get('product_name') ?? '').trim().slice(0, 300), manufacturer: String(get('manufacturer') ?? '').trim().slice(0, 160), supplier: String(get('supplier') ?? '').trim().slice(0, 160),
      price, unit: String(get('unit') ?? '').trim().slice(0, 30), valid_from: vf, valid_to: vt });
  });
  if (objs.length > max) bad.push({ line: max + 2, reason: `hanya ${max} baris pertama diproses` });
  return { rows, bad, columns, missing: [] };
}

/* Harga acuan yang berlaku pada tanggal tertentu dari daftar harga satu kode: terendah di antara yang berlaku; tanpa yang berlaku → terbaru. */
export function referencePrice(list, on = new Date().toISOString().slice(0, 10)) {
  const valid = list.filter(p => (!p.valid_from || p.valid_from <= on) && (!p.valid_to || p.valid_to >= on));
  if (valid.length) { const m = valid.reduce((a, b) => (b.price < a.price ? b : a)); return { ...m, state: 'berlaku' }; }
  if (!list.length) return null;
  const latest = [...list].sort((a, b) => String(b.valid_to || b.valid_from || '').localeCompare(String(a.valid_to || a.valid_from || '')))[0];
  return { ...latest, state: 'kedaluwarsa' };
}
/* Bandingkan harga PO dengan acuan. toleransi: persen di atas acuan yang masih wajar. */
export function comparePrice(price, ref, tolPct = 0) {
  if (!ref) return { level: 'none', diff_pct: null };
  if (price == null || price === '' || !(Number(price) >= 0)) return { level: 'ref', diff_pct: null, ref_price: ref.price, supplier: ref.supplier, state: ref.state }; // harga belum diisi: tampilkan acuan saja
  const diff = ref.price > 0 ? (Number(price) - ref.price) / ref.price * 100 : 0;
  const d = Math.round(diff * 10) / 10;
  const level = ref.state === 'kedaluwarsa' ? 'stale' : d > tolPct + 0.0001 ? 'above' : d < -0.0001 ? 'below' : 'ok';
  return { level, diff_pct: d, ref_price: ref.price, supplier: ref.supplier, state: ref.state };
}
