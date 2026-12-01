import 'server-only';
import { authed, json, err, clientIp } from './http';
import { one, q } from './db';
import { can, getAccess, reqCtx } from './access';
import { WlError, MENU } from './worklist';

/* Route Patient Worklist: login + hak salah satu menu. Otorisasi episode dilakukan lagi di lapisan layanan. */
export function wlRoute(handler, menus = [MENU.worklist], action = null) {
  return authed(async (req, ctx) => {
    const act = action || (['GET', 'HEAD'].includes(req.method) ? 'read' : 'write');
    const access = await getAccess(ctx.user, reqCtx(req));
    const c = (m, a = 'read') => can(access, m, a);
    if (!menus.some(m => c(m, act))) return err(act === 'write' ? 'Anda tidak memiliki kewenangan untuk aksi ini.' : 'Tidak memiliki hak akses.', 403, { code: 'ACC-403' });
    // Idempotensi kiriman ulang dari antrean offline perangkat (lib/offline.js): kunci yang sama → respons yang sama, tanpa mencatat ganda
    const idem = act === 'write' ? req.headers.get('x-idempotency-key') : null;
    if (idem) {
      if (!/^[\w-]{8,80}$/.test(idem)) return err('Kunci idempotensi tidak valid.', 400);
      const prev = await one(`SELECT status, response FROM offline_request_log WHERE key = $1 AND user_id = $2`, [idem, ctx.user.id]);
      if (prev) return json(prev.response, prev.status);
    }
    try {
      const res = await handler(req, { ...ctx, can: c, ip: clientIp(req), offlineQueuedAt: req.headers.get('x-rme-queued-at') || null, prefetch: req.headers.get('x-rme-prefetch') === '1' });
      if (idem && res.status < 500) {
        const body = await res.clone().json().catch(() => null);
        await q(`INSERT INTO offline_request_log (key, user_id, path, status, response, queued_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (key) DO NOTHING`,
          [idem, ctx.user.id, new URL(req.url).pathname, res.status, JSON.stringify(body), req.headers.get('x-rme-queued-at') || null]).catch(() => {});
      }
      return res;
    }
    catch (e) { if (e instanceof WlError) return err(e.message, e.status, e.extra); throw e; }
  });
}
export { json, err, MENU };
