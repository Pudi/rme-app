import { authed, json } from '@/lib/http';
import { getAccess, reqCtx } from '@/lib/access';
import { visibleArticles } from '@/lib/help';
import { APP_VERSION } from '@/lib/version';

// Panduan & FAQ sesuai hak akses user dan versi aplikasi
export const GET = authed(async (req, { user }) => {
  const sp = req.nextUrl.searchParams;
  const access = await getAccess(user, reqCtx(req));
  const items = await visibleArticles(access, { kind: sp.get('kind') || null, q: sp.get('q') || '' });
  return json({ version: APP_VERSION, items: items.map(({ body, ...a }) => ({ ...a, excerpt: body.replace(/[#*`\[\]()]/g, '').slice(0, 160) })) });
});
