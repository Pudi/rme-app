import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { params, can }) => {
  const d = String(params.dept).toUpperCase(); if (!C.DEPT_MENU[d] || !can(C.DEPT_MENU[d], 'read')) return err('Tidak memiliki hak akses unit ini.', 403);
  const s = new URL(req.url).searchParams;
  return json({ ...(await C.deptWorklist(d, { status: s.get('status') || 'open', q: s.get('q') || '', date: s.get('date') || '' })), dept: d, label: C.DEPT_LABEL[d], categories: C.DEPT[d].map(c => [c, C.CATEGORY[c]]), can_write: can(C.DEPT_MENU[d], 'write') });
}, [M.lab, M.rad, M.other]);
