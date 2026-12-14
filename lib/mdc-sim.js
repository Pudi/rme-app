/* Simulator alat medis (v0.88.0) — MURNI. Membuat pesan mentah persis seperti yang dikirim alat/gateway nyata
   (HL7 ORU^R01, ASTM E1394, FHIR Observation, DICOM JSON) agar seluruh jalur parse → cocokkan pasien → simpan teruji
   tanpa perangkat keras. Dipakai tombol "Kirim data simulasi" dan skrip scripts/tools/mdc-gateway-sim.mjs. */
import { hl7Ts } from './mdc-parse.js';

const rnd = (lo, hi, dec = 0) => { const v = lo + Math.random() * (hi - lo); const f = 10 ** dec; return Math.round(v * f) / f; };
const ymd = d => (d ? String(d).slice(0, 10).replace(/-/g, '') : '');
const hl7Name = n => { const p = String(n || 'PASIEN').trim().split(/\s+/); return `${p.length > 1 ? p[p.length - 1] : p[0]}^${p.length > 1 ? p.slice(0, -1).join(' ') : ''}`; };
const ctl = () => `SIM${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1e4)}`;

/* Tanda vital realistis; abnormal=true menghasilkan pola pemburukan (untuk menguji alert EWS) */
export function sampleVitals(abnormal = false) {
  return abnormal
    ? { sbp: rnd(85, 95), dbp: rnd(50, 58), hr: rnd(118, 132), rr: rnd(24, 28), temp: rnd(38.6, 39.4, 1), spo2: rnd(89, 92) }
    : { sbp: rnd(108, 138), dbp: rnd(68, 86), hr: rnd(64, 96), rr: rnd(14, 20), temp: rnd(36.4, 37.3, 1), spo2: rnd(95, 99) };
}
const VITAL_OBX = [ // [kode MDC IEEE 11073, nama MDC, LOINC, satuan UCUM, kunci]
  ['150021', 'MDC_PRESS_BLD_NONINV_SYS', '8480-6', 'mm[Hg]', 'sbp'], ['150022', 'MDC_PRESS_BLD_NONINV_DIA', '8462-4', 'mm[Hg]', 'dbp'],
  ['147842', 'MDC_ECG_HEART_RATE', '8867-4', '/min', 'hr'], ['151562', 'MDC_RESP_RATE', '9279-1', '/min', 'rr'],
  ['150456', 'MDC_PULS_OXIM_SAT_O2', '59408-5', '%', 'spo2'], ['150364', 'MDC_TEMP_BODY', '8310-5', 'Cel', 'temp'],
];

export function simVitalHL7({ station = 'MONITOR-SIM', patient = {}, abnormal = false, at = new Date() } = {}) {
  const v = sampleVitals(abnormal); const ts = hl7Ts(at);
  const seg = [`MSH|^~\\&|${station}|RSUD-RTN|RME|RSUD-RTN|${ts}||ORU^R01^ORU_R01|${ctl()}|P|2.6|||AL|NE||UNICODE UTF-8|||IHE_PCD_001^IHE PCD^1.3.6.1.4.1.19376.1.6.1.1.1^ISO`,
    `PID|||${patient.mrn || ''}^^^RME^MR||${hl7Name(patient.name)}||${ymd(patient.birth_date)}|${patient.sex || ''}`,
    `PV1||I|${patient.location || ''}`,
    `OBR|1|||182777000^monitoring of patient^SCT|||${ts}`];
  VITAL_OBX.forEach(([mdc, name, loinc, unit, k], i) => seg.push(`OBX|${i + 1}|NM|${mdc}^${name}^MDC^${loinc}^^LN|1.0.0.${i + 1}|${v[k]}|${unit}^${unit}^UCUM|||||F|||${ts}||||${station}`));
  return { raw: seg.join('\r'), values: v };
}
export function simVitalFHIR({ station = 'MONITOR-SIM', patient = {}, abnormal = false, at = new Date() } = {}) {
  const v = sampleVitals(abnormal); const t = at.toISOString();
  const q = (code, display, val, unit) => ({ resourceType: 'Observation', status: 'final', category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'vital-signs' }] }],
    code: { coding: [{ system: 'http://loinc.org', code, display }] }, subject: { identifier: { value: patient.mrn || '' } }, effectiveDateTime: t,
    valueQuantity: { value: val, unit, system: 'http://unitsofmeasure.org', code: unit }, device: { identifier: { value: station } } });
  const bp = { resourceType: 'Observation', status: 'final', code: { coding: [{ system: 'http://loinc.org', code: '85354-9', display: 'Blood pressure panel' }] },
    subject: { identifier: { value: patient.mrn || '' } }, effectiveDateTime: t, device: { identifier: { value: station } },
    component: [{ code: { coding: [{ system: 'http://loinc.org', code: '8480-6' }] }, valueQuantity: { value: v.sbp, code: 'mm[Hg]' } },
      { code: { coding: [{ system: 'http://loinc.org', code: '8462-4' }] }, valueQuantity: { value: v.dbp, code: 'mm[Hg]' } }] };
  const entry = [bp, q('8867-4', 'Heart rate', v.hr, '/min'), q('9279-1', 'Respiratory rate', v.rr, '/min'), q('59408-5', 'SpO2', v.spo2, '%'), q('8310-5', 'Body temperature', v.temp, 'Cel')];
  return { raw: JSON.stringify({ resourceType: 'Bundle', id: ctl(), type: 'collection', entry: entry.map(resource => ({ resource })) }), values: v };
}

/* Nilai lab: sebagian besar dalam rentang rujukan, sesekali di luar (menguji flag H/L) */
function labValue(it, abnormal) {
  if (it.result_type !== 'numeric') return it.ref_text || 'Non reaktif';
  const lo = it.ref_low != null ? Number(it.ref_low) : 0, hi = it.ref_high != null ? Number(it.ref_high) : lo + 10;
  const dec = hi - lo < 5 ? 2 : hi - lo < 50 ? 1 : 0;
  return abnormal && Math.random() < 0.5 ? rnd(hi * 1.1, hi * 1.4, dec) : rnd(lo + (hi - lo) * 0.15, hi - (hi - lo) * 0.15, dec);
}
const ASTM_CODE = { 'PK-HB': 'HGB', 'PK-HCT': 'HCT', 'PK-WBC': 'WBC', 'PK-PLT': 'PLT', 'PK-RBC': 'RBC', 'PK-GDS': 'GLU', 'PK-UREUM': 'UREA', 'PK-CREA': 'CREA', 'PK-SGOT': 'AST', 'PK-SGPT': 'ALT',
  'PK-ALB': 'ALB', 'PK-UA': 'UA', 'PK-CHOL': 'CHOL', 'PK-TG': 'TG', 'PK-NA': 'NA', 'PK-K': 'K', 'PK-CL': 'CL', 'PK-CRP': 'CRP' };
export function simLabASTM({ station = 'ANALYZER-SIM', patient = {}, order = {}, abnormal = false, at = new Date() } = {}) {
  const ts = hl7Ts(at).slice(0, 14);
  const rec = [`H|\\^&|${ctl()}||${station}^1.0|||||||P|1|${ts}`, `P|1||${patient.mrn || ''}||${hl7Name(patient.name)}||${ymd(patient.birth_date)}|${patient.sex || ''}`,
    `O|1|${order.number || ''}||^^^ALL|R|${ts}|${ts}|||||||${ts}|Serum`];
  (order.items || []).filter(i => i.result_type !== 'report').forEach((it, k) => rec.push(`R|${k + 1}|^^^${ASTM_CODE[it.service_code] || it.service_code}|${labValue(it, abnormal)}|${it.unit || ''}|${it.ref_low ?? ''}-${it.ref_high ?? ''}|||F||SIM|${ts}|${ts}|${station}`));
  rec.push('L|1|N');
  return { raw: rec.join('\r') };
}
export function simLabHL7({ station = 'ANALYZER-SIM', patient = {}, order = {}, abnormal = false, at = new Date() } = {}) {
  const ts = hl7Ts(at);
  const seg = [`MSH|^~\\&|${station}|LAB|RME|RSUD-RTN|${ts}||ORU^R01|${ctl()}|P|2.5.1`, `PID|||${patient.mrn || ''}^^^RME^MR||${hl7Name(patient.name)}||${ymd(patient.birth_date)}|${patient.sex || ''}`,
    `OBR|1|${order.number || ''}|${order.number || ''}|LAB^Laboratorium|||${ts}`];
  (order.items || []).filter(i => i.result_type !== 'report').forEach((it, k) => {
    const v = labValue(it, abnormal); const nm = typeof v === 'number';
    seg.push(`OBX|${k + 1}|${nm ? 'NM' : 'ST'}|${it.loinc || it.service_code}^${it.name}^${it.loinc ? 'LN' : 'L'}^${it.service_code}^^L||${v}|${it.unit || ''}|${it.ref_low ?? ''}-${it.ref_high ?? ''}||||F|||${ts}`);
  });
  return { raw: seg.join('\r') };
}
export function simEkgHL7({ station = 'EKG-SIM', patient = {}, order = {}, at = new Date() } = {}) {
  const ts = hl7Ts(at); const hr = rnd(62, 92); const qt = rnd(360, 400);
  const qtc = Math.round(qt / Math.sqrt(60 / hr));
  const seg = [`MSH|^~\\&|${station}|KARDIO|RME|RSUD-RTN|${ts}||ORU^R01|${ctl()}|P|2.5.1`, `PID|||${patient.mrn || ''}^^^RME^MR||${hl7Name(patient.name)}||${ymd(patient.birth_date)}|${patient.sex || ''}`,
    `OBR|1|${order.number || ''}|${order.number || ''}|11524-6^EKG study^LN|||${ts}`,
    `OBX|1|NM|8867-4^Heart rate^LN||${hr}|/min|||||F`, `OBX|2|NM|8625-6^P-R interval^LN||${rnd(140, 190)}|ms|||||F`, `OBX|3|NM|8633-0^QRS duration^LN||${rnd(80, 104)}|ms|||||F`,
    `OBX|4|NM|8634-8^Q-T interval^LN||${qt}|ms|||||F`, `OBX|5|NM|8636-3^Q-T interval corrected^LN||${qtc}|ms|||||F`, `OBX|6|NM|8632-2^QRS axis^LN||${rnd(10, 70)}|deg|||||F`,
    `OBX|7|TX|18844-1^EKG impression^LN||Irama sinus ${hr} x/menit, aksis normal. Tidak tampak perubahan ST-T bermakna. (Interpretasi mesin - wajib dikonfirmasi dokter)||||||F`];
  return { raw: seg.join('\r') };
}
const MODALITY = name => (/CT/i.test(name) ? 'CT' : /MRI/i.test(name) ? 'MR' : /USG/i.test(name) ? 'US' : /mammo/i.test(name) ? 'MG' : 'DX');
export function simStudyDICOM({ station = 'MODALITY-SIM', patient = {}, order = {}, at = new Date() } = {}) {
  const it = (order.items || [])[0] || { name: 'Pemeriksaan radiologi' };
  const w = new Date(at.getTime() + 7 * 3600000).toISOString();
  const uid = `1.2.826.0.1.3680043.10.1088.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
  const mod = MODALITY(it.name); const series = mod === 'CT' || mod === 'MR' ? rnd(3, 6) : 1;
  const nm = String(patient.name || '').trim().split(/\s+/);
  return { raw: JSON.stringify({
    '0020000D': { vr: 'UI', Value: [uid] }, '00080050': { vr: 'SH', Value: [order.number || ''] }, '00100020': { vr: 'LO', Value: [patient.mrn || ''] },
    '00100010': { vr: 'PN', Value: [{ Alphabetic: `${nm[nm.length - 1] || ''}^${nm.slice(0, -1).join(' ')}` }] }, '00100030': { vr: 'DA', Value: [ymd(patient.birth_date)] }, '00100040': { vr: 'CS', Value: [patient.sex || ''] },
    '00080020': { vr: 'DA', Value: [w.slice(0, 10).replace(/-/g, '')] }, '00080030': { vr: 'TM', Value: [w.slice(11, 19).replace(/:/g, '')] },
    '00080061': { vr: 'CS', Value: [mod] }, '00081030': { vr: 'LO', Value: [it.name] }, '00201206': { vr: 'IS', Value: [series] }, '00201208': { vr: 'IS', Value: [series * (mod === 'DX' ? 1 : rnd(40, 180))] },
    '00080054': { vr: 'AE', Value: [station] } }) };
}
/* Pilih generator sesuai domain & protokol koneksi */
export function simulate(conn, ctx) {
  const o = { station: conn.station_id || conn.asset_code || 'SIM', ...ctx };
  if (conn.domain === 'VITAL') return conn.protocol === 'FHIR' ? simVitalFHIR(o) : simVitalHL7(o);
  if (conn.domain === 'LAB') return conn.protocol === 'HL7V2' ? simLabHL7(o) : simLabASTM(o);
  if (conn.domain === 'EKG') return simEkgHL7(o);
  if (conn.domain === 'RAD') return simStudyDICOM(o);
  throw new Error('Domain alat tidak dikenal.');
}
export const simProtocol = conn => (conn.domain === 'VITAL' ? (conn.protocol === 'FHIR' ? 'FHIR' : 'HL7V2') : conn.domain === 'LAB' ? (conn.protocol === 'HL7V2' ? 'HL7V2' : 'ASTM') : conn.domain === 'EKG' ? 'HL7V2' : 'DICOM');
