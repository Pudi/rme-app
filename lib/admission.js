import 'server-only';
import { q, one, tx } from './db';
import { RegError, audit, nextCounter, register, registrationDetail, revealIdentifier, todayJakarta } from './registration';
import { VclaimError, buildSepRequest, insertSep, vclaimConfig } from './vclaim';

const ymd = d => String(d).replace(/-/g, '');
const pad = (n, w) => String(n).padStart(w, '0');
export const SEP_RE = /^[0-9A-Z]{19}$/;

/* ===== Alih poli (eksekutif/spesialis) → IGD =====
   Kasus: pasien Umum di poli eksekutif, dokter memutuskan MRS dan pasien memakai BPJS.
   1) Episode poli ditutup (end_reason alih_igd) — tagihan poli tetap penjamin asal (Umum), tidak dihapus/diubah.
   2) Registrasi IGD baru tertaut (link_type switch_igd) dengan penjamin pilihan (BPJS) → triase IGD → SEP IGD → SEP RI dari IGD.
   IGD tidak pernah diblokir proteksi klaim; temuan menjadi informasi. */
export async function switchToIgd(regId, { payer_code, reason, triage_level }, user) {
  const r = await registrationDetail(regId);
  if (!r) throw new RegError('Registrasi tidak ditemukan.', 404);
  if (r.registration_status === 'cancelled') throw new RegError('Registrasi sudah dibatalkan.', 409);
  if (!['outpatient', 'control'].includes(r.visit_type)) throw new RegError('Alih ke IGD hanya dari kunjungan rawat jalan.', 409);
  if (r.end_reason) throw new RegError(`Kunjungan ini sudah ditutup (${r.end_reason}).`, 409);
  if (r.service_date !== todayJakarta()) throw new RegError('Alih ke IGD hanya untuk kunjungan hari ini.', 409);
  if (String(reason || '').trim().length < 5) throw new RegError('Tuliskan alasan/indikasi alih ke IGD (min. 5 karakter).', 400, { field: 'reason' });
  const created = await register({
    channel: 'igd_desk', patient_id: r.patient_id, payer_code: payer_code || r.payer_code, triage_level,
    arrival_source: `Alih dari ${r.clinic_line === 'eksekutif' ? 'poli eksekutif' : 'poli'}`, identity_method: 'mrn', identity_verified: true,
    link_type: 'switch_igd', parent_registration_id: r.registration_id, notes: `Alih dari ${r.registration_number} (${r.clinic_name}): ${String(reason).trim()}`.slice(0, 500),
  }, user);
  await tx([
    [`UPDATE reg.registration SET ended_at = now(), end_reason = 'alih_igd' WHERE registration_id = $1`, [r.registration_id]],
    [`UPDATE reg.encounter SET status = 'finished', period_start = COALESCE(period_start, now()), period_end = now() WHERE registration_id = $1 AND status NOT IN ('finished','cancelled')`, [r.registration_id]],
    [`UPDATE reg.queue_ticket SET status = 'done', completed_at = now() WHERE registration_id = $1 AND status IN ('waiting','called','serving')`, [r.registration_id]],
  ]);
  await audit(user.id, 'REGISTRATION_SWITCH_IGD', { patientId: r.patient_id, resourceType: 'registration', resourceId: r.registration_id,
    detail: { from: r.registration_number, from_payer: r.payer_code, to: created.registration_number, to_payer: payer_code || r.payer_code } });
  return created;
}

/* ===== SEP ===== bridging V-Claim bila terkonfigurasi; selain itu nomor SEP dari aplikasi V-Claim dicatat manual (divalidasi format & unik) */
export async function recordSep(regId, { mode, sep_number }, user) {
  const r = await registrationDetail(regId);
  if (!r) throw new RegError('Registrasi tidak ditemukan.', 404);
  if (r.payer_group !== 'jkn') throw new RegError('SEP hanya untuk penjamin BPJS Kesehatan.', 409);
  if (r.registration_status === 'cancelled') throw new RegError('Registrasi sudah dibatalkan.', 409);
  if (r.link_type === 'internal_referral') throw new RegError(`Rujukan internal memakai SEP registrasi induk (${r.parent_number}).`, 409);
  if (r.sep_number) throw new RegError(`SEP sudah tercatat: ${r.sep_number}.`, 409);
  let no; let status;
  if (mode === 'bridge') {
    if (!vclaimConfig().configured) throw new RegError('Bridging V-Claim belum dikonfigurasi. Catat nomor SEP secara manual.', 409, { code: 'NOT_CONFIGURED' });
    const card = await revealIdentifier(r.patient_id, 'BPJS');
    if (!card) throw new RegError('No. kartu BPJS pasien belum tercatat.', 409);
    try {
      const res = await insertSep(buildSepRequest({ reg: r, noKartu: card, kelas: r.bpjs_class, user: user.nama || user.username, poliCode: r.bpjs_poli_code, igd: r.visit_type === 'emergency' }));
      no = res.noSep; status = 'terbit';
    } catch (e) {
      await audit(user.id, 'SEP_CREATE', { patientId: r.patient_id, resourceType: 'registration', resourceId: r.registration_id, outcome: 'failure', detail: { error: e.code || 'ERR' } });
      if (e instanceof VclaimError) throw new RegError(`V-Claim: ${e.message}`, 502, { code: e.code });
      throw e;
    }
  } else {
    no = String(sep_number || '').trim().toUpperCase().replace(/\s/g, '');
    if (!SEP_RE.test(no)) throw new RegError('Format nomor SEP tidak valid (19 karakter huruf/angka, mis. 1301R0010125V000123).', 400, { field: 'sep_number' });
    status = 'manual';
  }
  try {
    await q(`UPDATE reg.registration SET sep_number = $2, sep_status = $3, sep_at = now(), sep_by = $4 WHERE registration_id = $1`, [r.registration_id, no, status, user.id]);
  } catch (e) {
    if (e?.code === '23505') throw new RegError(`Nomor SEP ${no} sudah dipakai registrasi lain.`, 409, { code: 'DUP_SEP' });
    throw e;
  }
  await audit(user.id, 'SEP_CREATE', { patientId: r.patient_id, resourceType: 'registration', resourceId: r.registration_id, detail: { sep: no, mode: status } });
  return { sep_number: no, sep_status: status };
}

/* ===== Surat Kontrol / SKDP ===== nomor lokal SKDP-YYYYMMDD-####; nomor surat kontrol V-Claim (bila dibuat di V-Claim) dicatat di bpjs_number */
export async function createControlLetter(regId, b, user) {
  const r = await registrationDetail(regId);
  if (!r) throw new RegError('Registrasi tidak ditemukan.', 404);
  if (r.registration_status === 'cancelled') throw new RegError('Registrasi sudah dibatalkan.', 409);
  const date = String(b.control_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= r.service_date) throw new RegError('Tanggal kontrol harus setelah tanggal kunjungan.', 400, { field: 'control_date' });
  const max = new Date(Date.parse(`${r.service_date}T00:00:00Z`) + 90 * 864e5).toISOString().slice(0, 10);
  if (date > max) throw new RegError('Tanggal kontrol maksimal 90 hari setelah kunjungan.', 400, { field: 'control_date' });
  const kind = b.kind === 'spri' ? 'spri' : 'kontrol';
  const clinic = await one('SELECT code, name FROM reg.clinic WHERE code = $1 AND is_active', [b.clinic_code || r.clinic_code]);
  if (!clinic) throw new RegError('Poli kontrol tidak dikenal.', 400, { field: 'clinic_code' });
  const bpjsNo = String(b.bpjs_number || '').trim().toUpperCase().slice(0, 40);
  const number = `${kind === 'spri' ? 'SPRI' : 'SKDP'}-${ymd(date)}-${pad(await nextCounter(`SKDP|${date}`), 4)}`;
  const row = await one(`INSERT INTO reg.control_letter (letter_number, patient_id, source_registration_id, kind, control_date, clinic_code, practitioner_name, diagnosis, reason, bpjs_number, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,NULLIF($7,''),NULLIF($8,''),NULLIF($9,''),NULLIF($10,''),$11) RETURNING letter_id, letter_number`,
  [number, r.patient_id, r.registration_id, kind, date, clinic.code, String(b.practitioner_name || '').trim().slice(0, 160), String(b.diagnosis || '').trim().slice(0, 300),
    String(b.reason || '').trim().slice(0, 300), bpjsNo, user.id]);
  await audit(user.id, 'CONTROL_LETTER_CREATE', { patientId: r.patient_id, resourceType: 'control_letter', resourceId: row.letter_id, detail: { number, date, clinic: clinic.code, kind } });
  return { ...row, control_date: date, clinic: clinic.name };
}

export async function controlLetter(id) {
  return one(`SELECT l.*, l.control_date::text AS control_date, c.name AS clinic_name, r.registration_number, r.sep_number, r.service_date::text AS source_date,
      sc.name AS source_clinic, u.nama AS created_by_nama
    FROM reg.control_letter l JOIN reg.clinic c ON c.code = l.clinic_code LEFT JOIN reg.registration r ON r.registration_id = l.source_registration_id
    LEFT JOIN reg.clinic sc ON sc.code = r.clinic_code LEFT JOIN users u ON u.id = l.created_by
    WHERE l.letter_id::text = $1 OR l.letter_number = $1 LIMIT 1`, [String(id)]);
}

export async function lettersOf(regId) {
  return q(`SELECT letter_id, letter_number, kind, control_date::text AS control_date, status, c.name AS clinic_name FROM reg.control_letter l JOIN reg.clinic c ON c.code = l.clinic_code
    WHERE source_registration_id = $1 ORDER BY created_at DESC`, [regId]);
}

/* ===== Gelang: tujuan printer menurut jenis kelamin (& usia anak) + template ZPL (printer gelang thermal 203/300 dpi) ===== */
export function wristbandPurposes(p) {
  const age = p.birth_date ? (Date.now() - Date.parse(`${p.birth_date}T00:00:00`)) / (365.25 * 864e5) : null;
  const sex = p.gender_code === 'male' ? 'gelang_l' : p.gender_code === 'female' ? 'gelang_p' : null;
  return [...(age != null && age < 12 ? ['gelang_anak'] : []), ...(sex ? [sex] : ['gelang_l', 'gelang_p'])];
}
const zf = v => String(v ?? '').replace(/[\^~\\]/g, ' ').trim();
export function wristbandZpl(r) {
  const p = r.patient;
  const dob = p.birth_date ? p.birth_date.split('-').reverse().join('-') : '-';
  const sex = p.gender_code === 'male' ? 'L' : p.gender_code === 'female' ? 'P' : '-';
  const id = p.temp_id && p.patient_status === 'temporary' ? `ID SEMENTARA ${p.temp_id}` : `RM ${p.mrn}`;
  // pita 1 inci, teks diputar 90° (^FWB) agar memanjang di sepanjang gelang
  return ['^XA', '^CI28', '^PW320', '^LL2400', '^LH0,0', '^FWB',
    `^FO30,620^A0B,46,40^FD${zf(p.full_name).slice(0, 34)}^FS`,
    `^FO95,620^A0B,32,30^FD${zf(id)}  ·  ${sex}  ·  ${dob}^FS`,
    `^FO145,620^A0B,28,26^FD${zf(r.encounter_number)}  ·  ${zf(r.payer_name)}^FS`,
    '^FO200,620^A0B,24,22^FDRSUD R.T. NOTOPURO SIDOARJO^FS',
    `^FO40,330^BQN,2,5^FDMA,${zf(r.encounter_number)}^FS`,
    '^XZ'].join('\n');
}
