import { fhir, fhirRoute, outcome, systemByUri, systemUris } from '@/lib/fhir';
import { q } from '@/lib/db';

/* GET /fhir/ConceptMap/$translate?system=<uri sumber>&code=<kode>[&targetsystem=<uri target>]
   Hanya mapping berstatus APPROVED yang masih berlaku yang dikembalikan. */
export const GET = fhirRoute(async (req, { params }) => {
  if (decodeURIComponent(params.op) !== '$translate') return outcome(404, 'not-supported', 'Hanya $translate yang didukung.');
  const sp = req.nextUrl.searchParams;
  const src = await systemByUri(sp.get('system'));
  if (!src) return outcome(404, 'not-found', 'Sistem sumber tidak dikenal.');
  const tgt = sp.get('targetsystem') ? await systemByUri(sp.get('targetsystem')) : null;
  const rows = await q(`SELECT m.*, (SELECT display FROM cts_concepts x WHERE x.system_code = m.target_system AND x.code = m.target_code) AS target_display
    FROM cts_mappings m WHERE m.source_system = $1 AND m.source_code = $2 AND m.status = 'APPROVED'
      AND ($3::text IS NULL OR m.target_system = $3) AND (m.valid_until IS NULL OR m.valid_until >= current_date)`, [src.code, sp.get('code') || '', tgt?.code || null]);
  const uris = await systemUris();
  return fhir({ resourceType: 'Parameters', parameter: [
    { name: 'result', valueBoolean: rows.length > 0 },
    ...(rows.length ? [] : [{ name: 'message', valueString: 'Tidak ada mapping APPROVED untuk kode ini.' }]),
    ...rows.map(m => ({ name: 'match', part: [
      { name: 'relationship', valueCode: m.relationship },
      { name: 'concept', valueCoding: { system: uris[m.target_system], code: m.target_code, display: m.target_display || undefined } },
      { name: 'source', valueString: `cts-mapping/${m.id}` },
    ] })),
  ] });
}, 'master.cts.mapping');
