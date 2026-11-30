import { ncRoute, json, err } from '@/lib/nursing-http';
import { getTerm, updateTerm, kindOf, MENU } from '@/lib/nursing';

export const GET = ncRoute(async (req, { params, editor }) => {
  const t = await getTerm(kindOf(params.kind), Number(params.id));
  if (!t || (!editor && t.status !== 'published')) return err('Entri tidak ditemukan.', 404);
  if (!editor) { t.events = []; t.mappings = t.mappings.filter(m => m.status === 'published'); t.revisions = t.revisions.filter(r => r.status === 'published'); }
  return json(t);
}, [MENU.terms, MENU.mapping, MENU.review, MENU.audit]);

export const PUT = ncRoute(async (req, { params, user }) => {
  await updateTerm(kindOf(params.kind), Number(params.id), await req.json(), user);
  return json({ ok: true });
}, [MENU.terms]);
