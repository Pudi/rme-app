/* REST client RME NOTOPURO.
   - './rme'       : client API aplikasi ini (/api/...), aman dipakai di browser maupun Node.
   - './satusehat' : client SATUSEHAT (OAuth2, FHIR, KFA, Master Data) — HANYA server (memakai Client Secret).
   Di komponen 'use client', impor langsung '@/lib/api/rme' agar kode SATUSEHAT tidak ikut ke bundel browser. */
export { RmeClient, RmeApiError } from './rme';
export { SatusehatClient, SatusehatError, satusehat, satusehatEnvConfig, outcomeReason, normalizeEnv, SATUSEHAT_BASE } from './satusehat';
