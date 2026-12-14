import 'server-only';
import crypto from 'node:crypto';
import { q, one, tx } from './db';
import { encrypt, decrypt, token } from './pii';
import { parseNik, nikMismatch, maskNik, maskPhone } from './nik';
import { evaluateGuard, missingAck, logGuard } from './jkn-guard';
import { vclaimConfig } from './vclaim';
/* Pasien tidak dikenal: alias sesuai jenis kelamin + ID sementara unik (mencegah tertukar antarpasien tanpa identitas) */
export const UNKNOWN_ALIAS = { male: 'Mr. X', female: 'Mr. Y', unknown: 'Pasien X' };

/* ===== Pendaftaran Pasien Terintegrasi (Blueprint v1.0) =====
   MPI lokal (patient + identifier), registration, encounter, queue, outbox SATUSEHAT, audit.
   Prinsip: patient ≠ registration ≠ encounter ≠ queue; pencarian demografi hanya kandidat (tanpa auto-merge);
   IGD local-first; IHS hanya dari MPI SATUSEHAT; NIK terenkripsi + token HMAC. */

export const SYS = {
  NIK: 'https://fhir.kemkes.go.id/id/nik',
  IHS: 'https://fhir.kemkes.go.id/id/ihs-number',
  BPJS: 'https://fhir.kemkes.go.id/id/bpjs',
  MRN: 'urn:id:rsud-rtn:mrn',
  TEMP: 'urn:id:rsud-rtn:temporary-id',
};
export const ORG = process.env.ORG_CODE || 'RSUD-RTN';
export const CHANNEL_MENU = { admission_desk: 'svc.pendaftaran.loket', igd_desk: 'svc.pendaftaran.igd', kiosk: 'svc.pendaftaran.mandiri', web: 'svc.pendaftaran.mandiri', mobile: 'svc.pendaftaran.mandiri' };
export const VISIT_LABEL = { outpatient: 'Rawat Jalan', control: 'Kontrol', emergency: 'IGD', inpatient: 'Rawat Inap', other: 'Lainnya' };
const ENC_CLASS = { outpatient: 'AMB', control: 'AMB', emergency: 'EMER', inpatient: 'IMP', other: 'AMB' };
const ENC_PREFIX = { AMB: 'RJ', EMER: 'IGD', IMP: 'RI' };

export class RegError extends Error {
  constructor(message, status = 400, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

export const todayJakarta = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const ymd = d => String(d).replace(/-/g, '');
const pad = (n, w) => String(n).padStart(w, '0');

// Counter atomik per scope (Blueprint 6.3 — bukan MAX()+1)
export async function nextCounter(scope) {
  const r = await one(`INSERT INTO reg.counter (scope, value) VALUES ($1, 1)
    ON CONFLICT (scope) DO UPDATE SET value = reg.counter.value + 1, updated_at = now() RETURNING value`, [scope]);
  return Number(r.value);
}

export async function audit(actorId, action, { patientId = null, resourceType = null, resourceId = null, outcome = 'success', channel = null, purpose = null, detail = null } = {}) {
  await q(`INSERT INTO audit.access_event (actor_id, action_code, subject_patient_id, resource_type, resource_id, purpose_code, outcome, source_channel, detail_redacted)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [actorId, action, patientId, resourceType, resourceId, purpose, outcome, channel, detail ? JSON.stringify(detail) : null]).catch(() => {});
}
const auditQ = (actorId, action, o) => [`INSERT INTO audit.access_event (actor_id, action_code, subject_patient_id, resource_type, resource_id, outcome, source_channel, detail_redacted)
  VALUES ($1,$2,$3,$4,$5,'success',$6,$7)`, [actorId, action, o.patientId || null, o.resourceType || null, o.resourceId || null, o.channel || null, o.detail ? JSON.stringify(o.detail) : null]];

/* ---------- ringkasan pasien (tanpa nilai sensitif) ---------- */
const SUMMARY_SQL = `SELECT p.patient_id, p.mrn, p.full_name, p.birth_date::text AS birth_date, p.gender_code, p.birth_place, p.patient_status,
    p.verification_status, p.merged_into_patient_id, p.deceased, p.mother_name, p.created_at,
    (SELECT display_masked FROM reg.patient_identifier i WHERE i.patient_id = p.patient_id AND i.identifier_type = 'NIK' AND i.is_active ORDER BY created_at DESC LIMIT 1) AS nik_masked,
    (SELECT display_masked FROM reg.patient_identifier i WHERE i.patient_id = p.patient_id AND i.identifier_type = 'IHS' AND i.is_active ORDER BY created_at DESC LIMIT 1) AS ihs,
    (SELECT display_masked FROM reg.patient_identifier i WHERE i.patient_id = p.patient_id AND i.identifier_type = 'BPJS' AND i.is_active ORDER BY created_at DESC LIMIT 1) AS bpjs_masked,
    (SELECT display_masked FROM reg.patient_identifier i WHERE i.patient_id = p.patient_id AND i.identifier_type = 'TEMP' ORDER BY created_at DESC LIMIT 1) AS temp_id,
    (SELECT line_text FROM reg.patient_address a WHERE a.patient_id = p.patient_id ORDER BY is_primary DESC, updated_at DESC LIMIT 1) AS address,
    (SELECT city_text FROM reg.patient_address a WHERE a.patient_id = p.patient_id ORDER BY is_primary DESC, updated_at DESC LIMIT 1) AS city,
    (SELECT display_value FROM reg.patient_contact c WHERE c.patient_id = p.patient_id AND c.contact_type = 'phone' ORDER BY is_primary DESC LIMIT 1) AS phone_masked,
    (SELECT max(service_date)::text FROM reg.registration r WHERE r.patient_id = p.patient_id) AS last_visit,
    (SELECT status FROM integ.satusehat_integration_log l WHERE l.local_resource_type = 'patient' AND l.local_resource_id = p.patient_id ORDER BY created_at DESC LIMIT 1) AS ihs_job_status
  FROM reg.patient p`;
export async function patientSummaries(ids) {
  if (!ids.length) return [];
  const rows = await q(`${SUMMARY_SQL} WHERE p.patient_id = ANY($1::uuid[])`, [ids]);
  return ids.map(id => rows.find(r => r.patient_id === id)).filter(Boolean);
}
export const patientSummary = async id => (await patientSummaries([id]))[0] || null;

// Ikuti rantai merge ke pasien survivor
async function survivorOf(id) {
  let cur = id;
  for (let i = 0; i < 5; i++) {
    const r = await one('SELECT merged_into_patient_id FROM reg.patient WHERE patient_id = $1', [cur]);
    if (!r?.merged_into_patient_id) return cur;
    cur = r.merged_into_patient_id;
  }
  return cur;
}

export const normMrn = v => { const m = String(v).trim().toUpperCase().match(/^(?:RM-?)?0*(\d{1,8})$/); return m ? `RM-${pad(m[1], 6)}` : null; };

/* Pencarian: identifier exact (NIK/RM/IHS/BPJS/identitas sementara) → pasien pasti;
   nama (+ tgl lahir) → kandidat saja. Hasil: { mode, exact, candidates } */
export async function searchPatients(raw, { birthDate = '' } = {}) {
  const s = String(raw || '').trim();
  if (!s) return { mode: 'empty', candidates: [] };
  const digits = s.replace(/\D/g, '');
  let type = null; let value = s;
  if (/^\d{16}$/.test(s.replace(/\s/g, ''))) { type = 'NIK'; value = digits; }
  else if (/^TMP-\d{8}-\d+$/i.test(s)) type = 'TEMP';
  else if (/^P\d{8,}$/i.test(s)) type = 'IHS';
  else if (/^\d{13}$/.test(digits) && digits === s.replace(/\s/g, '')) type = 'BPJS';
  else if (normMrn(s)) type = 'MRN';
  if (type) {
    let ids = [];
    if (type === 'MRN') ids = (await q(`SELECT patient_id FROM reg.patient WHERE mrn = $1`, [normMrn(s)])).map(r => r.patient_id);
    else ids = (await q(`SELECT DISTINCT patient_id FROM reg.patient_identifier WHERE identifier_type = $1 AND identifier_value_token = $2 AND (is_active OR $1 = 'TEMP')`,
      [type, token(type, value)])).map(r => r.patient_id);
    const surv = [...new Set(await Promise.all(ids.map(survivorOf)))];
    return { mode: 'exact', type, candidates: await patientSummaries(surv) };
  }
  if (s.length < 3) return { mode: 'name', candidates: [], hint: 'Ketik minimal 3 huruf nama, atau NIK/No. RM lengkap.' };
  const rows = await q(`SELECT patient_id FROM reg.patient p WHERE p.patient_status <> 'merged'
      AND (lower(p.full_name) LIKE '%' || lower($1) || '%' OR similarity(lower(p.full_name), lower($1)) > 0.35)
      AND ($2 = '' OR p.birth_date = NULLIF($2, '')::date)
    ORDER BY (lower(p.full_name) = lower($1)) DESC, similarity(lower(p.full_name), lower($1)) DESC, p.full_name LIMIT 20`, [s, birthDate || '']);
  return { mode: 'candidates', type: 'NAME', candidates: await patientSummaries(rows.map(r => r.patient_id)) };
}

/* Pencocokan hasil scan KTP ke MPI (petugas): NIK & nama sebagai acuan utama.
   1) NIK persis → pasien terdaftar (data MPI menjadi acuan, bukan hasil OCR)
   2) NIK salah baca 1 digit: semua varian 1-digit yang strukturnya valid dicocokkan via token, lalu disaring kemiripan nama / tgl lahir
   3) nama mirip + tanggal lahir sama (OCR atau dari struktur NIK)
   Hasil: { match: 'nik'|'nik_near'|'name'|null, candidates: [{ ...ringkasan, reason, nik?, name_score }] } */
export async function ktpMatch({ nik = '', full_name = '', birth_date = '' } = {}) {
  const n = String(nik).replace(/\D/g, ''); const name = String(full_name).trim().toUpperCase().replace(/\s+/g, ' ').slice(0, 120);
  const pn = parseNik(n);
  const dob = /^\d{4}-\d{2}-\d{2}$/.test(birth_date) ? birth_date : '';
  const withScore = async (rows, reason, extra = {}) => {
    const sums = await patientSummaries([...new Set(await Promise.all(rows.map(r => survivorOf(r.patient_id))))]);
    const sc = name ? await q(`SELECT patient_id, similarity(lower(full_name), lower($2)) AS s FROM reg.patient WHERE patient_id = ANY($1::uuid[])`, [sums.map(x => x.patient_id), name]) : [];
    return sums.map(x => ({ ...x, reason, name_score: Math.round(Number(sc.find(r => r.patient_id === x.patient_id)?.s || 0) * 100), ...(extra[x.patient_id] || {}) }));
  };
  if (pn.valid) {
    const ex = await q(`SELECT DISTINCT patient_id FROM reg.patient_identifier WHERE identifier_type = 'NIK' AND identifier_value_token = $1 AND is_active`, [token('NIK', n)]);
    if (ex.length) return { match: 'nik', candidates: await withScore(ex, 'NIK sama persis', Object.fromEntries(ex.map(r => [r.patient_id, { nik: n }]))) };
  }
  if (n.length === 16) {
    const variants = new Map();
    for (let i = 0; i < 16; i++) for (let d = 0; d <= 9; d++) {
      if (String(d) === n[i]) continue;
      const v = n.slice(0, i) + d + n.slice(i + 1);
      if (parseNik(v).valid) variants.set(token('NIK', v), v);
    }
    if (variants.size) {
      const rows = await q(`SELECT DISTINCT ON (patient_id) patient_id, identifier_value_token AS t FROM reg.patient_identifier WHERE identifier_type = 'NIK' AND is_active AND identifier_value_token = ANY($1::text[])`, [[...variants.keys()]]);
      if (rows.length) {
        const extra = Object.fromEntries(rows.map(r => [r.patient_id, { nik: variants.get(r.t) }]));
        const c = (await withScore(rows, 'NIK beda 1 digit (kemungkinan salah baca)', extra))
          .filter(x => x.name_score >= 45 || (dob && x.birth_date === dob) || (parseNik(x.nik).birthDate === x.birth_date && (!dob || x.birth_date === dob)));
        if (c.length) return { match: 'nik_near', candidates: c.sort((a, b) => b.name_score - a.name_score).slice(0, 5) };
      }
    }
  }
  const dates = [...new Set([dob, pn.birthDate].filter(Boolean))];
  if (name.length >= 3 && dates.length) {
    const rows = await q(`SELECT patient_id FROM reg.patient WHERE patient_status <> 'merged' AND birth_date = ANY($2::date[]) AND similarity(lower(full_name), lower($1)) > 0.4
      ORDER BY similarity(lower(full_name), lower($1)) DESC LIMIT 5`, [name, dates]);
    if (rows.length) return { match: 'name', candidates: await withScore(rows, 'Nama mirip & tanggal lahir sama') };
  }
  return { match: null, candidates: [] };
}

/* ---------- validasi data pasien baru ---------- */
function cleanPatient(p = {}) {
  const d = {
    full_name: String(p.full_name || '').trim().replace(/\s+/g, ' ').toUpperCase(),
    birth_date: String(p.birth_date || '').slice(0, 10),
    gender_code: ['male', 'female', 'other', 'unknown'].includes(p.gender_code) ? p.gender_code : '',
    birth_place: String(p.birth_place || '').trim().toUpperCase().slice(0, 120),
    mother_name: String(p.mother_name || '').trim().toUpperCase().slice(0, 200),
    nik: String(p.nik || '').replace(/\D/g, ''),
    bpjs: String(p.bpjs || '').replace(/\D/g, ''),
    phone: String(p.phone || '').replace(/[^\d+]/g, ''),
    address: String(p.address || '').trim().slice(0, 300),
    city: String(p.city || '').trim().slice(0, 120),
  };
  const e = {};
  if (d.full_name.length < 2) e.full_name = 'Nama wajib diisi.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.birth_date) || isNaN(Date.parse(d.birth_date)) || d.birth_date > todayJakarta()) e.birth_date = 'Tanggal lahir tidak valid.';
  if (!d.gender_code) e.gender_code = 'Jenis kelamin wajib dipilih.';
  if (d.nik) { const n = parseNik(d.nik); if (!n.valid) e.nik = n.errors[0]; }
  if (d.bpjs && d.bpjs.length !== 13) e.bpjs = 'Nomor kartu BPJS harus 13 digit.';
  if (d.phone && d.phone.replace(/\D/g, '').length < 9) e.phone = 'Nomor HP tidak valid.';
  return { d, e };
}

function identifierQ(pid, type, value, { verification = 'unverified', source = 'SIMRS', display } = {}) {
  return [`INSERT INTO reg.patient_identifier (patient_id, identifier_system, identifier_type, identifier_value_encrypted, identifier_value_token, display_masked, verification_status, source_system, issuer)
    VALUES ($1,$2,$3,decode($4,'hex'),$5,$6,$7,$8,$9)`,
  [pid, SYS[type], type, encrypt(value), token(type, value), display ?? value, verification, source, type === 'MRN' || type === 'TEMP' ? ORG : type === 'NIK' ? 'Dukcapil' : type === 'BPJS' ? 'BPJS Kesehatan' : 'SATUSEHAT']];
}

function patientQueries(pid, d, userId, { mrn = null, status = 'active', verification = 'unverified', tempId = null }) {
  const qs = [[`INSERT INTO reg.patient (patient_id, full_name, birth_date, gender_code, birth_place, mother_name, patient_status, verification_status, mrn, created_by, updated_by)
    VALUES ($1,$2,NULLIF($3,'')::date,$4,NULLIF($5,''),NULLIF($6,''),$7,$8,$9,$10,$10)`,
  [pid, d.full_name, d.birth_date || '', d.gender_code || 'unknown', d.birth_place || '', d.mother_name || '', status, verification, mrn, userId]]];
  if (mrn) qs.push(identifierQ(pid, 'MRN', mrn, { verification: 'verified' }));
  if (tempId) qs.push(identifierQ(pid, 'TEMP', tempId, { verification: 'verified' }));
  if (d.nik) qs.push(identifierQ(pid, 'NIK', d.nik, { verification, display: maskNik(d.nik) }));
  if (d.bpjs) qs.push(identifierQ(pid, 'BPJS', d.bpjs, { display: `${'x'.repeat(9)}${d.bpjs.slice(-4)}` }));
  if (d.phone) qs.push([`INSERT INTO reg.patient_contact (patient_id, contact_type, value_encrypted, value_token, display_value, is_primary) VALUES ($1,'phone',decode($2,'hex'),$3,$4,true)`,
    [pid, encrypt(d.phone), token('PHONE', d.phone), maskPhone(d.phone)]]);
  if (d.address || d.city) qs.push([`INSERT INTO reg.patient_address (patient_id, line_text, city_text) VALUES ($1,$2,$3)`, [pid, d.address, d.city]]);
  return qs;
}

const outboxQ = (resourceType, localType, localId, operation, endpoint, key, payload) => [`INSERT INTO integ.satusehat_integration_log
  (resource_type, local_resource_type, local_resource_id, operation, endpoint_code, idempotency_key, request_payload_redacted)
  VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (idempotency_key) DO NOTHING`, [resourceType, localType, localId, operation, endpoint, key, JSON.stringify(payload)]];

const isUnique = (e, name) => e?.code === '23505' && (!name || String(e.constraint || e.message).includes(name));

/* ---------- registrasi (satu transaksi lokal) ----------
   input: { channel, patient_id | patient{...}, unknown{...} (IGD), visit_type, clinic_code, payer_code,
            referral_number, service_date, identity_method, identity_verified, notes, arrival_source,
            confirm_new, confirm_mismatch, allow_same_day } */
export async function register(input, user) {
  const channel = input.channel;
  if (!CHANNEL_MENU[channel]) throw new RegError('Kanal pendaftaran tidak dikenal.');
  const isIgd = channel === 'igd_desk';
  const visitType = isIgd ? 'emergency' : (['outpatient', 'control', 'inpatient', 'other'].includes(input.visit_type) ? input.visit_type : 'outpatient');
  const today = todayJakarta();
  const serviceDate = isIgd ? today : String(input.service_date || today).slice(0, 10);
  if (serviceDate < today) throw new RegError('Tanggal kunjungan tidak boleh sebelum hari ini.', 400, { field: 'service_date' });
  const maxDate = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  if (serviceDate > maxDate) throw new RegError('Tanggal kunjungan maksimal 90 hari ke depan.', 400, { field: 'service_date' });

  const clinic = await one('SELECT * FROM reg.clinic WHERE code = $1 AND is_active', [isIgd ? 'IGD' : input.clinic_code]);
  if (!clinic) throw new RegError('Pilih poliklinik/layanan tujuan.', 400, { field: 'clinic_code' });
  const payer = await one('SELECT * FROM reg.payer WHERE code = $1 AND is_active', [input.payer_code || 'UMUM']);
  if (!payer) throw new RegError('Penjamin tidak dikenal.', 400, { field: 'payer_code' });
  const referral = String(input.referral_number || '').trim().slice(0, 80);
  const referralDate = /^\d{4}-\d{2}-\d{2}$/.test(String(input.referral_date || '')) ? input.referral_date : null;
  const skdp = String(input.skdp_number || '').trim().toUpperCase().slice(0, 40);
  const jkn = payer.payer_group === 'jkn';
  const rj = !isIgd && ['outpatient', 'control'].includes(visitType);
  // tautan episode: rujukan internal (konsul antar-poli, 1 episode) atau alih ke IGD (dibuat oleh switchToIgd)
  const linkType = ['internal_referral', 'switch_igd'].includes(input.link_type) ? input.link_type : null;
  let parentReg = null;
  if (linkType) {
    parentReg = await one(`SELECT r.*, r.service_date::text AS sd FROM reg.registration r WHERE r.registration_id = $1`, [input.parent_registration_id || '00000000-0000-0000-0000-000000000000']);
    if (!parentReg || parentReg.registration_status === 'cancelled') throw new RegError('Registrasi asal tidak ditemukan atau sudah dibatalkan.', 409);
    if (input.patient_id && parentReg.patient_id !== input.patient_id) throw new RegError('Registrasi asal milik pasien lain.', 409);
    if (linkType === 'internal_referral' && (parentReg.sd !== serviceDate || !rj)) throw new RegError('Rujukan internal hanya untuk rawat jalan pada hari yang sama dengan registrasi asal.', 409);
  }
  if (!isIgd && payer.needs_referral && !jkn && visitType === 'outpatient' && !referral && !skdp && !linkType) throw new RegError(`Nomor rujukan wajib untuk penjamin ${payer.name}.`, 400, { field: 'referral_number' });

  const qs = [];
  let pid = input.patient_id || null;
  let mrn = null; let tempId = null; let newPatient = false; let nikForJob = null; let summary = null;
  const temporary = isIgd && !!input.unknown;

  if (temporary) {
    // Pasien tidak dikenal: identitas sementara unik, tidak memakai identitas orang lain
    const u = input.unknown;
    const reason = String(u.reason || '').trim();
    if (reason.length < 3) throw new RegError('Alasan identitas sementara wajib diisi.', 400, { field: 'reason' });
    pid = crypto.randomUUID(); newPatient = true;
    tempId = `TMP-${ymd(today)}-${pad(await nextCounter(`TEMP|${today}`), 3)}`;
    const gender = ['male', 'female'].includes(u.gender_code) ? u.gender_code : 'unknown';
    const age = Number(u.estimated_age);
    const birth = age > 0 && age < 120 ? `${new Date().getFullYear() - Math.round(age)}-01-01` : '';
    const alias = `${UNKNOWN_ALIAS[gender] || UNKNOWN_ALIAS.unknown} ${tempId}`;
    qs.push(...patientQueries(pid, { full_name: alias, birth_date: birth, gender_code: gender }, user.id, { status: 'temporary', verification: 'unverified', tempId }));
    summary = { full_name: alias, temp_id: tempId, gender_code: gender };
  } else if (!pid) {
    const { d, e } = cleanPatient(input.patient);
    if (Object.keys(e).length) throw new RegError(Object.values(e)[0], 400, { fields: e });
    if (d.nik) {
      const mism = nikMismatch(d.nik, { birthDate: d.birth_date, gender: d.gender_code });
      if (mism.length && !input.confirm_mismatch) throw new RegError(`Data tidak sesuai NIK: ${mism.join(', ')}. Periksa kembali atau konfirmasi bila data KTP memang demikian.`, 409, { code: 'NIK_MISMATCH', mismatch: mism });
      const dup = await one(`SELECT patient_id FROM reg.patient_identifier WHERE identifier_type = 'NIK' AND identifier_value_token = $1 AND is_active`, [token('NIK', d.nik)]);
      if (dup) throw new RegError('NIK sudah terdaftar. Gunakan data pasien yang ada (pasien lama).', 409, { code: 'DUP_NIK', patient: await patientSummary(await survivorOf(dup.patient_id)) });
    }
    if (!input.confirm_new) {
      const sim = await q(`SELECT patient_id FROM reg.patient WHERE patient_status IN ('active','temporary') AND birth_date = $1::date
        AND similarity(lower(full_name), lower($2)) > 0.45 LIMIT 5`, [d.birth_date, d.full_name]);
      if (sim.length) throw new RegError('Ditemukan pasien dengan nama dan tanggal lahir mirip. Pastikan bukan pasien yang sama.', 409, { code: 'POSSIBLE_DUP', candidates: await patientSummaries(sim.map(r => r.patient_id)) });
    }
    const dupReview = await identicalDupGuard(d, input);
    pid = crypto.randomUUID(); newPatient = true;
    mrn = `RM-${pad(await nextCounter('MRN'), 6)}`;
    const verified = !!input.identity_verified && channel !== 'kiosk';
    qs.push(...patientQueries(pid, d, user.id, { mrn, verification: dupReview ? 'needs_review' : verified ? 'verified' : channel === 'kiosk' ? 'pending' : 'unverified' }));
    if (dupReview) qs.push(auditQ(user.id, 'PATIENT_POSSIBLE_DUPLICATE', { patientId: pid, resourceType: 'patient', resourceId: pid, channel, detail: dupReview }));
    nikForJob = d.nik || null;
    summary = { full_name: d.full_name, mrn };
  } else {
    const p = await one('SELECT * FROM reg.patient WHERE patient_id = $1', [pid]);
    if (!p) throw new RegError('Pasien tidak ditemukan.', 404);
    if (p.patient_status === 'merged') throw new RegError('Data pasien ini sudah digabung ke rekam medis lain. Cari ulang pasien.', 409, { code: 'MERGED', survivor: await patientSummary(await survivorOf(pid)) });
    if (p.deceased) throw new RegError('Pasien tercatat meninggal dunia.', 409);
    if (p.patient_status === 'inactive') throw new RegError('Data pasien nonaktif.', 409);
    if (p.patient_status === 'temporary' && !isIgd) throw new RegError('Pasien masih beridentitas sementara. Lakukan rekonsiliasi identitas terlebih dahulu.', 409);
    mrn = p.mrn;
    if (!input.allow_same_day && !(jkn && rj)) {
      const same = await one(`SELECT registration_number FROM reg.registration WHERE patient_id = $1 AND service_date = $2 AND clinic_code = $3 AND registration_status <> 'cancelled'`, [pid, serviceDate, clinic.code]);
      if (same) throw new RegError(`Pasien sudah terdaftar di ${clinic.name} pada tanggal tersebut (${same.registration_number}).`, 409, { code: 'DUP_REG' });
    }
    if (input.identity_verified && channel !== 'kiosk' && !['verified', 'needs_review'].includes(p.verification_status)) { // needs_review hanya selesai lewat telaah MPI
      qs.push([`UPDATE reg.patient SET verification_status = 'verified', updated_at = now(), updated_by = $2 WHERE patient_id = $1`, [pid, user.id]]);
    }
    const hasIhs = await one(`SELECT 1 FROM reg.patient_identifier WHERE patient_id = $1 AND identifier_type = 'IHS' AND is_active`, [pid]);
    if (!hasIhs) {
      const nikRow = await one(`SELECT 1 FROM reg.patient_identifier WHERE patient_id = $1 AND identifier_type = 'NIK' AND is_active`, [pid]);
      if (nikRow) nikForJob = 'existing';
    }
  }

  /* Proteksi klaim JKN & readmisi (double check). IGD tidak pernah diblokir: semua temuan menjadi informasi. */
  const guard = temporary ? null : await evaluateGuard({ patientId: newPatient ? null : pid, clinic, payer, serviceDate, visitType, referral, referralDate, skdp,
    parentId: parentReg?.registration_id, linkType, bpjsCard: newPatient ? input.patient?.bpjs : null,
    bpjsCardValue: jkn && !newPatient && vclaimConfig().configured ? await revealIdentifier(pid, 'BPJS') : null }, { online: jkn && !isIgd });
  const ack = input.guard_ack && typeof input.guard_ack === 'object' ? Object.fromEntries(Object.entries(input.guard_ack).slice(0, 20).map(([k, v]) => [String(k).slice(0, 30), String(v ?? '').slice(0, 300)])) : null;
  if (guard && !isIgd) {
    if (guard.blocked) {
      await logGuard({ patientId: newPatient ? null : pid, context: channel, result: guard, outcome: 'blocked', actorId: user.id });
      const b = guard.checks.find(c => c.level === 'block');
      throw new RegError(`${b.title}. ${b.detail}`, 409, { code: 'JKN_BLOCK', guard });
    }
    // kiosk/web/mobile: pasien tidak dapat mengonfirmasi peringatan → diloloskan dan ditandai untuk verifikasi loket (blok tetap berlaku)
    if (!['kiosk', 'web', 'mobile'].includes(channel) && missingAck(guard, ack).length) throw new RegError('Konfirmasi pemeriksaan proteksi klaim terlebih dahulu.', 409, { code: 'JKN_ACK', guard });
  }
  const serviceLine = isIgd ? 'igd' : clinic.service_line || 'reguler';
  const episodeGuard = jkn && rj && linkType !== 'internal_referral' ? 'jkn_rj' : null;
  const bpjsClass = guard?.checks.find(c => c.code === 'ELIGIBILITY' && c.level === 'ok')?.data?.kelas || null;

  // Nomor registrasi, encounter, antrean (counter atomik)
  const regId = crypto.randomUUID(); const encId = crypto.randomUUID();
  const regNumber = `REG-${ymd(serviceDate)}-${pad(await nextCounter(`REG|${serviceDate}`), 4)}`;
  const encClass = ENC_CLASS[visitType];
  const encNumber = `${ENC_PREFIX[encClass]}-${ymd(serviceDate)}-${pad(await nextCounter(`ENC|${encClass}|${serviceDate}`), 4)}`;
  const sameDay = serviceDate === today;
  const now = new Date().toISOString();
  const identityMethod = temporary ? 'temporary' : (['nik', 'mrn', 'ktp_scan', 'biometric', 'manual', 'ihs', 'bpjs'].includes(input.identity_method) ? input.identity_method : 'manual');
  const verifiedNow = !!input.identity_verified && channel !== 'kiosk';

  qs.push([`INSERT INTO reg.registration (registration_id, registration_number, patient_id, registration_channel, visit_type, registration_status,
      arrival_at, registered_at, service_date, organization_code, location_code, department_code, clinic_code, payer_code, referral_number,
      identity_method, identity_verified_by, identity_verified_at, temporary_identity, notes, created_by, arrival_source, temp_reason,
      service_line, episode_guard, referral_date, skdp_number, bpjs_class, parent_registration_id, link_type, guard_ack, sep_status)
    VALUES ($1,$2,$3,$4,$5,'registered',$6,now(),$7,$8,$9,$10,$11,$12,NULLIF($13,''),$14,$15,$16,$17,NULLIF($18,''),$19,NULLIF($20,''),NULLIF($21,''),
      $22,$23,$24::date,NULLIF($25,''),$26,$27,$28,$29,$30)`,
  [regId, regNumber, pid, channel, visitType, sameDay && channel !== 'kiosk' ? now : null, serviceDate, ORG, clinic.location_code, clinic.location_code, clinic.code, payer.code,
    referral, identityMethod, verifiedNow ? user.id : null, verifiedNow ? now : null, temporary, String(input.notes || '').slice(0, 500), user.id,
    isIgd ? String(input.arrival_source || '').slice(0, 40) : '', temporary ? String(input.unknown.reason).slice(0, 500) : '',
    serviceLine, episodeGuard, referralDate, linkType === 'internal_referral' ? parentReg.skdp_number || skdp : skdp, bpjsClass, parentReg?.registration_id || null, linkType,
    ack && Object.keys(ack).length ? JSON.stringify(ack) : null, jkn ? (linkType === 'internal_referral' ? 'induk' : 'belum') : null]]);
  if (skdp) qs.push([`UPDATE reg.control_letter SET status = 'used', used_registration_id = $1 WHERE letter_number = $2 AND patient_id = $3 AND status = 'active'`, [regId, skdp, pid]]);
  const encStatus = isIgd ? 'arrived' : (sameDay && channel !== 'kiosk' ? 'arrived' : 'planned');
  const triage = isIgd && [1, 2, 3, 4, 5].includes(Number(input.triage_level)) ? Number(input.triage_level) : null;
  qs.push([`INSERT INTO reg.encounter (encounter_id, registration_id, patient_id, encounter_number, encounter_class, service_type_code, status, period_start, organization_code, location_code, triage_level, triage_at, triage_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [encId, regId, pid, encNumber, encClass, clinic.code, encStatus, encStatus === 'arrived' ? now : null, ORG, clinic.location_code,
    triage, triage ? now : null, triage ? user.id : null]]);

  let queue = null;
  if (!isIgd) {
    const seq = await nextCounter(`Q|${ORG}|${clinic.location_code}|${clinic.code}|${serviceDate}|poli`);
    queue = { id: crypto.randomUUID(), number: `${clinic.queue_prefix}-${pad(seq, 3)}`, seq };
    qs.push([`INSERT INTO reg.queue_ticket (queue_id, registration_id, encounter_id, queue_date, organization_code, location_code, service_point_code, queue_type, queue_number, queue_sequence)
      VALUES ($1,$2,$3,$4,$5,$6,$7,'poli',$8,$9)`, [queue.id, regId, encId, serviceDate, ORG, clinic.location_code, clinic.code, queue.number, seq]]);
    qs.push([`INSERT INTO reg.queue_event (queue_id, event_type, actor_id, note) VALUES ($1,'issued',$2,$3)`, [queue.id, user.id, channel]]);
  }

  // Outbox SATUSEHAT (diproses worker; tidak memblokir pendaftaran — IGD local-first)
  if (nikForJob) qs.push(outboxQ('Patient', 'patient', pid, 'search', 'GET Patient?identifier=nik', `patient-search:${pid}`, { identifier: 'nik|<terenkripsi>', purpose: 'Cari Nomor IHS di MPI SATUSEHAT' }));
  qs.push(outboxQ('Encounter', 'encounter', encId, 'create', `POST Encounter (${encClass})`, `encounter-create:${encId}`, { class: encClass, status: encStatus, clinic: clinic.code, registration: regNumber }));
  qs.push(auditQ(user.id, newPatient ? (temporary ? 'PATIENT_CREATE_TEMPORARY' : 'PATIENT_CREATE') : 'REGISTRATION_CREATE', { patientId: pid, resourceType: 'registration', resourceId: regId, channel, detail: { registration: regNumber, encounter: encNumber, queue: queue?.number || null, clinic: clinic.code, payer: payer.code } }));

  try { await tx(qs); }
  catch (e) {
    if (isUnique(e, 'uq_identifier_active_token')) throw new RegError('NIK/identitas sudah terdaftar pada pasien lain (transaksi bersamaan). Cari ulang pasien.', 409, { code: 'DUP_NIK' });
    if (isUnique(e, 'uq_reg_jkn_rj_day')) throw new RegError('Pasien baru saja didaftarkan BPJS rawat jalan hari ini oleh petugas lain. Satu episode BPJS per hari — gunakan rujukan internal.', 409, { code: 'JKN_BLOCK' });
    throw e;
  }
  if (guard) await logGuard({ registrationId: regId, patientId: pid, context: channel, result: guard, ack, outcome: 'passed', actorId: user.id });
  return { registration_id: regId, registration_number: regNumber, encounter_id: encId, encounter_number: encNumber, queue_number: queue?.number || null,
    patient_id: pid, mrn, temp_id: tempId, new_patient: newPatient, service_date: serviceDate, clinic: clinic.name, summary,
    guard: guard ? guard.checks.filter(c => c.level !== 'ok') : [] };
}

/* ---------- detail & bukti ---------- */
export async function registrationDetail(id) {
  const r = await one(`SELECT r.*, r.service_date::text AS service_date, r.referral_date::text AS referral_date, c.name AS clinic_name, c.service_line AS clinic_line, c.bpjs_poli_code,
      py.name AS payer_name, py.payer_group, u.nama AS created_by_nama,
      pr.registration_number AS parent_number, pc.name AS parent_clinic, su.nama AS sep_by_nama,
      (SELECT json_agg(json_build_object('id', x.registration_id, 'number', x.registration_number, 'link', x.link_type, 'clinic', xc.name, 'status', x.registration_status) ORDER BY x.created_at)
         FROM reg.registration x LEFT JOIN reg.clinic xc ON xc.code = x.clinic_code WHERE x.parent_registration_id = r.registration_id) AS children,
      e.encounter_id, e.triage_level, e.encounter_number, e.encounter_class, e.status AS encounter_status, e.period_start,
      qt.queue_id, qt.queue_number, qt.status AS queue_status,
      (SELECT status FROM integ.satusehat_integration_log l WHERE l.local_resource_type = 'encounter' AND l.local_resource_id = e.encounter_id ORDER BY created_at DESC LIMIT 1) AS ss_status
    FROM reg.registration r LEFT JOIN reg.clinic c ON c.code = r.clinic_code LEFT JOIN reg.payer py ON py.code = r.payer_code
    LEFT JOIN users u ON u.id = r.created_by LEFT JOIN users su ON su.id = r.sep_by LEFT JOIN reg.encounter e ON e.registration_id = r.registration_id
    LEFT JOIN reg.registration pr ON pr.registration_id = r.parent_registration_id LEFT JOIN reg.clinic pc ON pc.code = pr.clinic_code
    LEFT JOIN reg.queue_ticket qt ON qt.registration_id = r.registration_id
    WHERE r.registration_id = $1 OR r.registration_number = $2 LIMIT 1`, [/^[0-9a-f-]{36}$/i.test(id) ? id : '00000000-0000-0000-0000-000000000000', String(id)]);
  if (!r) return null;
  return { ...r, patient: await patientSummary(r.patient_id) };
}

export async function patientHistory(pid) {
  // termasuk kunjungan dari rekam medis yang telah digabung ke pasien ini
  return q(`WITH RECURSIVE m AS (SELECT $1::uuid AS id UNION SELECT p.patient_id FROM reg.patient p JOIN m ON p.merged_into_patient_id = m.id)
    SELECT r.registration_id, r.registration_number, r.service_date::text AS service_date, r.visit_type, r.registration_channel, r.registration_status,
      c.name AS clinic_name, py.name AS payer_name, e.encounter_number, e.status AS encounter_status, qt.queue_number, r.patient_id <> $1 AS from_merged
    FROM reg.registration r JOIN m ON m.id = r.patient_id LEFT JOIN reg.clinic c ON c.code = r.clinic_code LEFT JOIN reg.payer py ON py.code = r.payer_code
    LEFT JOIN reg.encounter e ON e.registration_id = r.registration_id LEFT JOIN reg.queue_ticket qt ON qt.registration_id = r.registration_id
    ORDER BY r.service_date DESC, r.created_at DESC LIMIT 50`, [pid]);
}

// Nilai identifier asli (hanya untuk petugas berwenang; pemanggil wajib mencatat audit)
export async function revealIdentifier(pid, type) {
  const r = await one(`SELECT encode(identifier_value_encrypted, 'hex') AS v FROM reg.patient_identifier WHERE patient_id = $1 AND identifier_type = $2 AND is_active ORDER BY created_at DESC LIMIT 1`, [pid, type]);
  return r?.v ? decrypt(r.v) : null;
}

/* ---------- ubah data demografi (IHS tidak dapat diubah manual — UAT-11) ---------- */
export async function updatePatient(pid, input, user) {
  const p = await one('SELECT *, birth_date::text AS bd FROM reg.patient WHERE patient_id = $1', [pid]);
  if (!p) throw new RegError('Pasien tidak ditemukan.', 404);
  if (p.patient_status === 'merged') throw new RegError('Data sudah digabung; ubah data pada rekam medis survivor.', 409);
  const { d, e } = cleanPatient({ full_name: p.full_name, birth_date: p.bd, gender_code: p.gender_code, birth_place: p.birth_place, mother_name: p.mother_name, ...input });
  if (Object.keys(e).length) throw new RegError(Object.values(e)[0], 400, { fields: e });
  const qs = [[`UPDATE reg.patient SET full_name = $2, birth_date = $3::date, gender_code = $4, birth_place = NULLIF($5,''), mother_name = NULLIF($6,''),
      verification_status = CASE WHEN $7 THEN 'verified' ELSE verification_status END, updated_at = now(), updated_by = $8 WHERE patient_id = $1`,
  [pid, d.full_name, d.birth_date, d.gender_code, d.birth_place, d.mother_name, !!input.identity_verified, user.id]]];
  let nikForJob = false;
  if (input.nik !== undefined && d.nik) {
    const cur = await revealIdentifier(pid, 'NIK');
    if (cur !== d.nik) {
      const mism = nikMismatch(d.nik, { birthDate: d.birth_date, gender: d.gender_code });
      if (mism.length && !input.confirm_mismatch) throw new RegError(`Data tidak sesuai NIK: ${mism.join(', ')}.`, 409, { code: 'NIK_MISMATCH', mismatch: mism });
      const dup = await one(`SELECT patient_id FROM reg.patient_identifier WHERE identifier_type = 'NIK' AND identifier_value_token = $1 AND is_active AND patient_id <> $2`, [token('NIK', d.nik), pid]);
      if (dup) throw new RegError('NIK sudah terdaftar pada pasien lain. Gunakan menu Rekonsiliasi & Merge bila pasien yang sama.', 409, { code: 'DUP_NIK' });
      qs.push([`UPDATE reg.patient_identifier SET is_active = false, valid_to = now() WHERE patient_id = $1 AND identifier_type = 'NIK' AND is_active`, [pid]]);
      qs.push(identifierQ(pid, 'NIK', d.nik, { verification: input.identity_verified ? 'verified' : 'unverified', display: maskNik(d.nik) }));
      nikForJob = true;
    }
  }
  if (input.bpjs !== undefined) {
    qs.push([`UPDATE reg.patient_identifier SET is_active = false, valid_to = now() WHERE patient_id = $1 AND identifier_type = 'BPJS' AND is_active`, [pid]]);
    if (d.bpjs) qs.push(identifierQ(pid, 'BPJS', d.bpjs, { display: `${'x'.repeat(9)}${d.bpjs.slice(-4)}` }));
  }
  if (input.phone !== undefined) {
    qs.push([`DELETE FROM reg.patient_contact WHERE patient_id = $1 AND contact_type = 'phone'`, [pid]]);
    if (d.phone) qs.push([`INSERT INTO reg.patient_contact (patient_id, contact_type, value_encrypted, value_token, display_value, is_primary) VALUES ($1,'phone',decode($2,'hex'),$3,$4,true)`, [pid, encrypt(d.phone), token('PHONE', d.phone), maskPhone(d.phone)]]);
  }
  if (input.address !== undefined || input.city !== undefined) {
    qs.push([`DELETE FROM reg.patient_address WHERE patient_id = $1`, [pid]]);
    if (d.address || d.city) qs.push([`INSERT INTO reg.patient_address (patient_id, line_text, city_text) VALUES ($1,$2,$3)`, [pid, d.address, d.city]]);
  }
  if (nikForJob) qs.push(outboxQ('Patient', 'patient', pid, 'search', 'GET Patient?identifier=nik', `patient-search:${pid}:${Date.now()}`, { identifier: 'nik|<terenkripsi>', purpose: 'Cari Nomor IHS (NIK diperbarui)' }));
  qs.push(auditQ(user.id, 'PATIENT_UPDATE', { patientId: pid, resourceType: 'patient', resourceId: pid, detail: { fields: Object.keys(input).filter(k => !['confirm_mismatch'].includes(k)) } }));
  try { await tx(qs); } catch (err) { if (isUnique(err, 'uq_identifier_active_token')) throw new RegError('Identitas sudah dipakai pasien lain.', 409); throw err; }
}

/* ---------- rekonsiliasi / merge terkontrol (Blueprint 2.3, 8; UAT-07) ----------
   Merge tidak menghapus histori: pasien yang digabung berstatus 'merged' + menunjuk survivor;
   kunjungannya tetap tercatat dan tampil di riwayat survivor; identifier dipindah bila survivor belum punya. */
export async function mergePreview(survivorId, mergedId) {
  if (survivorId === mergedId) throw new RegError('Pilih dua pasien yang berbeda.');
  const [s, m] = await patientSummaries([survivorId, mergedId]);
  if (!s || !m) throw new RegError('Pasien tidak ditemukan.', 404);
  if (s.patient_status === 'merged' || m.patient_status === 'merged') throw new RegError('Salah satu pasien sudah digabung sebelumnya.', 409);
  if (s.patient_status === 'temporary' && m.patient_status !== 'temporary') throw new RegError('Survivor sebaiknya pasien dengan identitas definitif; tukar posisi pilihan.', 409);
  const counts = await one(`SELECT (SELECT COUNT(*)::int FROM reg.registration WHERE patient_id = $1) AS registrations,
      (SELECT COUNT(*)::int FROM reg.encounter WHERE patient_id = $1) AS encounters,
      (SELECT COUNT(*)::int FROM reg.patient_identifier WHERE patient_id = $1 AND is_active AND identifier_type NOT IN ('MRN','TEMP')) AS identifiers`, [mergedId]);
  const conflicts = await q(`SELECT a.identifier_type FROM reg.patient_identifier a JOIN reg.patient_identifier b ON b.identifier_type = a.identifier_type
      AND b.patient_id = $1 AND b.is_active WHERE a.patient_id = $2 AND a.is_active AND a.identifier_type IN ('NIK','IHS','BPJS') AND a.identifier_value_token <> b.identifier_value_token`, [survivorId, mergedId]);
  return { survivor: s, merged: m, impact: counts, conflicts: conflicts.map(c => c.identifier_type) };
}

export async function mergePatients(survivorId, mergedId, { reason_code, reason_text }, user) {
  const pv = await mergePreview(survivorId, mergedId);
  if (pv.conflicts.length) throw new RegError(`Identitas bertentangan (${pv.conflicts.join(', ')}): kedua pasien memiliki nilai berbeda. Tidak dapat digabung otomatis.`, 409, { code: 'CONFLICT' });
  if (!['TEMP_RESOLVED', 'DUPLICATE', 'DATA_ENTRY'].includes(reason_code)) throw new RegError('Pilih alasan penggabungan.');
  if (String(reason_text || '').trim().length < 10) throw new RegError('Uraikan alasan penggabungan (min. 10 karakter).');
  const mergeId = crypto.randomUUID();
  await tx([
    // pindahkan NIK/IHS/BPJS yang belum dimiliki survivor
    [`UPDATE reg.patient_identifier SET patient_id = $1 WHERE patient_id = $2 AND is_active AND identifier_type IN ('NIK','IHS','BPJS')
      AND NOT EXISTS (SELECT 1 FROM reg.patient_identifier b WHERE b.patient_id = $1 AND b.identifier_type = reg.patient_identifier.identifier_type AND b.is_active)`, [survivorId, mergedId]],
    [`UPDATE reg.patient_identifier SET is_active = false, valid_to = now() WHERE patient_id = $1 AND is_active AND identifier_type IN ('NIK','IHS','BPJS')`, [mergedId]],
    [`UPDATE reg.patient SET patient_status = 'merged', merged_into_patient_id = $1, updated_at = now(), updated_by = $3 WHERE patient_id = $2`, [survivorId, mergedId, user.id]],
    [`INSERT INTO reg.patient_merge_history (merge_id, survivor_patient_id, merged_patient_id, reason_code, reason_text, approved_by) VALUES ($1,$2,$3,$4,$5,$6)`,
      [mergeId, survivorId, mergedId, reason_code, String(reason_text).trim().slice(0, 1000), user.id]],
    auditQ(user.id, 'PATIENT_MERGE', { patientId: survivorId, resourceType: 'patient_merge', resourceId: mergeId, detail: { merged: mergedId, reason: reason_code, impact: pv.impact } }),
  ]);
  return { merge_id: mergeId, ...pv };
}

/* ---------- kiosk: token identifikasi berumur pendek (pasien terikat ke sesi pendaftaran) ---------- */
export const kioskToken = pid => { const exp = Date.now() + 10 * 60_000; return `${exp}.${token('KIOSK', `${pid}|${exp}`)}`; };
export function verifyKioskToken(tok, pid) {
  const [exp, sig] = String(tok || '').split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expect = token('KIOSK', `${pid}|${exp}`);
  return expect.length === sig.length && crypto.timingSafeEqual(Buffer.from(expect), Buffer.from(sig));
}

/* Identifikasi di kiosk: NIK atau No. RM + tanggal lahir harus cocok (dua faktor), hasil tersamarkan. */
export async function kioskIdentify({ id, birth_date }) {
  const s = String(id || '').trim();
  const bd = String(birth_date || '').slice(0, 10);
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(bd)) throw new RegError('Masukkan NIK atau No. RM dan tanggal lahir.');
  let pid = null;
  if (/^\d{16}$/.test(s.replace(/\D/g, '')) && s.replace(/\D/g, '').length === 16) {
    const r = await one(`SELECT patient_id FROM reg.patient_identifier WHERE identifier_type = 'NIK' AND identifier_value_token = $1 AND is_active`, [token('NIK', s.replace(/\D/g, ''))]);
    pid = r?.patient_id;
  } else if (normMrn(s)) pid = (await one('SELECT patient_id FROM reg.patient WHERE mrn = $1', [normMrn(s)]))?.patient_id;
  if (pid) pid = await survivorOf(pid);
  const p = pid ? await one(`SELECT patient_id, birth_date::text AS bd, patient_status FROM reg.patient WHERE patient_id = $1`, [pid]) : null;
  if (!p || p.bd !== bd || !['active'].includes(p.patient_status)) return null;
  const sum = await patientSummary(pid);
  const parts = sum.full_name.split(' ');
  return {
    patient_id: pid, token: kioskToken(pid),
    display: { name: parts.map((w, i) => (i === 0 ? w : `${w[0]}${'*'.repeat(Math.max(1, w.length - 1))}`)).join(' '), mrn: sum.mrn, nik_masked: sum.nik_masked, birth_date: sum.birth_date, gender_code: sum.gender_code, ihs: !!sum.ihs },
  };
}

/* v0.82.0: nama (praktis) identik + tanggal lahir sama → konfirmasi "bukan pasien yang sama" wajib beralasan,
   dan pasien baru ditandai "Perlu ditinjau" agar masuk telaah MPI (cegah nomor RM ganda). Dipakai register() & createPatient(). */
async function identicalDupGuard(d, input) {
  if (!input.confirm_new) return null;
  const near = await q(`SELECT patient_id FROM reg.patient WHERE patient_status IN ('active','temporary') AND birth_date = $1::date
    AND (replace(lower(full_name), ' ', '') = replace(lower($2), ' ', '') OR similarity(lower(full_name), lower($2)) >= 0.8) LIMIT 5`, [d.birth_date, d.full_name]);
  if (!near.length) return null;
  const reason = String(input.dup_reason || '').trim().slice(0, 300);
  if (reason.length < 10) throw new RegError('Nama dan tanggal lahir identik dengan pasien yang sudah ada. Gunakan pasien lama, atau tuliskan alasan (min. 10 karakter) bila memang orang berbeda.', 409,
    { code: 'IDENTICAL_DUP', candidates: await patientSummaries(near.map(r => r.patient_id)) });
  return { reason, similar_to: near.map(r => r.patient_id) };
}

/* ---------- pembuatan pasien MPI tanpa registrasi kunjungan (REST POST /api/reg/patients) ----------
   Aturan sama dengan pasien baru di register(): validasi, cek NIK vs tgl lahir/JK, NIK unik, kandidat duplikat
   (nama + tgl lahir) wajib dikonfirmasi `confirm_new`, MRN dari counter atomik, outbox pencarian IHS, audit. */
export async function createPatient(input, user, { source = 'api' } = {}) {
  const { d, e } = cleanPatient(input);
  if (Object.keys(e).length) throw new RegError(Object.values(e)[0], 400, { code: 'VALIDATION', fields: e });
  if (d.nik) {
    const mism = nikMismatch(d.nik, { birthDate: d.birth_date, gender: d.gender_code });
    if (mism.length && !input.confirm_mismatch) throw new RegError(`Data tidak sesuai NIK: ${mism.join(', ')}.`, 409, { code: 'NIK_MISMATCH', mismatch: mism });
    const dup = await one(`SELECT patient_id FROM reg.patient_identifier WHERE identifier_type = 'NIK' AND identifier_value_token = $1 AND is_active`, [token('NIK', d.nik)]);
    if (dup) throw new RegError('NIK sudah terdaftar. Gunakan data pasien yang ada.', 409, { code: 'DUP_NIK', patient: await patientSummary(await survivorOf(dup.patient_id)) });
  }
  if (d.bpjs) {
    const dup = await one(`SELECT patient_id FROM reg.patient_identifier WHERE identifier_type = 'BPJS' AND identifier_value_token = $1 AND is_active`, [token('BPJS', d.bpjs)]);
    if (dup) throw new RegError('Nomor kartu BPJS sudah terdaftar pada pasien lain.', 409, { code: 'DUP_BPJS', patient: await patientSummary(await survivorOf(dup.patient_id)) });
  }
  if (!input.confirm_new) {
    const sim = await q(`SELECT patient_id FROM reg.patient WHERE patient_status IN ('active','temporary') AND birth_date = $1::date
      AND similarity(lower(full_name), lower($2)) > 0.45 LIMIT 5`, [d.birth_date, d.full_name]);
    if (sim.length) throw new RegError('Ditemukan pasien dengan nama dan tanggal lahir mirip. Kirim ulang dengan "confirm_new": true bila memang pasien berbeda.', 409, { code: 'POSSIBLE_DUP', candidates: await patientSummaries(sim.map(r => r.patient_id)) });
  }
  const dupReview = await identicalDupGuard(d, input);
  const pid = crypto.randomUUID();
  const mrn = `RM-${pad(await nextCounter('MRN'), 6)}`;
  const qs = patientQueries(pid, d, user.id, { mrn, verification: dupReview ? 'needs_review' : input.identity_verified ? 'verified' : 'unverified' });
  if (dupReview) qs.push(auditQ(user.id, 'PATIENT_POSSIBLE_DUPLICATE', { patientId: pid, resourceType: 'patient', resourceId: pid, channel: source, detail: dupReview }));
  if (d.nik) qs.push(outboxQ('Patient', 'patient', pid, 'search', 'GET Patient?identifier=nik', `patient-search:${pid}`, { identifier: 'nik|<terenkripsi>', purpose: 'Cari Nomor IHS di MPI SATUSEHAT' }));
  qs.push(auditQ(user.id, 'PATIENT_CREATE', { patientId: pid, resourceType: 'patient', resourceId: pid, channel: source, detail: { mrn, fields: Object.keys(d).filter(k => d[k]) } }));
  try { await tx(qs); }
  catch (err) { if (isUnique(err, 'uq_identifier_active_token')) throw new RegError('NIK/identitas sudah terdaftar pada pasien lain (transaksi bersamaan).', 409, { code: 'DUP_NIK' }); throw err; }
  return { patient_id: pid, mrn, patient: await patientSummary(pid) };
}
