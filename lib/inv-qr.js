/* SIM-Farmasi — kode QR etiket obat (v0.107.0). Modul murni (tanpa DB) agar dipakai halaman cetak server, cetak langsung QZ Tray (klien) dan pemindai BCMA.
   Isi QR hanya berisi nomor resep + nomor urut item + 2 karakter pemeriksa — TANPA data pribadi pasien. Format: F1.<nomor resep>.<seq>.<pemeriksa>
   Pemeriksa menangkap salah baca/ketik (bukan pengaman kriptografis); keabsahan tetap diperiksa di server terhadap data resep. */
import QRCode from 'qrcode';

export const RX_PREFIX = 'F1';
const chk = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 1296; return h.toString(36).toUpperCase().padStart(2, '0'); };

export function rxItemCode(number, seq) {
  const body = `${RX_PREFIX}.${String(number || '').trim()}.${Math.max(0, Number(seq) || 0)}`;
  return `${body}.${chk(body)}`;
}
/* → { number, seq } | { error: 'format' | 'checksum' } */
export function parseRxItemCode(raw) {
  const m = /^F1\.(.+)\.(\d{1,3})\.([0-9A-Z]{2})$/.exec(String(raw || '').trim().toUpperCase().replace(/^F1\./, 'F1.'));
  if (!m) return { error: 'format' };
  if (chk(`${RX_PREFIX}.${m[1]}.${Number(m[2])}`) !== m[3]) return { error: 'checksum' };
  return { number: m[1], seq: Number(m[2]) };
}

/* SVG QR sinkron (tanpa canvas) berukuran `size` mm — modul dirangkai jadi satu <path> agar ringan dan tajam di printer thermal */
export function qrSvg(text, { size = 9, ec = 'L', quiet = 1 } = {}) {
  const q = QRCode.create(String(text), { errorCorrectionLevel: ec });
  const n = q.modules.size, d = q.modules.data;
  let p = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (d[r * n + c]) p += `M${c} ${r}h1v1h-1z`;
  const v = n + quiet * 2;
  return `<svg class="et-q" xmlns="http://www.w3.org/2000/svg" viewBox="${-quiet} ${-quiet} ${v} ${v}" width="${size}mm" height="${size}mm" shape-rendering="crispEdges" role="img" aria-label="QR etiket"><path d="${p}" fill="#000"/></svg>`;
}
