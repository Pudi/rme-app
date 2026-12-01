/* Utilitas CSV sisi browser: parse (pemisah , atau ; otomatis, mendukung kutip) dan unduh. cols = [[header, field], ...] */
export function parseCsv(text, cols) {
  const first = text.split(/\r?\n/)[0] || ''; const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else cur += ch;
  }
  row.push(cur); if (row.some(x => x.trim())) rows.push(row);
  const head = (rows.shift() || []).map(h => h.replace(/^﻿/, '').trim().toLowerCase().replace(/\s+/g, '_'));
  const map = head.map(h => cols.find(([id, f]) => id === h || f === h)?.[1] || null);
  return { rows: rows.map(r => Object.fromEntries(map.map((f, i) => [f, (r[i] ?? '').trim()]).filter(([f, v]) => f && v !== ''))), unknown: head.filter((h, i) => !map[i]) };
}
export const csvCell = v => { const t = v == null ? '' : String(v); return /[",;\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export const toCsv = (cols, rows) => [cols.map(c => c[0]).join(','), ...rows.map(r => cols.map(([, f]) => csvCell(r[f])).join(','))].join('\n');
export function download(name, text) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
