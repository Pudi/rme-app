import { authed, json, err, body } from '@/lib/http';
import { saveManual } from '@/lib/report';

/* Input manual indikator mutu yang belum bersumber dari RME (INM 3, 11, 12, 13). Hak: Manajemen & Mutu (ubah). */
export const POST = authed(async (req, { user }) => {
  const r = await saveManual(user, await body(req));
  return r.error ? err(r.error, 400, r.field ? { field: r.field } : {}) : json(r);
}, { menu: 'svc.laporan.mgmt', action: 'write' });
