import { ncRoute, json, err } from '@/lib/nursing-http';
import { getTemplate, updateTemplate, MENU } from '@/lib/nursing';

export const GET = ncRoute(async (req, { params, editor, can }) => {
  const t = await getTemplate(Number(params.id));
  if (!t || (t.status !== 'published' && !(editor || can(MENU.cts, 'write')))) return err('Template tidak ditemukan.', 404);
  return json(t);
});
export const PUT = ncRoute(async (req, { params, user }) => { await updateTemplate(Number(params.id), await req.json(), user); return json({ ok: true }); }, [MENU.cts]);
