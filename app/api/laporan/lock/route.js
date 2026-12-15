import { authed, json, err, body } from '@/lib/http';
import { REPORT } from '@/lib/report-const';
import { lockReport, reopenReport } from '@/lib/report';

/* Kunci periode laporan bulanan (snapshot + SHA-256) atau buka kunci dengan alasan. Hak: svc.laporan.lock (ubah). */
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  if (!REPORT[b.code]?.lockable) return err('Laporan ini tidak dapat dikunci.', 400);
  const r = b.action === 'reopen' ? await reopenReport(user, b.code, { period: String(b.period || ''), reason: b.reason })
    : await lockReport(user, b.code, { from: String(b.from || ''), to: String(b.to || ''), note: b.note });
  return r.error ? err(r.error, 400, r.field ? { field: r.field } : {}) : json(r);
}, { menu: 'svc.laporan.lock', action: 'write' });
