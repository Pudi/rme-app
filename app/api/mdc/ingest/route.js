import { open, json, err } from '@/lib/http';
import * as D from '@/lib/mdc';

/* Pintu masuk data alat medis dari gateway/middleware RS (bukan dari browser).
   Autentikasi: Authorization: Bearer mdc_… (token per alat, dibuat di Master Alat Kesehatan › Konektivitas Alat).
   Body JSON  : { "protocol": "HL7V2|ASTM|FHIR|DICOM|JSON", "payload": "<pesan mentah>" | {…} }
                { "type": "heartbeat", "info": { "agent": "…", "version": "…" } }  → status Terhubung
   Body teks  : pesan HL7/ASTM mentah (Content-Type text/plain atau application/hl7-v2) — format dideteksi otomatis.
   Respons    : { ok, status: applied|review|error, message_id, ack } — ack = HL7 ACK untuk diteruskan ke alat (MLLP). */
const tokenOf = req => (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '') || req.headers.get('x-mdc-token') || '';
export const POST = open(async req => {
  const conn = await D.connectionByToken(tokenOf(req));
  if (!conn) return err('Token alat tidak valid atau sudah dicabut.', 401, { code: 'MDC-401' });
  const len = Number(req.headers.get('content-length') || 0);
  if (len > 600 * 1024) return err('Pesan terlalu besar (maks. 512 KB).', 413, { code: 'MDC-413' });
  const ct = req.headers.get('content-type') || '';
  let b;
  if (/json/i.test(ct)) { try { b = await req.json(); } catch { return err('JSON tidak valid.', 400, { code: 'MDC-400' }); } }
  else b = { payload: await req.text() };
  try {
    if (b?.type === 'heartbeat') return json(await D.heartbeat(conn, b.info || {}));
    const r = await D.ingest(conn, { protocol: b.protocol, payload: b?.payload ?? (Array.isArray(b) || b?.resourceType || b?.['0020000D'] ? b : '') });
    return json(r, r.ok ? 200 : 422);
  } catch (e) {
    if (e instanceof D.WlError) return err(e.message, e.status, e.extra);
    throw e;
  }
});
