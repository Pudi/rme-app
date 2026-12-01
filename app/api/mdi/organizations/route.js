import { wlRoute, json, err } from '@/lib/wl-http';
import * as D from '@/lib/mdi';
const body = async req => { try { return await req.json(); } catch { return {}; } };
const sp = req => Object.fromEntries(new URL(req.url).searchParams);
export const GET = wlRoute(async req => { const s = sp(req); if (s.meta) return json({ units: await D.unitOptions(), status: D.integrationStatus() }); return json(await D.organizations()); }, [D.MENU.org, D.MENU.nakes]);
export const POST = wlRoute(async (req, { user }) => { const b = await body(req);
  if (b.action === 'queue') return json(await D.queueOrganizations(user, b.ids || []));
  if (b.action === 'pull') return json(await D.pullOrganizations(user));
  return json(await D.saveOrganization(user, b)); }, [D.MENU.org]);
