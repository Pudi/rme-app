import { ncRoute, json } from '@/lib/nursing-http';
import { reviewQueue, MENU } from '@/lib/nursing';

export const GET = ncRoute(async req => {
  const st = req.nextUrl.searchParams.get('status');
  return json(await reviewQueue(st ? [st] : ['review', 'approved']));
}, [MENU.review, MENU.approve, MENU.publish]);
