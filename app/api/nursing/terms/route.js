import { ncRoute, json } from '@/lib/nursing-http';
import { listTerms, createTerm, kindOf, MENU } from '@/lib/nursing';

// Daftar/pencarian SDKI|SLKI|SIKI: ?kind&q&status&version_id&type&category_id&subcategory_id&expectation&page&size
export const GET = ncRoute(async (req, { editor }) => {
  const sp = Object.fromEntries(req.nextUrl.searchParams);
  return json(await listTerms(kindOf(sp.kind), sp, { onlyPublished: !editor }));
}, [MENU.terms, MENU.mapping, MENU.review, MENU.audit]);

export const POST = ncRoute(async (req, { user }) => {
  const b = await req.json();
  return json({ ok: true, id: await createTerm(kindOf(b.kind), b, user) });
}, [MENU.terms]);
