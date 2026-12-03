import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
/* POST { data, reason }: koreksi pengkajian final (versi baru). DELETE: hapus draft milik sendiri. */
export const POST = wlRoute(async (req, { user, params }) => json(await C.amendAssessment(user, params.id, await body(req))), [M.cppt]);
export const DELETE = wlRoute(async (req, { user, params }) => json(await C.deleteAssessmentDraft(user, params.id)), [M.cppt]);
