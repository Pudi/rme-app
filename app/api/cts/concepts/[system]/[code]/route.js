import { authed, json, err } from '@/lib/http';
import { canAny, conceptDetail, getSystem } from '@/lib/cts';

// FR-005/006: detail konsep — display, sinonim, status, versi, sumber, hierarki induk/turunan, mapping
export const GET = authed(async (req, { user, params }) => {
  const s = await getSystem(params.system);
  if (!s) return err('Sistem tidak ditemukan.', 404);
  if (!(await canAny(req, user, ['master.cts.search', s.menu_code, 'master.cts.mapping', 'master.cts.valueset', ...(s.code === 'KEMKES' ? ['master.cts.loinc'] : [])]))) return err('Tidak memiliki hak akses.', 403, { code: 'ACC-403' });
  const d = await conceptDetail(s.code, decodeURIComponent(params.code));
  return d ? json(d) : err('Konsep tidak ditemukan.', 404);
});
