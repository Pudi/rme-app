import { wlRoute, json, err } from '@/lib/wl-http';
import * as D from '@/lib/mdc';
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { params }) => {
  const c = await D.getConnection(params.unit);
  if (!c) return err('Unit alat tidak ditemukan.', 404);
  return json({ connection: c, preset: D.presetMapping(c.domain || 'VITAL'), messages: await D.messages({ unit: params.unit, limit: 30 }) });
}, [D.MENU_MDC]);
export const POST = wlRoute(async (req, { user, params }) => {
  const b = await body(req);
  if (b.action === 'save') return json(await D.saveConnection(user, params.unit, b));
  if (b.action === 'token') return json(await D.rotateToken(user, params.unit));
  if (b.action === 'revoke') return json(await D.revokeToken(user, params.unit));
  if (b.action === 'dry_run') return json(await D.dryRun(params.unit, b));
  return err('Aksi tidak dikenal.');
}, [D.MENU_MDC]);
