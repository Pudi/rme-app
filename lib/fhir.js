import 'server-only';
import { NextResponse } from 'next/server';
import { currentUser } from './auth';
import { can, getAccess, reqCtx } from './access';
import { q, one } from './db';

/* Utilitas endpoint FHIR internal (R4) untuk CTS. Ini endpoint internal RS, BUKAN endpoint SATUSEHAT;
   dipakai modul RME/adapter integrasi untuk lookup, ekspansi ValueSet, dan translasi ConceptMap. */
export const fhir = (resource, status = 200) => NextResponse.json(resource, { status, headers: { 'Content-Type': 'application/fhir+json' } });
export const outcome = (status, code, text) => fhir({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code, diagnostics: text }] }, status);

export function fhirRoute(handler, menu = 'master.cts.search') {
  return async (req, ctx) => {
    try {
      const user = await currentUser({ touch: false });
      if (!user) return outcome(401, 'login', 'Autentikasi diperlukan.');
      const access = await getAccess(user, reqCtx(req));
      if (!can(access, menu, 'read')) return outcome(403, 'forbidden', 'Tidak memiliki hak akses.');
      return await handler(req, { user, params: ctx?.params ? await ctx.params : {} });
    } catch (e) { console.error(e); return outcome(500, 'exception', 'Kesalahan server.'); }
  };
}

// Cari sistem berdasarkan URI kanonis (atau kode internal)
export const systemByUri = uri => one('SELECT * FROM cts_systems WHERE canonical_uri = $1 OR code = upper($1)', [String(uri || '')]);
export const systemUris = async () => Object.fromEntries((await q('SELECT code, canonical_uri FROM cts_systems')).map(s => [s.code, s.canonical_uri]));
