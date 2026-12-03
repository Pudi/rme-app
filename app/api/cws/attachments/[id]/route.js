import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
import * as S from '@/lib/cws-soap';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
/* Unduh/tampilkan lampiran — otorisasi episode tiap permintaan, tanpa cache publik */
export const GET = wlRoute(async (req, { user, params }) => {
  const a = await S.attachmentFile(user, params.id);
  return new Response(a.data, { headers: { 'content-type': a.mime, 'cache-control': 'private, no-store', 'content-disposition': `inline; filename="${encodeURIComponent(a.title)}"`, 'x-content-type-options': 'nosniff' } });
}, [M.worklist]);
export const DELETE = wlRoute(async (req, { user, params }) => json(await S.removeAttachment(user, params.id)), [M.cppt]);
