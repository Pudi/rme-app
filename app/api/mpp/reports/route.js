import { mppRoute, json, err, deny } from '@/lib/mpp-http';
import { tx } from '@/lib/db';
import { report, today, auditQ } from '@/lib/mpp';

const D = /^\d{4}-\d{2}-\d{2}$/;
/* Laporan & analitik MPP (FR-012). format=csv = ekspor terkontrol (butuh hak tulis Laporan, dicatat di audit). */
export const GET = mppRoute(async (req, { user, can }) => {
  const sp = new URL(req.url).searchParams;
  const t = today();
  const from = D.test(sp.get('from') || '') ? sp.get('from') : t.slice(0, 8) + '01';
  const to = D.test(sp.get('to') || '') ? sp.get('to') : t;
  if (from > to) return err('Tanggal awal harus sebelum tanggal akhir.', 400, { field: 'from' });
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > 366) return err('Periode laporan maksimal 1 tahun.', 400, { field: 'from' });
  const data = await report({ from, to });
  if (sp.get('format') === 'csv') {
    if (!can('svc.mpp.report', 'write')) return deny('Ekspor data pasien hanya untuk pengguna dengan hak ekspor Laporan MPP.');
    const cols = ['encounter_number', 'mrn', 'full_name', 'ward', 'dpjp', 'payer', 'dx', 'admitted', 'discharged', 'los', 'expected', 'variance', 'target_source', 'edd', 'claim_pct', 'case_status'];
    const head = ['No. Episode', 'No. RM', 'Nama', 'Ruangan', 'DPJP', 'Penjamin', 'Dx Utama', 'Masuk', 'Pulang', 'LOS', 'Expected LOS', 'Variance', 'Sumber Target', 'EDD', 'Claim Readiness %', 'Status Case'];
    const esc = v => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const csv = '﻿' + [head.join(','), ...data.rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
    await tx([auditQ(user.id, 'REPORT_EXPORT', 'report', `${from}..${to}`, null, null, { rows: data.rows.length })]);
    return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="laporan-mpp-${from}-${to}.csv"` } });
  }
  return json(data);
}, ['svc.mpp.report']);
