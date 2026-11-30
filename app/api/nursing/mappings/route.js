import { ncRoute, json, err } from '@/lib/nursing-http';
import { one } from '@/lib/db';
import { mappingsForSdki, createMapping, MENU } from '@/lib/nursing';

// Mapping satu diagnosis: ?sdki_id=
export const GET = ncRoute(async (req, { editor }) => {
  const s = await one('SELECT version_id, code FROM nursing_sdki WHERE id = $1', [Number(req.nextUrl.searchParams.get('sdki_id'))]);
  if (!s) return err('Diagnosis tidak ditemukan.', 404);
  const rows = await mappingsForSdki(s.version_id, s.code);
  return json(editor ? rows : rows.filter(r => r.status === 'published'));
}, [MENU.terms, MENU.mapping, MENU.review, MENU.audit]);

export const POST = ncRoute(async (req, { user }) => json({ ok: true, id: await createMapping(await req.json(), user) }), [MENU.mapping]);
