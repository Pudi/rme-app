import { api } from './client';

/* Router cetak di browser (loket/IGD).
   - Workstation: nama perangkat loket (mis. LOKET-1) disimpan di browser ini; pemetaan printer disimpan di server per workstation.
   - Gelang: server memilih tujuan sesuai jenis kelamin pasien (L → printer gelang biru, P → printer gelang pink, anak → gelang anak bila ada)
     lalu mengirim ZPL langsung ke printer lewat QZ Tray (aplikasi kecil di PC loket) — tanpa dialog cetak.
   - Tanpa QZ Tray / dokumen A5 (SEP, SKDP, bukti): halaman cetak dibuka dengan petunjuk printer tujuan. */
const WS_KEY = 'rme-workstation';
const QZ_SRC = 'https://cdn.jsdelivr.net/npm/qz-tray@2.2.4/qz-tray.js';

export function getWorkstation() { try { return localStorage.getItem(WS_KEY) || ''; } catch { return ''; } }
export function setWorkstation(v) { try { localStorage.setItem(WS_KEY, String(v || '').trim().toUpperCase()); } catch { /* mode privat */ } }

let qzLoading = null;
function loadQz() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Hanya di browser'));
  if (window.qz) return Promise.resolve(window.qz);
  qzLoading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = QZ_SRC; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = () => (window.qz ? resolve(window.qz) : reject(new Error('Pustaka QZ Tray tidak tersedia')));
    s.onerror = () => { qzLoading = null; reject(new Error('Pustaka QZ Tray gagal dimuat (periksa koneksi)')); };
    document.head.appendChild(s);
  });
  return qzLoading;
}
export async function qzConnect() {
  const qz = await loadQz();
  if (!qz.websocket.isActive()) {
    try { await qz.websocket.connect({ retries: 1, delay: 1 }); }
    catch { throw new Error('QZ Tray tidak berjalan di PC ini. Jalankan QZ Tray atau gunakan metode dialog browser.'); }
  }
  return qz;
}
export async function detectPrinters() { const qz = await qzConnect(); const list = await qz.printers.find(); return Array.isArray(list) ? list : [list]; }

/* Usulan pemetaan otomatis dari nama printer di sistem operasi.
   Saran penamaan printer di Windows: "GELANG BIRU", "GELANG PINK", "GELANG ANAK", "STRUK LOKET", "A5 LOKET". */
const HINT = {
  gelang_l: /(biru|blue|laki|male|\bcowo)/i,
  gelang_p: /(pink|merah ?muda|perempuan|female|\bcewe)/i,
  gelang_anak: /(anak|child|kids?|kuning|yellow)/i,
  bukti: /(struk|thermal|receipt|\bpos\b|tm-?t\d|58mm|80mm)/i,
  sep: /(\bsep\b|a5|laser|inkjet|lx-?\d|dot ?matrix)/i,
  skdp: /(skdp|kontrol|a5|laser|inkjet)/i,
};
export function suggestMapping(printers) {
  const out = {};
  for (const [purpose, re] of Object.entries(HINT)) {
    const used = new Set(Object.values(out).filter((_, i) => i < 3)); // printer gelang tidak dipakai ganda
    const hit = printers.find(n => re.test(n) && !(purpose.startsWith('gelang') && used.has(n)));
    if (hit) out[purpose] = hit;
  }
  return out;
}

const url = (kind, id, printer) => `/cetak/${kind}/${id}${printer ? `?printer=${encodeURIComponent(printer)}` : ''}`;

/* Cetak dokumen. Hasil: { via: 'qz'|'browser', printer, purpose } */
export async function printDoc(kind, id) {
  const ws = getWorkstation();
  let meta = null;
  try { meta = await api(`/api/reg/print?kind=${kind}&id=${encodeURIComponent(id)}&ws=${encodeURIComponent(ws)}`, 'GET', undefined, { background: true }); } catch { /* fallback */ }
  const d = meta?.device;
  if (d?.method === 'qz' && meta?.zpl) {
    try {
      const qz = await qzConnect();
      await qz.print(qz.configs.create(d.printer_name), [{ type: 'raw', format: 'command', flavor: 'plain', data: meta.zpl }]);
      return { via: 'qz', printer: d.printer_name, purpose: meta.purposes?.[0] };
    } catch (e) {
      window.open(url(kind, id, d.printer_name), '_blank', 'noopener');
      return { via: 'browser', printer: d.printer_name, error: e.message };
    }
  }
  window.open(url(kind, id, d?.printer_name), '_blank', 'noopener');
  return { via: 'browser', printer: d?.printer_name || null, purpose: meta?.purposes?.[0], unmapped: !d };
}
