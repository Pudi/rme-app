import { ncRoute, json, err } from '@/lib/nursing-http';
import { mappingDetail, updateMapping, MENU } from '@/lib/nursing';

export const GET = ncRoute(async (req, { params, editor }) => {
  const m = await mappingDetail(Number(params.id));
  if (!m || (!editor && m.status !== 'published')) return err('Mapping tidak ditemukan.', 404);
  return json(m);
}, [MENU.terms, MENU.mapping, MENU.review, MENU.audit]);

export const PUT = ncRoute(async (req, { params, user }) => { await updateMapping(Number(params.id), await req.json(), user); return json({ ok: true }); }, [MENU.mapping]);
