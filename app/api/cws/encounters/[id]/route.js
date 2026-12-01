import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { user, params, can, prefetch }) => json({ ...(await C.workspace(user, params.id, { prefetch })),
  can: { cppt: can(M.cppt, 'write'), order: can(M.order, 'write'), discharge: can(M.discharge, 'write'), pathway: can(M.cp, 'read') } }), [M.worklist, M.breakglass]);
