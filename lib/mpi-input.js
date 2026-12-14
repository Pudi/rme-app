/* Normalisasi JSON MPI masuk → bentuk input createPatient().
   Menerima (1) format RME datar { full_name, birth_date, gender_code|gender, nik, bpjs, phone, address, city, ... }
   atau (2) resource FHIR R4 `Patient` (profil SATUSEHAT: identifier nik/bpjs, name, gender, birthDate, telecom, address, extension ibu kandung). */
const NIK_SYS = 'https://fhir.kemkes.go.id/id/nik';
const BPJS_SYS = 'https://fhir.kemkes.go.id/id/bpjs';
const GENDER = { male: 'male', female: 'female', other: 'other', unknown: 'unknown', l: 'male', p: 'female', 'laki-laki': 'male', perempuan: 'female', m: 'male', f: 'female' };
const FLAGS = ['confirm_new', 'confirm_mismatch', 'identity_verified'];

function fromFhir(r) {
  const idf = sys => (r.identifier || []).find(i => i?.system === sys)?.value || '';
  const name = (r.name || []).find(n => n?.use === 'official') || (r.name || [])[0] || {};
  const full = name.text || [...(name.given || []), name.family].filter(Boolean).join(' ');
  const phone = (r.telecom || []).find(t => t?.system === 'phone')?.value || '';
  const adr = (r.address || []).find(a => a?.use === 'home') || (r.address || [])[0] || {};
  const mother = (r.extension || []).find(x => /mother|ibu/i.test(String(x?.url || '')))?.valueString || '';
  const birthPlace = (r.extension || []).find(x => /birthPlace/i.test(String(x?.url || '')))?.valueAddress?.city || '';
  return { full_name: full, birth_date: r.birthDate, gender_code: r.gender, nik: idf(NIK_SYS), bpjs: idf(BPJS_SYS), phone,
    address: adr.text || (adr.line || []).join(', '), city: adr.city || '', mother_name: mother, birth_place: birthPlace };
}

export function normalizeMpi(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const base = raw.resourceType === 'Patient' ? fromFhir(raw) : raw;
  const g = String(base.gender_code ?? base.gender ?? base.sex ?? '').trim().toLowerCase();
  const out = {
    full_name: base.full_name ?? base.name ?? '', birth_date: base.birth_date ?? base.birthDate ?? '', gender_code: GENDER[g] || '',
    birth_place: base.birth_place ?? '', mother_name: base.mother_name ?? '', nik: base.nik ?? '', bpjs: base.bpjs ?? base.no_bpjs ?? '',
    phone: base.phone ?? base.no_hp ?? '', address: base.address ?? base.alamat ?? '', city: base.city ?? base.kota ?? '',
  };
  for (const k of Object.keys(out)) out[k] = typeof out[k] === 'string' || typeof out[k] === 'number' ? String(out[k]) : '';
  for (const f of FLAGS) out[f] = raw[f] === true;
  if (raw.external_id != null) out.external_id = String(raw.external_id).slice(0, 80);
  if (raw.dup_reason != null) out.dup_reason = String(raw.dup_reason).slice(0, 300); // v0.82.0: alasan pasien identik (lihat identicalDupGuard)
  return out;
}
