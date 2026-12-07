import { wlRoute, json, err } from '@/lib/wl-http';
import { body } from '@/lib/http';
import * as dc from '@/lib/dcms';

export const GET = wlRoute(async (req, { user, params, can }) => {
  const d = await dc.detail(user, params.id, can);
  if (new URL(req.url).searchParams.get('events') === '1') d.events = await dc.recordEvents(params.id);
  return json(d);
}, [dc.MENU.dashboard], 'read');

/* Langkah wizard & siklus hidup. Setiap aksi tercatat di dcms.consent_event (append-only). */
export const POST = wlRoute(async (req, { user, params, can }) => {
  const b = await body(req);
  const id = params.id;
  const sign = can(dc.MENU.sign, 'write');
  switch (b.action) {
    case 'step': if (!sign) break; return json(await dc.saveStep(user, id, b, can));
    case 'decide': if (!sign) break; return json(await dc.decide(user, id, b, can));
    case 'auth': if (!sign) break; return json(await dc.authenticate(user, id, b, can, { ua: req.headers.get('user-agent') || '' }));
    case 'sign': if (!sign) break; return json(await dc.sign(user, id, b, can));
    case 'withdraw': if (!sign) break; return json(await dc.withdraw(user, id, b, can));
    case 'void': if (!sign) break; return json(await dc.voidDraft(user, id, b, can));
    case 'verify': return json(await dc.verify(id, { actor: String(user.id) }));
    case 'revoke': if (!can(dc.MENU.revoke, 'write')) break; return json(await dc.revoke(user, id, b, can));
    default: return err('Aksi tidak dikenal.', 400);
  }
  return err('Anda tidak berwenang untuk aksi ini.', 403, { code: 'ACC-403' });
}, [dc.MENU.sign, dc.MENU.revoke, dc.MENU.dashboard], 'read');
