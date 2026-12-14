import { open, json, err } from '@/lib/http';
import * as D from '@/lib/mdc';

/* DICOM Modality Worklist (format DICOM JSON PS3.18) untuk gateway/PACS modalitas radiologi.
   Autentikasi token alat yang sama dengan /api/mdc/ingest. Berisi data pasien — hanya untuk jaringan internal RS via HTTPS. */
const tokenOf = req => (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '') || req.headers.get('x-mdc-token') || '';
export const GET = open(async req => {
  const conn = await D.connectionByToken(tokenOf(req));
  if (!conn) return err('Token alat tidak valid atau sudah dicabut.', 401, { code: 'MDC-401' });
  try { await D.heartbeat(conn, { agent: 'mwl-query' }); return json(await D.modalityWorklist(conn)); }
  catch (e) { if (e instanceof D.WlError) return err(e.message, e.status); throw e; }
});
