import { wlRoute, json } from '@/lib/wl-http';
import { q } from '@/lib/db';
import { audits, saveAudit, retractAudit, units, types } from '@/lib/ppi';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => {
  const s = new URL(req.url).searchParams;
  const [data, u, t] = await Promise.all([audits({ type: s.get('type') || '', from: s.get('from'), to: s.get('to') }), units(), types()]);
  const forms = await q(`SELECT type_code, id, version, title, items FROM ppi.form_def WHERE phase = 'audit' AND status = 'ACTIVE'`);
  return json({ ...data, units: u, types: t.filter(x => x.kind === 'PROGRAM' && x.active), forms });
}, ['svc.ppi.program']);
export const POST = wlRoute(async (req, { user }) => {
  const b = await body(req);
  return json(b.action === 'retract' ? await retractAudit(user, b.id, b.reason) : await saveAudit(user, b));
}, ['svc.ppi.program'], 'write');
