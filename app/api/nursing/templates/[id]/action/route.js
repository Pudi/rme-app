import { ncRoute, json } from '@/lib/nursing-http';
import { transition } from '@/lib/nursing';

/* Alur kerja template sama dengan terminologi: submit → review → approve → publish / revise / deprecate */
export const POST = ncRoute(async (req, { params, user, can }) => {
  const { action, note } = await req.json();
  return json(await transition('TEMPLATE', Number(params.id), action, note, user, can));
});
