/* Medical Device Connectivity (MDC, v0.90.0) — parser & pemetaan MURNI (tanpa DB), dipakai server, uji, dan simulator gateway.
   Format yang dipahami (lazim di RS Indonesia):
   - HL7 v2.x ORU^R01 (monitor pasien IHE PCD-01, analyzer lab, EKG)  → OBX menjadi observasi
   - ASTM E1394 / LIS2-A2 (analyzer hematologi/kimia: record H-P-O-R-L)  → R menjadi observasi
   - FHIR R4 Observation / Bundle (alat & gateway modern, selaras SATUSEHAT)
   - DICOM JSON (PS3.18 F.2) dari PACS/gateway saat studi selesai (Radiologi)
   - JSON sederhana {mrn, accession, observations:[{code,value,unit}]} untuk middleware buatan sendiri
   Transport (serial RS-232, TCP/MLLP, DICOM C-STORE) ditangani gateway lokal di RS; gateway mengirim pesan mentah ke
   /api/mdc/ingest lewat HTTPS dengan token per alat. Aplikasi web tidak membuka port serial/MLLP sendiri. */

export const DOMAINS = {
  VITAL: { label: 'TTV / Monitor pasien', hint: 'Patient monitor, tensimeter digital, oksimeter, termometer, timbangan, glukometer, CTG', target: 'TTV & EWS' },
  LAB: { label: 'Laboratorium & POCT', hint: 'Analyzer hematologi, kimia klinik, elektrolit, imunologi, analisa gas darah', target: 'Hasil order Laboratorium' },
  RAD: { label: 'Radiologi (DICOM)', hint: 'X-ray/CR/DR, CT scan, MRI, USG, mammografi lewat PACS', target: 'Studi citra pada order Radiologi' },
  EKG: { label: 'Kardiologi (EKG)', hint: 'Elektrokardiograf 12 lead dengan interpretasi otomatis', target: 'Hasil order EKG' },
};
export const PROTOCOLS = {
  HL7V2: 'HL7 v2.x (ORU^R01)', ASTM: 'ASTM E1394 / LIS2-A2', FHIR: 'FHIR R4 Observation', DICOM: 'DICOM (MWL + studi via PACS)', JSON: 'JSON sederhana (middleware RS)',
};
export const TRANSPORTS = {
  GATEWAY: 'Gateway/middleware RS → HTTPS', MLLP: 'TCP/MLLP (via gateway)', SERIAL: 'Serial RS-232 (via gateway)', TCP: 'TCP/IP ASTM (via gateway)',
  DICOM: 'DICOM C-FIND/C-STORE (via PACS)', HTTP: 'HTTP langsung dari alat',
};
/* Protokol yang masuk akal per domain (urutan = saran) */
export const DOMAIN_PROTOCOLS = { VITAL: ['HL7V2', 'FHIR', 'JSON'], LAB: ['ASTM', 'HL7V2', 'FHIR', 'JSON'], RAD: ['DICOM'], EKG: ['HL7V2', 'FHIR', 'JSON'] };

/* Target TTV yang dapat diisi alat: kolom cws.vital_sign atau parameter tambahan (obs:<kode>) master EWS */
export const VITAL_TARGETS = {
  sbp: 'TD sistolik (mmHg)', dbp: 'TD diastolik (mmHg)', hr: 'Nadi (x/mnt)', rr: 'Laju napas (x/mnt)', temp: 'Suhu (°C)', spo2: 'SpO₂ (%)',
  weight: 'Berat badan (kg)', height: 'Tinggi badan (cm)', pain: 'Skala nyeri (0–10)',
  'obs:bg': 'Gula darah (mg/dL)', 'obs:fhr': 'Denyut jantung janin (x/mnt)', 'obs:o2_flow': 'Aliran oksigen (L/mnt)', 'obs:uo': 'Produksi urin (mL/jam)',
};
/* Pemetaan bawaan. LOINC (FHIR/SATUSEHAT) + IEEE 11073-10101 MDC (monitor IHE PCD-01) + nama singkat gateway.
   WAJIB dicocokkan dengan dokumen integrasi (conformance statement) vendor alat sebelum dipakai di produksi. */
export const PRESET_MAPPING = {
  VITAL: [
    ['8480-6', 'sbp'], ['8462-4', 'dbp'], ['8867-4', 'hr'], ['9279-1', 'rr'], ['8310-5', 'temp'], ['8331-1', 'temp'], ['59408-5', 'spo2'], ['2708-6', 'spo2'],
    ['29463-7', 'weight'], ['3141-9', 'weight'], ['8302-2', 'height'], ['2339-0', 'obs:bg'], ['41653-7', 'obs:bg'], ['55283-6', 'obs:fhr'], ['72514-3', 'pain'],
    ['150021', 'sbp'], ['150022', 'dbp'], ['147842', 'hr'], ['149530', 'hr'], ['151562', 'rr'], ['150456', 'spo2'], ['150364', 'temp'], ['150344', 'temp'],
    ['188736', 'weight'], ['188740', 'height'], ['160368', 'obs:bg'],
    ['MDC_PRESS_BLD_NONINV_SYS', 'sbp'], ['MDC_PRESS_BLD_NONINV_DIA', 'dbp'], ['MDC_ECG_HEART_RATE', 'hr'], ['MDC_PULS_OXIM_PULS_RATE', 'hr'], ['MDC_RESP_RATE', 'rr'],
    ['MDC_PULS_OXIM_SAT_O2', 'spo2'], ['MDC_TEMP_BODY', 'temp'], ['MDC_TEMP', 'temp'],
    ['SYS', 'sbp'], ['DIA', 'dbp'], ['HR', 'hr'], ['PR', 'hr'], ['RR', 'rr'], ['TEMP', 'temp'], ['SPO2', 'spo2'], ['WT', 'weight'], ['HT', 'height'], ['GLU', 'obs:bg'], ['FHR', 'obs:fhr'],
  ],
  LAB: [
    ['HGB', 'svc:PK-HB'], ['HB', 'svc:PK-HB'], ['HCT', 'svc:PK-HCT'], ['WBC', 'svc:PK-WBC'], ['PLT', 'svc:PK-PLT'], ['RBC', 'svc:PK-RBC'], ['ESR', 'svc:PK-LED'],
    ['GLU', 'svc:PK-GDS'], ['UREA', 'svc:PK-UREUM'], ['CREA', 'svc:PK-CREA'], ['AST', 'svc:PK-SGOT'], ['GOT', 'svc:PK-SGOT'], ['ALT', 'svc:PK-SGPT'], ['GPT', 'svc:PK-SGPT'],
    ['ALB', 'svc:PK-ALB'], ['UA', 'svc:PK-UA'], ['CHOL', 'svc:PK-CHOL'], ['TG', 'svc:PK-TG'], ['NA', 'svc:PK-NA'], ['K', 'svc:PK-K'], ['CL', 'svc:PK-CL'], ['CRP', 'svc:PK-CRP'],
  ],
  EKG: [
    ['8867-4', 'ekg:Laju jantung|x/mnt'], ['8625-6', 'ekg:Interval PR|ms'], ['8633-0', 'ekg:Durasi QRS|ms'], ['8634-8', 'ekg:Interval QT|ms'], ['8636-3', 'ekg:QTc|ms'],
    ['8626-4', 'ekg:Aksis P|°'], ['8632-2', 'ekg:Aksis QRS|°'], ['8638-9', 'ekg:Aksis T|°'], ['18844-1', 'ekg:Interpretasi'],
  ],
  RAD: [],
};
export const presetMapping = domain => (PRESET_MAPPING[domain] || []).map(([code, target]) => ({ code, target }));

/* ---------- util ---------- */
const s = v => (v == null ? '' : String(v)).trim();
const toNum = v => { const t = s(v).replace(',', '.'); if (!/^[<>]?=?\s*-?\d+(\.\d+)?$/.test(t)) return null; const n = Number(t.replace(/^[<>]=?\s*/, '')); return Number.isFinite(n) ? n : null; };
/* Waktu HL7/ASTM/DICOM: YYYYMMDD[HHMM[SS[.s]]][+ZZZZ]; tanpa zona = WIB (+07:00) */
export function parseTs(v) {
  const m = s(v).match(/^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(?:(\d{2})(?:\.\d+)?)?)?([+-]\d{4})?$/);
  if (!m) { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null; }
  const [, y, mo, d, h = '00', mi = '00', se = '00', z] = m;
  const tz = z ? `${z.slice(0, 3)}:${z.slice(3)}` : '+07:00';
  const t = new Date(`${y}-${mo}-${d}T${h}:${mi}:${se}${tz}`);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}
export function hl7Ts(date = new Date()) {
  const w = new Date(date.getTime() + 7 * 3600000); // WIB
  return w.toISOString().replace(/[-:T]/g, '').slice(0, 14) + '+0700';
}

/* ---------- Deteksi format ---------- */
export function detect(payload) {
  if (payload && typeof payload === 'object') {
    if (payload.resourceType) return 'FHIR';
    const o = Array.isArray(payload) ? payload[0] : payload;
    if (o && (o['0020000D'] || o['00080050'])) return 'DICOM';
    return 'JSON';
  }
  const t = s(payload).replace(/^[\x02\x0b]+\d?/, '');
  if (/^MSH./.test(t)) return 'HL7V2';
  if (/^H\|/.test(t)) return 'ASTM';
  if (/^[{[]/.test(t)) { try { return detect(JSON.parse(t)); } catch { return null; } }
  return null;
}

/* ---------- HL7 v2 ---------- */
export function parseHL7(raw) {
  const text = s(raw).replace(/^\x0b/, '').replace(/\x1c\r?$/, '');
  const segs = text.split(/\r\n|\r|\n/).filter(Boolean);
  if (!segs.length || !segs[0].startsWith('MSH')) throw new Error('Pesan HL7 harus diawali segmen MSH.');
  const fs = segs[0][3], enc = segs[0].slice(4, 8);
  const cs = enc[0] || '^', rs = enc[1] || '~';
  const out = { protocol: 'HL7V2', kind: 'RESULT', patient: { ids: [] }, items: [] };
  let obr = null;
  for (const seg of segs) {
    const f = seg.split(fs); const t = f[0];
    const F = n => (t === 'MSH' ? f[n - 1] : f[n]) || ''; // MSH-1 = pemisah field
    const C = (n, k = 1) => F(n).split(rs)[0].split(cs)[k - 1] || '';
    if (t === 'MSH') {
      out.station = C(3); out.facility = C(4); out.sent_at = parseTs(C(7)); out.message_type = `${C(9, 1)}^${C(9, 2)}`; out.control_id = F(10) || null; out.version = C(12);
    } else if (t === 'PID') {
      out.patient.ids = F(3).split(rs).map(r => r.split(cs)[0]).filter(Boolean);
      const nm = F(5).split(cs); out.patient.name = [nm[1], nm[2], nm[0]].filter(Boolean).join(' ').trim();
      out.patient.birth_date = parseTs(C(7))?.slice(0, 10) || null; out.patient.sex = C(8) || null;
    } else if (t === 'PV1') {
      out.visit = C(19) || null;
    } else if (t === 'OBR') {
      obr = { placer: C(2), filler: C(3), code: C(4, 1), text: C(4, 2), at: parseTs(C(7)) };
      out.accession = out.accession || obr.filler || obr.placer || null; out.observed_at = out.observed_at || obr.at;
    } else if (t === 'OBX') {
      const vt = F(2); const rawVal = F(5);
      const val = vt === 'CE' || vt === 'CWE' ? (rawVal.split(cs)[1] || rawVal.split(cs)[0]) : vt === 'NM' || vt === 'SN' ? rawVal.split(cs).join('').trim() : rawVal.split(rs).join('\n');
      const codes = [C(3, 1), C(3, 4)].filter(Boolean);
      out.items.push({ code: C(3, 1), alt: codes.slice(1), text: C(3, 2) || C(3, 5), system: C(3, 3), type: vt, value: val.replace(/\\\.br\\/g, '\n'),
        num: vt === 'NM' || vt === 'SN' ? toNum(val) : null, unit: C(6, 1) || C(6, 2), ref: F(7), flag: F(8).split(rs)[0] || null, status: F(11) || null,
        at: parseTs(C(14)) || obr?.at || null, equipment: C(18) || null, sub: F(4) || null });
    }
  }
  if (!out.items.length && !/^ORM|^OML|^ADT/.test(out.message_type || '')) throw new Error('Pesan HL7 tidak berisi OBX (hasil).');
  return out;
}
/* ACK HL7 (MSA AA/AE/AR) untuk diteruskan gateway ke alat lewat MLLP */
export function hl7Ack(parsed, code = 'AA', text = '') {
  const ctl = parsed?.control_id || '';
  return [`MSH|^~\\&|RME|RSUD-RTN|${parsed?.station || ''}|${parsed?.facility || ''}|${hl7Ts()}||ACK^R01^ACK|ACK${Date.now()}|P|2.5.1`,
    `MSA|${code}|${ctl}${text ? `|${text.replace(/[|^~\\&\r\n]/g, ' ').slice(0, 80)}` : ''}`].join('\r');
}

/* ---------- ASTM E1394 / LIS2-A2 ---------- */
export function parseASTM(raw) {
  // buang framing (STX nomor-frame … ETX/ETB checksum CR LF) bila gateway meneruskan apa adanya
  const text = s(raw).replace(/\x02\d?/g, '').replace(/[\x03\x17][0-9A-F]{2}\r?\n?/g, '\r').replace(/\x04|\x05/g, '');
  const recs = text.split(/\r\n|\r|\n/).map(r => r.trim()).filter(Boolean);
  if (!recs.length || !recs[0].startsWith('H')) throw new Error('Pesan ASTM harus diawali record H (header).');
  const fs = recs[0][1] || '|', rs = recs[0][2] || '\\', cs = recs[0][3] || '^';
  const out = { protocol: 'ASTM', kind: 'RESULT', patient: { ids: [] }, items: [] };
  let order = null;
  for (const r of recs) {
    const f = r.split(fs); const t = f[0].replace(/^\d/, '');
    const F = n => f[n - 1] || ''; // ASTM: field 1 = tipe record
    const C = (n, k = 1) => F(n).split(rs)[0].split(cs)[k - 1] || '';
    if (t === 'H') { out.station = C(5, 1); out.sent_at = parseTs(F(14)); out.control_id = F(3) || null; }
    else if (t === 'P') {
      out.patient.ids = [C(3), C(4), C(5)].filter(Boolean);
      const nm = F(6).split(cs); out.patient.name = [nm[1], nm[0]].filter(Boolean).join(' ').trim();
      out.patient.birth_date = parseTs(F(8))?.slice(0, 10) || null; out.patient.sex = F(9) || null;
    } else if (t === 'O') {
      order = { specimen: C(3, 1), instrument_specimen: C(4, 1), at: parseTs(F(8)) };
      out.accession = out.accession || order.specimen || order.instrument_specimen || null; out.observed_at = out.observed_at || order.at;
    } else if (t === 'R') {
      const parts = F(3).split(cs); const code = parts[3] || parts.find(Boolean) || '';
      const val = F(4).split(cs)[0];
      out.items.push({ code, alt: [], text: parts[4] || '', system: 'ASTM', type: toNum(val) != null ? 'NM' : 'ST', value: val, num: toNum(val), unit: F(5),
        ref: F(6), flag: F(7) || null, status: F(9) || null, at: parseTs(F(13)) || order?.at || null, equipment: F(14) || null });
    }
  }
  if (!out.control_id && out.accession) out.control_id = null; // tanpa id kontrol: deduplikasi lewat sidik isi (lihat fingerprint)
  if (!out.items.length) throw new Error('Pesan ASTM tidak berisi record R (hasil).');
  return out;
}

/* ---------- FHIR R4 ---------- */
const FHIR_STATUS = { 'entered-in-error': 'W', cancelled: 'X', registered: 'I', preliminary: 'P', amended: 'C', corrected: 'C' };
export function parseFHIR(input) {
  const j = typeof input === 'string' ? JSON.parse(input) : input;
  const obs = j.resourceType === 'Bundle' ? (j.entry || []).map(e => e.resource).filter(r => r?.resourceType === 'Observation') : j.resourceType === 'Observation' ? [j] : [];
  if (!obs.length) throw new Error('Resource FHIR harus Observation atau Bundle berisi Observation.');
  const out = { protocol: 'FHIR', kind: 'RESULT', patient: { ids: [] }, items: [], control_id: j.id || j.identifier?.value || null };
  const ids = new Set();
  const push = (code, vq, vs, at, cc, st) => {
    const c = code?.coding || [];
    out.items.push({ code: c[0]?.code || code?.text || '', alt: c.slice(1).map(x => x.code).filter(Boolean), text: c[0]?.display || code?.text || '', system: c[0]?.system || '',
      type: vq ? 'NM' : 'ST', value: vq ? String(vq.value) : (vs ?? cc ?? ''), num: vq ? toNum(vq.value) : null, unit: vq?.code || vq?.unit || '', ref: '', flag: null, status: st || 'F', at });
  };
  for (const o of obs) {
    const st = FHIR_STATUS[o.status] || 'F';
    const sid = o.subject?.identifier?.value || (o.subject?.reference || '').split('/').pop(); if (sid) ids.add(sid);
    const at = parseTs(o.effectiveDateTime || o.issued) || null; out.observed_at = out.observed_at || at;
    if (!out.accession) out.accession = (o.basedOn || []).map(b => b.identifier?.value).find(Boolean) || null;
    if (o.valueQuantity || o.valueString || o.valueCodeableConcept) push(o.code, o.valueQuantity, o.valueString, at, o.valueCodeableConcept?.text || o.valueCodeableConcept?.coding?.[0]?.display, st);
    for (const c of o.component || []) push(c.code, c.valueQuantity, c.valueString, at, c.valueCodeableConcept?.text, st);
    if (o.device?.identifier?.value) out.station = out.station || o.device.identifier.value;
  }
  out.patient.ids = [...ids];
  return out;
}

/* ---------- DICOM JSON (studi selesai dari PACS) ---------- */
const dv = (o, tag) => { const x = o?.[tag]?.Value?.[0]; return x && typeof x === 'object' ? (x.Alphabetic || '') : x ?? ''; };
export function parseDICOM(input) {
  const j = typeof input === 'string' ? JSON.parse(input) : input;
  const o = Array.isArray(j) ? j[0] : j;
  const uid = s(dv(o, '0020000D'));
  if (!/^[0-9.]{3,64}$/.test(uid)) throw new Error('StudyInstanceUID (0020,000D) wajib dan harus UID DICOM yang valid.');
  const mods = o?.['00080061']?.Value || (dv(o, '00080060') ? [dv(o, '00080060')] : []);
  const nm = s(dv(o, '00100010')).split('^');
  return { protocol: 'DICOM', kind: 'IMAGING', control_id: uid, station: s(dv(o, '00080054')) || s(dv(o, '00400241')) || null,
    accession: s(dv(o, '00080050')) || null, patient: { ids: [s(dv(o, '00100020'))].filter(Boolean), name: [nm[1], nm[0]].filter(Boolean).join(' ').trim(), birth_date: parseTs(dv(o, '00100030'))?.slice(0, 10) || null, sex: s(dv(o, '00100040')) || null },
    observed_at: s(dv(o, '00080020')) ? parseTs(`${s(dv(o, '00080020'))}${s(dv(o, '00080030')).replace(/\..*$/, '').padEnd(6, '0')}`) : null,
    study: { uid, modality: mods.join('/'), description: s(dv(o, '00081030')), series: Number(dv(o, '00201206')) || null, instances: Number(dv(o, '00201208')) || null, retrieve_url: s(dv(o, '00081190')) || null },
    items: [] };
}

/* ---------- JSON sederhana ---------- */
export function parseSimple(input) {
  const j = typeof input === 'string' ? JSON.parse(input) : input;
  const list = Array.isArray(j.observations) ? j.observations : [];
  if (!list.length) throw new Error('JSON harus berisi "observations": [{code, value, unit}].');
  return { protocol: 'JSON', kind: 'RESULT', control_id: s(j.message_id || j.id) || null, station: s(j.station) || null, accession: s(j.accession) || null,
    patient: { ids: [s(j.mrn || j.patient_id)].filter(Boolean) }, observed_at: parseTs(j.measured_at || j.at) || null,
    items: list.map(o => ({ code: s(o.code), alt: [], text: s(o.name || o.label), system: s(o.system), type: toNum(o.value) != null ? 'NM' : 'ST', value: s(o.value), num: toNum(o.value), unit: s(o.unit), ref: s(o.ref), flag: s(o.flag) || null, status: 'F', at: parseTs(o.at) || null })) };
}

export function parse(protocol, payload) {
  const p = protocol || detect(payload);
  if (p === 'HL7V2') return parseHL7(payload);
  if (p === 'ASTM') return parseASTM(payload);
  if (p === 'FHIR') return parseFHIR(payload);
  if (p === 'DICOM') return parseDICOM(payload);
  if (p === 'JSON') return parseSimple(payload);
  throw new Error('Format pesan tidak dikenali. Gunakan HL7 v2, ASTM, FHIR Observation, DICOM JSON, atau JSON sederhana.');
}
/* Sidik isi untuk deduplikasi kiriman ulang tanpa id kontrol */
export function fingerprint(p) {
  const base = JSON.stringify([p.accession, p.patient?.ids, p.observed_at, p.study?.uid, p.items.map(i => [i.code, i.value, i.at])]);
  let h = 0x811c9dc5; for (let i = 0; i < base.length; i++) { h ^= base.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `fp-${h.toString(16)}`;
}

/* ---------- Pemetaan ---------- */
const keyOf = c => s(c).toUpperCase();
export function mappingIndex(mapping = [], domain) {
  const idx = new Map();
  for (const m of [...(Array.isArray(mapping) ? mapping : []), ...presetMapping(domain)]) if (m?.code && m?.target && !idx.has(keyOf(m.code))) idx.set(keyOf(m.code), m);
  return idx;
}
export const findMap = (idx, it) => [it.code, ...(it.alt || [])].map(c => idx.get(keyOf(c))).find(Boolean) || null;

/* Konversi satuan ke satuan baku RME per target TTV */
export function normalizeVital(target, value, unit) {
  const u = s(unit).toLowerCase().replace(/[[\]{}]/g, '');
  let v = value;
  if (target === 'temp' && /degf|°f|^f$/.test(u)) v = (value - 32) * 5 / 9;
  if (target === 'weight' && /^(lb|lbs|\[lb_av\])$/.test(u)) v = value * 0.45359237;
  if (target === 'weight' && /^g$/.test(u)) v = value / 1000;
  if (target === 'height' && /^m$/.test(u)) v = value * 100;
  if (target === 'height' && /^(in|\[in_i\])$/.test(u)) v = value * 2.54;
  if ((target === 'sbp' || target === 'dbp') && /kpa/.test(u)) v = value * 7.50062;
  if (target === 'obs:bg' && /mmol/.test(u)) v = value * 18.016;
  if (target === 'spo2' && value > 0 && value <= 1 && /^(1|ratio)?$/.test(u)) v = value * 100;
  const dec = target === 'temp' || target === 'weight' || target === 'height' || target === 'obs:o2_flow' ? 1 : 0;
  return Math.round(v * 10 ** dec) / 10 ** dec;
}
/* Observasi alat → body addVital ({sbp, hr, …, obs:{bg}}). HR dari EKG diutamakan di atas nadi oksimeter. */
/* Observasi yang dihapus/ditarik/tidak dapat diperiksa tidak boleh menjadi data klinis:
   HL7 OBX-11 D (hapus), W (salah, ditarik), X (tidak dapat diperoleh); ASTM X; FHIR entered-in-error/cancelled */
export const isRetracted = (o) => /^[DWX]$/i.test(String(o?.status || '').trim());
export function toVitalBody(parsed, mapping) {
  const idx = mappingIndex(mapping, 'VITAL');
  const body = { obs: {} }; const used = []; const skipped = [];
  for (const it of parsed.items) {
    if (isRetracted(it)) { skipped.push(`${it.text || it.code} (ditarik)`); continue; }
    const m = findMap(idx, it);
    if (!m || !VITAL_TARGETS[m.target] || it.num == null) { skipped.push(it.text || it.code); continue; }
    const val = normalizeVital(m.target, it.num * (Number(m.factor) || 1), it.unit);
    if (m.target.startsWith('obs:')) { const k = m.target.slice(4); if (body.obs[k] == null) body.obs[k] = val; }
    else if (body[m.target] == null || (m.target === 'hr' && /147842|ECG_HEART/.test(`${it.code} ${(it.alt || []).join(' ')}`))) body[m.target] = val;
    used.push({ code: it.code, target: m.target, value: val });
  }
  const times = parsed.items.map(i => i.at).filter(Boolean).sort();
  body.measured_at = times[times.length - 1] || parsed.observed_at || null;
  return { body, used, skipped };
}
/* Observasi analyzer → hasil per item order (svc:KODE, LOINC cws.service, atau kode layanan sama persis) */
export function toResults(parsed, mapping, orderItems, domain = 'LAB') {
  const idx = mappingIndex(mapping, domain);
  const results = []; const unmatched = [];
  if (domain === 'EKG') {
    const it = orderItems.find(i => i.category === 'EKG' || /^EKG/.test(i.service_code)) || orderItems[0];
    const lines = [];
    for (const o of parsed.items) {
      if (isRetracted(o)) continue;
      const m = findMap(idx, o); const [label, unit] = (m?.target?.startsWith('ekg:') ? m.target.slice(4) : (o.text || o.code)).split('|');
      lines.push(`${label}: ${o.value}${o.num != null && (unit || o.unit) ? ` ${unit || o.unit}` : ''}`);
    }
    if (it && lines.length) results.push({ item_id: it.id, value: '', report_text: `Hasil EKG dari alat (otomatis):\n${lines.join('\n')}` });
    return { results, unmatched };
  }
  for (const o of parsed.items) {
    if (isRetracted(o)) continue;
    const m = findMap(idx, o);
    const code = m?.target?.startsWith('svc:') ? m.target.slice(4) : null;
    const it = orderItems.find(i => (code && i.service_code === code) || keyOf(i.service_code) === keyOf(o.code) || (i.loinc && [o.code, ...(o.alt || [])].includes(i.loinc)));
    if (!it) { unmatched.push(o.text || o.code); continue; }
    if (results.some(r => r.item_id === it.id)) continue;
    const factor = Number(m?.factor) || 1;
    const value = o.num != null ? String(Math.round(o.num * factor * 1000) / 1000) : o.value;
    results.push({ item_id: it.id, value: it.result_type === 'report' ? '' : value, report_text: it.result_type === 'report' ? o.value : undefined, abnormal: !!o.flag && !/^N?$/.test(o.flag) });
  }
  return { results, unmatched };
}
/* Status koneksi dari detak (heartbeat) gateway */
export function linkStatus(c, now = Date.now()) {
  if (!c) return 'none';
  if (!c.enabled) return 'disabled';
  if (c.simulator) return 'simulator';
  if (!c.last_seen_at) return 'never';
  const age = now - new Date(c.last_seen_at).getTime();
  return age <= 2 * 60000 ? 'online' : age <= 30 * 60000 ? 'idle' : 'offline';
}
export const LINK = {
  online: ['Terhubung', 'ok'], idle: ['Tidak aktif sesaat', 'warn'], offline: ['Terputus', 'bad'], never: ['Belum pernah terhubung', 'muted'],
  simulator: ['Mode simulator', 'sim'], disabled: ['Dinonaktifkan', 'muted'], none: ['Belum dikonfigurasi', 'muted'],
};
