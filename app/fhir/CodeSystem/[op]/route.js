import { fhir, fhirRoute, outcome, systemByUri } from '@/lib/fhir';
import { q } from '@/lib/db';
import { conceptDetail } from '@/lib/cts';

/* GET /fhir/CodeSystem/$lookup?system=http://hl7.org/fhir/sid/icd-10&code=E11.9
   GET /fhir/CodeSystem/_list   → Bundle metadata CodeSystem (tanpa isi konsep) */
export const GET = fhirRoute(async (req, { params }) => {
  const sp = req.nextUrl.searchParams;
  const op = decodeURIComponent(params.op);
  if (op === '_list') {
    const rows = await q(`SELECT s.*, (SELECT version FROM cts_releases r WHERE r.system_code = s.code AND r.status = 'ACTIVE' ORDER BY id DESC LIMIT 1) AS version,
      (SELECT COUNT(*)::int FROM cts_concepts c WHERE c.system_code = s.code) AS n FROM cts_systems s ORDER BY sort_order`);
    return fhir({ resourceType: 'Bundle', type: 'searchset', total: rows.length, entry: rows.map(s => ({ resource: {
      resourceType: 'CodeSystem', id: s.code.toLowerCase(), url: s.canonical_uri, name: s.code, title: s.name, version: s.version || undefined,
      status: s.version ? 'active' : 'draft', publisher: s.publisher, content: s.n ? 'fragment' : 'not-present', count: s.n, description: s.description,
    } })) });
  }
  if (op !== '$lookup') return outcome(404, 'not-supported', `Operasi ${op} tidak didukung.`);
  const sys = await systemByUri(sp.get('system'));
  if (!sys) return outcome(404, 'not-found', 'Sistem tidak dikenal.');
  const d = await conceptDetail(sys.code, sp.get('code') || '');
  if (!d) return outcome(404, 'not-found', `Kode ${sp.get('code')} tidak ditemukan di ${sys.canonical_uri}.`);
  const c = d.concept;
  return fhir({ resourceType: 'Parameters', parameter: [
    { name: 'name', valueString: sys.name },
    ...(c.release_version ? [{ name: 'version', valueString: c.release_version }] : []),
    { name: 'display', valueString: c.display },
    { name: 'property', part: [{ name: 'code', valueCode: 'inactive' }, { name: 'value', valueBoolean: c.status !== 'active' }] },
    ...(c.parent_code ? [{ name: 'property', part: [{ name: 'code', valueCode: 'parent' }, { name: 'value', valueCode: c.parent_code }] }] : []),
    ...d.children.slice(0, 50).map(ch => ({ name: 'property', part: [{ name: 'code', valueCode: 'child' }, { name: 'value', valueCode: ch.code }] })),
    ...d.designations.map(x => ({ name: 'designation', part: [{ name: 'language', valueCode: x.lang }, { name: 'value', valueString: x.term }] })),
  ] });
});
