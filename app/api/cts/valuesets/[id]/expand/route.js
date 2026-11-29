import { authed, json, err } from '@/lib/http';
import { one } from '@/lib/db';
import { expandValueSet } from '@/lib/cts';

// Pratinjau ekspansi ValueSet
export const GET = authed(async (req, { params }) => {
  const vs = await one('SELECT * FROM cts_valuesets WHERE id = $1', [Number(params.id)]);
  if (!vs) return err('ValueSet tidak ditemukan.', 404);
  const items = await expandValueSet(vs, { filter: req.nextUrl.searchParams.get('filter') || '', limit: 500 });
  return json({ total: items.length, items });
}, 'master.cts.valueset');
