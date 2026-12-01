import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const POST = wlRoute(async (req, { user, params, can }) => {
  const d = String(params.dept).toUpperCase(); if (!C.DEPT_MENU[d] || !can(C.DEPT_MENU[d], 'write')) return err('Anda tidak memiliki kewenangan untuk unit ini.', 403);
  const b = await body(req);
  if (b.action === 'cancel') return json(await C.cancelServiceOrder(user, params.orderId, b.reason, true));
  return json(await C.deptAction(user, d, params.orderId, b));
}, [M.lab, M.rad, M.other], 'write');
