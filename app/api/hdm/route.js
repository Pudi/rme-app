import { wlRoute, json } from '@/lib/wl-http';
import { body } from '@/lib/http';
import * as hd from '@/lib/hdm';
import { episodes } from '@/lib/dcms';

/* HDM — Dokumen & Surat Pasien. GET ?view=dashboard|episode|detail|catalog ; POST {action, ...} */
export const GET = wlRoute(async (req, { user, can }) => {
  const s = new URL(req.url).searchParams; const v = s.get('view') || 'dashboard';
  if (v === 'episode') return json(await hd.episodeDocs(user, s.get('encounter'), can));
  if (v === 'detail') return json(await hd.detail(user, s.get('id'), can));
  if (v === 'episodes') return json({ rows: await episodes(s.get('q')) });
  if (v === 'catalog') return json({ rows: await hd.catalog({ service: s.get('service') || '' }) });
  return json(await hd.dashboard(user, can, { status: s.get('status') || '', cat: s.get('cat') || '', q: s.get('q') || '', scope: s.get('scope') || '', page: s.get('page') || 1 }));
}, [hd.MENU.docs], 'read');

const ACT = { create: (u, b, c) => hd.create(u, b, c), save: (u, b, c) => hd.update(u, b.id, b, c), refresh: (u, b, c) => hd.refresh(u, b.id, c), submit: (u, b, c) => hd.submit(u, b.id, b, c),
  return: (u, b, c) => hd.returnDoc(u, b.id, b, c), sign: (u, b, c) => hd.sign(u, b.id, b, c), revoke: (u, b, c) => hd.revoke(u, b.id, b, c), reissue: (u, b, c) => hd.reissue(u, b.id, b, c),
  cancel: (u, b, c) => hd.cancel(u, b.id, b, c), deliver: (u, b, c) => hd.deliver(u, b.id, b, c) };
export const POST = wlRoute(async (req, { user, can }) => {
  const b = await body(req);
  const f = ACT[b.action];
  if (!f) return json({ error: 'Aksi tidak dikenal.' }, 400);
  return json(await f(user, b, can));
}, [hd.MENU.create, hd.MENU.sign, hd.MENU.revoke], 'write');
