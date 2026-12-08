/* HDM — render isi surat dari template + isian (murni; dipakai server untuk snapshot/cetak dan klien untuk pratinjau langsung) */
const MONTH_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const jakarta = (d = new Date()) => new Date(new Date(d).toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
export function fmtDate(v, locale = 'id-ID') {
  if (!v) return '';
  const s = String(v); const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : jakarta(v);
  if (Number.isNaN(d.getTime())) return s;
  return locale === 'en-US' ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }) : `${String(d.getDate()).padStart(2, '0')} ${MONTH_ID[d.getMonth()]} ${d.getFullYear()}`;
}
/* ---------- Render isi surat (dipakai pratinjau, snapshot & cetak) ---------- */
export const PH = /\{\{(\w+)\}\}/g;
function display(f, v, locale) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '';
  if (Array.isArray(v)) return v.join(', ');
  if (f?.type === 'date') return fmtDate(v, locale);
  return String(v);
}
export function render(content, form = {}) {
  const loc = content.locale || 'id-ID';
  const byKey = Object.fromEntries((content.fields || []).map(f => [f.key, f]));
  const used = new Set();
  const fill = s => String(s || '').replace(PH, (_, k) => { used.add(k); return display(byKey[k], form[k], loc) || '……………'; });
  const opening = fill(content.opening); const body = (content.body || []).map(fill); const closing = fill(content.closing);
  const rows = (content.fields || []).filter(f => !used.has(f.key)).map(f => ({ key: f.key, label: f.label, value: display(f, form[f.key], loc) }));
  return { title: content.title, locale: loc, opening, rows, body, closing, signer: content.signer || {}, form_code: content.form_code || null };
}

