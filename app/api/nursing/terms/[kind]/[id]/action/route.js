import { ncRoute, json } from '@/lib/nursing-http';
import { transition, kindOf } from '@/lib/nursing';

// submit | endorse | return | approve | publish | deprecate | revise | delete — hak & pemisahan peran dicek di server
export const POST = ncRoute(async (req, { params, user, can }) => {
  const { action, note } = await req.json();
  return json(await transition(kindOf(params.kind), Number(params.id), action, note, user, can));
});
