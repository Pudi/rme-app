import { wlRoute, json, err } from '@/lib/wl-http';
import { workspace, act, printable, MENU } from '@/lib/dps';

const UUID = /^[0-9a-f-]{36}$/i;
const body = async req => { try { return await req.json(); } catch { return {}; } };

/* Workspace Pemulangan pada EHR (tab Status Pasien untuk rawat inap). ?print=<versi> → data cetak resume. */
export const GET = wlRoute(async (req, { user, params, can }) => {
  if (!UUID.test(params.id)) return err('ID episode tidak valid.', 400);
  const pv = new URL(req.url).searchParams.get('print');
  if (pv != null) return json(await printable(user, params.id, pv || null));
  return json(await workspace(user, params.id, { can }));
}, [MENU.plan, MENU.summary, MENU.dash]);

export const POST = wlRoute(async (req, { user, params, can }) => {
  if (!UUID.test(params.id)) return err('ID episode tidak valid.', 400);
  return json(await act(user, params.id, await body(req), { can }));
}, [MENU.plan, MENU.summary], 'write');
