import { authed, json, err, body } from '@/lib/http';
import * as D from '@/lib/ddd';

/* Klasifikasi ATC › DDD & Alert: aturan DDD WHO + dosis maksimum (KFT), pengaturan alert, analitik EPO (DU90%) */
const run = fn => async (req, ctx) => { try { return json(await fn(req, ctx)); } catch (e) { if (e instanceof D.DddError) return err(e.message, e.status, e.extra); throw e; } };
export const GET = authed(run(async req => {
  const sp = req.nextUrl.searchParams;
  return sp.get('view') === 'usage' ? D.usage({ from: sp.get('from'), to: sp.get('to') }) : D.listRules({ q: sp.get('q') || '' });
}), 'master.pharmacy.atc');
export const POST = authed(run(async (req, { user }) => { const b = await body(req); return b.settings ? D.saveSettings(user, b.settings) : D.saveRule(user, b); }), 'master.pharmacy.atc');
export const DELETE = authed(run(async req => { const sp = req.nextUrl.searchParams; return D.deleteRule(String(sp.get('atc') || '').toUpperCase(), sp.get('route') || ''); }), 'master.pharmacy.atc');
