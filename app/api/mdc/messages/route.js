import { wlRoute, json, err } from '@/lib/wl-http';
import * as D from '@/lib/mdc';
const sp = req => Object.fromEntries(new URL(req.url).searchParams);
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => json(await D.messages(sp(req))), [D.MENU_MDC]);
export const POST = wlRoute(async (req, { user }) => { const b = await body(req); if (b.action === 'reject') return json(await D.rejectMessage(user, b.id, b.reason)); return err('Aksi tidak dikenal.'); }, [D.MENU_MDC]);
