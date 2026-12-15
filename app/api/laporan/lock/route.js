import { authed, json, err, body } from '@/lib/http';
import { can, getAccess, reqCtx } from '@/lib/access';
import { REPORT, GROUPS } from '@/lib/report-const';
import { lockReport, reopenReport } from '@/lib/report';

/* Kunci periode laporan bulanan (snapshot + SHA-256) atau buka kunci dengan alasan.
   Hak: svc.laporan.lock (ubah) DAN hak baca kelompok laporan yang dikunci (mis. INM hanya oleh pemegang akses Manajemen & Mutu). */
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  const def = REPORT[b.code];
  if (!def?.lockable) return err('Laporan ini tidak dapat dikunci.', 400);
  const menu = GROUPS[def.group].menu;
  if (!can(await getAccess(user, reqCtx(req)), menu, 'read')) return err('Tidak memiliki hak akses ke kelompok laporan ini.', 403, { code: 'ACC-403', menu });
  const r = b.action === 'reopen' ? await reopenReport(user, b.code, { period: String(b.period || ''), reason: b.reason })
    : await lockReport(user, b.code, { from: String(b.from || ''), to: String(b.to || ''), note: b.note });
  return r.error ? err(r.error, 400, r.field ? { field: r.field } : {}) : json(r);
}, { menu: 'svc.laporan.lock', action: 'write' });
