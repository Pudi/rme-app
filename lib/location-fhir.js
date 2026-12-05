/* Struktur lokasi RS ↔ SATUSEHAT Location (FHIR R4). Dipakai klien (pratinjau) & server.
   Hierarki: Gedung (bu) → Lantai (lvl) → Ruangan (wa) → Kamar (ro) → Bed (bd); tiap tingkat partOf tingkat di atasnya.
   Kamar rawat inap membawa extension LocationServiceClass (kelas perawatan). Status bed dipetakan ke operationalStatus (HL7 v2-0116). */
export const PHYS_SYSTEM = 'http://terminology.hl7.org/CodeSystem/location-physical-type';
export const LEVELS = [
  { key: 'building', code: 'bu', display: 'Building', label: 'Gedung', hint: 'Bangunan fisik dalam area RS' },
  { key: 'floor', code: 'lvl', display: 'Level', label: 'Lantai', hint: 'Tingkat lantai dalam gedung' },
  { key: 'ward', code: 'wa', display: 'Ward', label: 'Ruangan', hint: 'Ruang rawat / pelayanan yang dikelola satu unit (mis. Ruang Mawar, ICU)' },
  { key: 'room', code: 'ro', display: 'Room', label: 'Kamar', hint: 'Kamar di dalam ruangan, berkelas perawatan' },
  { key: 'bed', code: 'bd', display: 'Bed', label: 'Bed', hint: 'Tempat tidur — status mengikuti Bed Management' },
];
export const LEVEL = Object.fromEntries(LEVELS.map(l => [l.key, l]));
// Kelas perawatan rawat inap (terminologi Kemenkes locationServiceClass-Inpatient)
export const SERVICE_CLASS = { VVIP: ['vvip', 'Kelas VVIP'], VIP: ['vip', 'Kelas VIP'], I: ['1', 'Kelas 1'], II: ['2', 'Kelas 2'], III: ['3', 'Kelas 3'] };
// Status bed (Bed Management) → operationalStatus HL7 v2-0116
export const BED_OPS = { available: ['U', 'Unoccupied'], reserved: ['U', 'Unoccupied'], occupied: ['O', 'Occupied'], cleaning: ['H', 'Housekeeping'], maintenance: ['C', 'Closed'], closed: ['C', 'Closed'] };

/* Bangun resource Location. node: { code, name, is_active, satusehat_id }, opts: { orgId, managingOrg, parentId, classCode, bedStatus, description } */
export function toLocation(level, node, { orgId, managingOrg, parentId, classCode, bedStatus, description, inpatient } = {}) {
  const L = LEVEL[level];
  const r = { resourceType: 'Location' };
  if (node.satusehat_id) r.id = node.satusehat_id;
  r.identifier = [{ system: `http://sys-ids.kemkes.go.id/location/${orgId || '{ORGANIZATION_ID}'}`, value: node.code || node.label || '' }];
  r.status = node.is_active === false || node.is_operational === false ? 'inactive' : 'active';
  r.name = node.name || node.label || node.code;
  if (description) r.description = description;
  r.mode = 'instance';
  r.physicalType = { coding: [{ system: PHYS_SYSTEM, code: L.code, display: L.display }] };
  if (level === 'bed' && BED_OPS[bedStatus]) r.operationalStatus = { system: 'http://terminology.hl7.org/CodeSystem/v2-0116', code: BED_OPS[bedStatus][0], display: BED_OPS[bedStatus][1] };
  r.managingOrganization = { reference: `Organization/${managingOrg || orgId || '{ORGANIZATION_ID}'}` };
  if (level !== 'building') r.partOf = { reference: `Location/${parentId || '{ID_LOCATION_INDUK}'}` };
  if (inpatient && (level === 'room' || level === 'bed') && SERVICE_CLASS[classCode]) {
    const [c, d] = SERVICE_CLASS[classCode];
    r.extension = [{ url: 'https://fhir.kemkes.go.id/r4/StructureDefinition/LocationServiceClass',
      valueCodeableConcept: { coding: [{ system: 'http://terminology.kemkes.go.id/CodeSystem/locationServiceClass-Inpatient', code: c, display: d }] } }];
  }
  return r;
}
