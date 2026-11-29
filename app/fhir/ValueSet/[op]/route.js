import { fhir, fhirRoute, outcome, systemUris } from '@/lib/fhir';
import { one } from '@/lib/db';
import { expandValueSet } from '@/lib/cts';

// GET /fhir/ValueSet/$expand?url=<canonical>[&filter=teks][&count=100]
export const GET = fhirRoute(async (req, { params }) => {
  if (decodeURIComponent(params.op) !== '$expand') return outcome(404, 'not-supported', 'Hanya $expand yang didukung.');
  const sp = req.nextUrl.searchParams;
  const vs = await one(`SELECT * FROM cts_valuesets WHERE url = $1 AND status <> 'retired' ORDER BY (status = 'active') DESC, id DESC LIMIT 1`, [sp.get('url') || '']);
  if (!vs) return outcome(404, 'not-found', 'ValueSet tidak ditemukan.');
  const count = Math.min(Number(sp.get('count')) || 500, 1000);
  const [items, uris] = await Promise.all([expandValueSet(vs, { filter: sp.get('filter') || '', limit: count }), systemUris()]);
  return fhir({
    resourceType: 'ValueSet', url: vs.url, version: vs.version, name: vs.name, title: vs.title, status: vs.status, purpose: vs.purpose || undefined,
    expansion: { identifier: `urn:uuid:${crypto.randomUUID()}`, timestamp: new Date().toISOString(), total: items.length,
      contains: items.map(i => ({ system: uris[i.system_code], code: i.code, display: i.display })) },
  });
}, 'master.cts.search');
