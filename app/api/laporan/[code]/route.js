import { authed, json, err } from '@/lib/http';
import { can, getAccess, reqCtx } from '@/lib/access';
import { REPORT, GROUPS } from '@/lib/report-const';
import { runReport, toCsv, logExport, today } from '@/lib/report';

const D = /^\d{4}-\d{2}-\d{2}$/;
/* Jalankan satu laporan. ?from&to (YYYY-MM-DD). format=csv = ekspor (dicatat di log laporan);
   laporan berisi identitas pasien (inisial + No. RM) hanya boleh diekspor pemilik hak ubah kelompoknya. */
export const GET = authed(async (req, { user, params }) => {
  const def = REPORT[params.code];
  if (!def || def.link) return err('Laporan tidak ditemukan.', 404);
  const access = await getAccess(user, reqCtx(req));
  const menu = GROUPS[def.group].menu;
  if (!can(access, menu, 'read')) return err('Tidak memiliki hak akses ke laporan ini.', 403, { code: 'ACC-403', menu });
  const sp = new URL(req.url).searchParams;
  const t = today();
  const from = D.test(sp.get('from') || '') ? sp.get('from') : `${t.slice(0, 8)}01`;
  const to = D.test(sp.get('to') || '') ? sp.get('to') : t;
  if (from > to) return err('Tanggal awal harus sebelum tanggal akhir.', 400, { field: 'from' });
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 366) return err('Periode laporan maksimal 1 tahun.', 400, { field: 'from' });
  const data = await runReport(def.code, { from, to });
  if (sp.get('format') === 'csv') {
    if (def.pii && !can(access, menu, 'write')) return err('Ekspor laporan berisi identitas pasien hanya untuk pengguna dengan hak ubah kelompok laporan ini.', 403, { code: 'ACC-403' });
    await logExport(user, def.code, from, to, data.rows?.length || 0);
    return new Response(toCsv(def, data), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${def.code}-${from}-${to}.csv"` } });
  }
  return json(data);
});
