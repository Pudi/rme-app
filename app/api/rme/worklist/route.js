import { wlRoute, json, MENU } from '@/lib/wl-http';
import { worklist, audit } from '@/lib/worklist';

/* GET ?unit=&status=&q=&dpjp=&esi=&payer=&page=&limit=  | &format=csv (ekspor, diaudit) */
export const GET = wlRoute(async (req, { user, can }) => {
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const csv = sp.format === 'csv' || sp.format === 'print';
  const d = await worklist(user, sp.unit, { ...sp, all: csv }, { showClinical: can(MENU.status) || can(MENU.assign) });
  if (sp.format === 'csv' || sp.format === 'print') {
    await audit(user.id, sp.format === 'csv' ? 'EXPORT_WORKLIST' : 'PRINT_WORKLIST', { unitKey: d.unit.key, detail: { rows: d.items.length, status: sp.status || 'all' } });
    if (sp.format === 'print') return json(d);
    const cols = d.unit.type === 'IGD' ? [['encounter_number', 'No. Kunjungan'], ['name', 'Nama'], ['mrn', 'No. RM'], ['sex', 'JK'], ['age', 'Umur'], ['esi', 'ESI'], ['arrival_at', 'Waktu Datang'], ['status_label', 'Status'], ['dpjp', 'DPJP'], ['payer', 'Penjamin']]
      : d.unit.type === 'RJ' ? [['queue_number', 'Antrean'], ['name', 'Nama'], ['mrn', 'No. RM'], ['age', 'Umur'], ['dpjp', 'Dokter'], ['time', 'Waktu'], ['status_label', 'Status'], ['payer', 'Penjamin']]
      : [['name', 'Nama'], ['mrn', 'No. RM'], ['room', 'Kamar'], ['bed', 'Bed'], ['class_code', 'Kelas'], ['dpjp', 'DPJP'], ['admitted_at', 'Tgl Masuk'], ['los_days', 'LOS (hari)'], ['status_label', 'Status'], ['payer', 'Penjamin']];
    const esc = v => { const s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const body = '﻿' + [cols.map(c => c[1]).join(','), ...d.items.map(r => cols.map(c => esc(r[c[0]])).join(','))].join('\n');
    return new Response(body, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="worklist-${d.unit.code}-${new Date().toISOString().slice(0, 10)}.csv"`, 'cache-control': 'no-store' } });
  }
  return json({ ...d, can: { status: can(MENU.status, 'write'), assign: can(MENU.assign, 'write'), breakglass: can(MENU.breakglass, 'write') } });
});
