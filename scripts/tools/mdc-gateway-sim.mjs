#!/usr/bin/env node
/* Simulator GATEWAY alat medis (v0.90.0) — meniru middleware RS yang meneruskan pesan alat ke RME.
   Menguji jalur nyata end-to-end: token alat → /api/mdc/ingest → parse → cocokkan pasien → simpan.
   Tidak butuh dependensi tambahan (Node ≥ 20, fetch bawaan).

   Contoh:
     node scripts/tools/mdc-gateway-sim.mjs --url http://localhost:3111 --token mdc_xxx --kind vital
     node scripts/tools/mdc-gateway-sim.mjs --url https://rme.rs --token mdc_xxx --kind vital --every 60 --count 10 --mrn 00123456
     node scripts/tools/mdc-gateway-sim.mjs --url … --token … --kind lab --order LAB-261214-00001 --mrn 00123456
     node scripts/tools/mdc-gateway-sim.mjs --url … --token … --kind rad --order RAD-261214-00002 --mrn 00123456
     node scripts/tools/mdc-gateway-sim.mjs --url … --token … --heartbeat-only --every 30
     node scripts/tools/mdc-gateway-sim.mjs --url … --token … --file contoh.hl7     (kirim pesan mentah dari berkas)

   Pasien untuk TTV ditentukan oleh alat yang DIPILIH di EHR (sesi). MRN opsional; bila diisi dan berbeda dengan pasien terpilih,
   RME menahan data (pengaman salah pasien). Lab/EKG/Radiologi dicocokkan lewat --order (nomor order RME = accession/sampel). */
import { readFileSync } from 'node:fs';
import { simVitalHL7, simVitalFHIR, simLabASTM, simEkgHL7, simStudyDICOM } from '../../lib/mdc-sim.js';

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const url = String(arg('url', process.env.RME_URL || 'http://localhost:3111')).replace(/\/$/, '');
const token = arg('token', process.env.MDC_TOKEN);
if (!token || token === true) { console.error('Wajib: --token mdc_… (buat di Master › Alat Kesehatan › Konektivitas Alat › Gateway & token)'); process.exit(1); }
const kind = String(arg('kind', 'vital')).toLowerCase();
const every = Number(arg('every', 0)); const count = Number(arg('count', every ? 1e9 : 1));
const patient = { mrn: arg('mrn', '') || '', name: arg('name', '') || '', birth_date: arg('dob', '') || '', sex: arg('sex', '') || '' };
const order = { number: arg('order', '') || '', items: [] };
const labItems = [
  { service_code: 'PK-HB', name: 'Hemoglobin', unit: 'g/dL', ref_low: 12, ref_high: 18, result_type: 'numeric' }, { service_code: 'PK-WBC', name: 'Leukosit', unit: '10^3/uL', ref_low: 4, ref_high: 11, result_type: 'numeric' },
  { service_code: 'PK-PLT', name: 'Trombosit', unit: '10^3/uL', ref_low: 150, ref_high: 450, result_type: 'numeric' }, { service_code: 'PK-HCT', name: 'Hematokrit', unit: '%', ref_low: 37, ref_high: 52, result_type: 'numeric' },
  { service_code: 'PK-GDS', name: 'Glukosa Darah Sewaktu', unit: 'mg/dL', ref_low: 70, ref_high: 200, result_type: 'numeric' }, { service_code: 'PK-CREA', name: 'Kreatinin', unit: 'mg/dL', ref_low: 0.6, ref_high: 1.3, result_type: 'numeric' },
];

async function post(body) {
  const r = await fetch(`${url}/api/mdc/ingest`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { http: r.status, ...j };
}
function build() {
  const abnormal = arg('abnormal') === true;
  if (arg('file')) { const raw = readFileSync(String(arg('file')), 'utf8'); return { protocol: arg('protocol') || undefined, payload: raw.replace(/\r?\n/g, '\r') }; }
  if (kind === 'vital') return { protocol: arg('fhir') ? 'FHIR' : 'HL7V2', payload: (arg('fhir') ? simVitalFHIR : simVitalHL7)({ patient, abnormal }).raw };
  if (kind === 'lab') return { protocol: 'ASTM', payload: simLabASTM({ patient, order: { ...order, items: labItems }, abnormal }).raw };
  if (kind === 'ekg') return { protocol: 'HL7V2', payload: simEkgHL7({ patient, order }).raw };
  if (kind === 'rad') return { protocol: 'DICOM', payload: simStudyDICOM({ patient, order: { ...order, items: [{ name: String(arg('study', 'Foto Thorax PA')) }] } }).raw };
  throw new Error('--kind harus vital | lab | ekg | rad');
}
const hb = () => post({ type: 'heartbeat', info: { agent: 'mdc-gateway-sim', version: '0.90.0', host: 'simulator' } });

let n = 0;
async function tick() {
  const h = await hb();
  if (h.http !== 200) { console.error(`Detak ditolak (${h.http}): ${h.error || ''}`); process.exit(2); }
  if (arg('heartbeat-only')) { console.log(new Date().toISOString(), 'detak terkirim → Terhubung'); return; }
  const r = await post(build());
  console.log(new Date().toISOString(), `#${++n}`, `HTTP ${r.http}`, r.status || r.error, r.note ? `— ${r.note}` : '', r.target ? JSON.stringify(r.target) : '');
  if (r.ack) console.log('  ACK:', r.ack.replace(/\r/g, ' | '));
}
await tick();
if (every > 0) { const t = setInterval(async () => { if (n >= count) { clearInterval(t); return; } await tick().catch(e => console.error(e.message)); }, every * 1000); }
