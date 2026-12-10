import { wlRoute, json } from '@/lib/wl-http';
import { report, lockPeriod, units } from '@/lib/ppi';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => {
  const s = new URL(req.url).searchParams;
  const period = s.get('period') || new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }).slice(0, 7);
  return json({ ...(await report(period, s.get('unit') || '')), units: await units() });
}, ['svc.ppi.report']);
export const POST = wlRoute(async (req, { user }) => { const b = await body(req); return json(await lockPeriod(user, b.period, b.note, !!b.revision)); }, ['svc.ppi.report.lock'], 'write');
