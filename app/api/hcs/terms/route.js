import { wlRoute, json } from '@/lib/wl-http';
import * as H from '@/lib/hcs';
import { MENU_TINDAKAN } from '@/scripts/hcs-const.mjs';

/* Picker ICD-9-CM / KPTL (Clinical Terminology) dan saran KPTL dari mapping resmi SATUSEHAT ICD-9-CM → KPTL */
export const GET = wlRoute(async req => {
  const sp = new URL(req.url).searchParams;
  if (sp.has('kptl_for')) return json(await H.kptlFor(sp.get('kptl_for')));
  return json(await H.searchTerms({ system: sp.get('system') || 'ICD9CM', q: sp.get('q') || '' }));
}, [MENU_TINDAKAN]);
