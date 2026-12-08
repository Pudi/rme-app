import { wlRoute, json } from '@/lib/wl-http';
import { body } from '@/lib/http';
import * as hd from '@/lib/hdm';

/* Admin template surat HDM + impor PDF/ZIP (teks diekstrak di browser) */
export const GET = wlRoute(async req => {
  const s = new URL(req.url).searchParams;
  if (s.get('version')) return json(await hd.templateVersion(s.get('version')));
  return json(await hd.templateAdmin());
}, [hd.MENU.template], 'read');

export const POST = wlRoute(async (req, { user }) => {
  const b = await body(req);
  if (b.action === 'import_analyze') return json(await hd.importAnalyze(b.files));
  return json(await hd.templateAction(user, b));
}, [hd.MENU.template], 'write');
