import { ncRoute, json } from '@/lib/nursing-http';
import { listTemplates, createTemplate, MENU } from '@/lib/nursing';

/* CTS Builder: daftar template (editor melihat draft; lainnya hanya terbit) & buat template baru (draft) */
export const GET = ncRoute(async (req, { editor, can }) => {
  const f = Object.fromEntries(req.nextUrl.searchParams);
  return json({ items: await listTemplates(f, { onlyPublished: !(editor || can(MENU.cts, 'write')) }), can: { write: can(MENU.cts, 'write') } });
});
export const POST = ncRoute(async (req, { user }) => json(await createTemplate(await req.json(), user)), [MENU.cts]);
