import { ncRoute, json } from '@/lib/nursing-http';
import { transition } from '@/lib/nursing';

export const POST = ncRoute(async (req, { params, user, can }) => {
  const { action, note } = await req.json();
  return json(await transition('MAPPING', Number(params.id), action, note, user, can));
});
