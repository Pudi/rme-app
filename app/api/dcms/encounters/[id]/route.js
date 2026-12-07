import { wlRoute, json, err } from '@/lib/wl-http';
import { body } from '@/lib/http';
import * as dc from '@/lib/dcms';

/* Hub persetujuan satu episode: status 4 domain, daftar consent, Consent Gate, preferensi privasi */
export const GET = wlRoute(async (req, { user, params, can }) => {
  if (new URL(req.url).searchParams.get('chip') === '1') return json(await dc.chip(params.id));
  return json(await dc.hub(user, params.id, can));
}, [dc.MENU.dashboard], 'read');

/* POST { action: 'create', template_code, … } | { action: 'emergency', reason, clinical_basis, … } */
export const POST = wlRoute(async (req, { user, params, can }) => {
  const b = await body(req);
  if (b.action === 'emergency') {
    if (!can(dc.MENU.emergency, 'write')) return err('Anda tidak berwenang mencatat pengecualian gawat darurat.', 403, { code: 'ACC-403' });
    return json(await dc.addException(user, params.id, b, can), 201);
  }
  if (!can(dc.MENU.sign, 'write')) return err('Anda tidak berwenang membuat persetujuan.', 403, { code: 'ACC-403' });
  return json(await dc.create(user, params.id, b, can), 201);
}, [dc.MENU.sign, dc.MENU.emergency], 'write');
