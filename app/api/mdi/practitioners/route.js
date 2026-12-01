import { wlRoute, json, err } from '@/lib/wl-http';
import * as D from '@/lib/mdi';
const body = async req => { try { return await req.json(); } catch { return {}; } };
const sp = req => Object.fromEntries(new URL(req.url).searchParams);
export const GET = wlRoute(async req => { const s = sp(req); if (s.meta) return json({ stats: await D.practitionerStats(), orgs: await D.orgOptions(), professions: D.PROFESSIONS, status: D.integrationStatus() }); return json(await D.practitioners(s)); }, [D.MENU.nakes]);
export const POST = wlRoute(async (req, { user }) => { const b = await body(req);
  if (b.action === 'ihs_lookup') return json(await D.lookupIhs(user, b.ids || []));
  if (b.action === 'ihs_manual') return json(await D.setIhsManual(user, b.id, b.ihs));
  return json(await D.savePractitioner(user, b)); }, [D.MENU.nakes]);
