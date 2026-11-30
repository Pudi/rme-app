import 'server-only';
import { q, one } from './db';
import { can, getAccess, reqCtx } from './access';
import { err } from './http';
import { clinicalForCode, effectiveFlags } from './clinical';

/* ===== Clinical Terminology Service (CTS) — inti =====
   Mengacu "Kajian Awal CTS & Master Terminologi RME": sistem, rilis/versi, import job,
   konsep + sinonim + hierarki, mapping dengan review, ValueSet, audit. */

export const audit = (actorId, action, entity, entityId = '', detail = '') =>
  q('INSERT INTO cts_audit (actor_id, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5)',
    [actorId, action, entity, String(entityId), String(detail).slice(0, 1000)]);

export const getSystem = code => one('SELECT * FROM cts_systems WHERE code = $1', [String(code || '').toUpperCase()]);

// Periksa hak menu secara dinamis (mis. menu browse per sistem). Mengembalikan Response bila ditolak.
export async function denyUnless(req, user, menu, action = 'read') {
  const access = await getAccess(user, reqCtx(req));
  return can(access, menu, action) ? null : err('Tidak memiliki hak akses ke menu ini.', 403, { code: 'ACC-403', menu, action });
}
export async function canAny(req, user, menus, action = 'read') {
  const access = await getAccess(user, reqCtx(req));
  return menus.some(m => can(access, m, action));
}

/* ---- rilis & import job ---- */
export async function startRelease({ system, version, source, format, effectiveDate = null, userId }) {
  const r = await one(`INSERT INTO cts_releases (system_code, version, effective_date, source, status, imported_by)
    VALUES ($1,$2,$3,$4,'IMPORTING',$5) RETURNING *`, [system, version, effectiveDate, source, userId]);
  const j = await one(`INSERT INTO cts_import_jobs (release_id, system_code, source, format, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [r.id, system, source, format, userId]);
  await audit(userId, 'IMPORT_START', 'release', r.id, `${system} ${version} dari ${source}`);
  return { release: r, job: j };
}

/* Upsert konsep secara batch (unnest). rows: [{code, display, status, kind, parent_code, properties}] */
export async function upsertConcepts(system, releaseId, rows) {
  for (let i = 0; i < rows.length; i += 1000) {
    const b = rows.slice(i, i + 1000);
    await q(`INSERT INTO cts_concepts (system_code, code, display, status, kind, parent_code, properties, release_id, updated_at)
      SELECT $1, c, d, s, k, NULLIF(p, ''), pr::jsonb, $2, now()
      FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[]) AS t(c, d, s, k, p, pr)
      ON CONFLICT (system_code, code) DO UPDATE SET display = EXCLUDED.display, status = EXCLUDED.status, kind = EXCLUDED.kind,
        parent_code = COALESCE(EXCLUDED.parent_code, cts_concepts.parent_code),
        properties = cts_concepts.properties || EXCLUDED.properties, release_id = EXCLUDED.release_id, updated_at = now()`,
      [system, releaseId, b.map(r => String(r.code)), b.map(r => String(r.display || r.code).slice(0, 2000)),
        b.map(r => r.status || 'active'), b.map(r => r.kind || ''), b.map(r => r.parent_code || ''),
        b.map(r => JSON.stringify(r.properties || {}))]);
  }
}
// Sinonim/deskripsi tambahan. Sinonim lama untuk kode yang sama (dari import ulang) diganti.
export async function replaceDesignations(system, rows, { append = false } = {}) {
  if (!rows.length) return;
  const codes = [...new Set(rows.map(r => String(r.code)))];
  if (!append) await q(`DELETE FROM cts_designations WHERE system_code = $1 AND code = ANY($2::text[])`, [system, codes]);
  for (let i = 0; i < rows.length; i += 2000) {
    const b = rows.slice(i, i + 2000);
    await q(`INSERT INTO cts_designations (system_code, code, term, lang, use)
      SELECT $1, c, t, l, u FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) AS x(c, t, l, u)
      WHERE EXISTS (SELECT 1 FROM cts_concepts k WHERE k.system_code = $1 AND k.code = x.c)`,
      [system, b.map(r => String(r.code)), b.map(r => String(r.term).slice(0, 2000)), b.map(r => r.lang || 'en'), b.map(r => r.use || 'synonym')]);
  }
}
// Relasi induk (mis. SNOMED IS-A) untuk konsep yang sudah ada
export async function setParents(system, rows) {
  for (let i = 0; i < rows.length; i += 2000) {
    const b = rows.slice(i, i + 2000);
    await q(`UPDATE cts_concepts c SET parent_code = x.p,
        properties = c.properties || jsonb_build_object('parents', x.ps::jsonb)
      FROM unnest($2::text[], $3::text[], $4::text[]) AS x(c, p, ps) WHERE c.system_code = $1 AND c.code = x.c`,
      [system, b.map(r => String(r.code)), b.map(r => String(r.parents[0])), b.map(r => JSON.stringify(r.parents))]);
  }
}

export async function finishRelease(releaseId, jobId, { checksum = '', rows = 0, actorId }) {
  const r = await one('SELECT * FROM cts_releases WHERE id = $1', [releaseId]);
  const n = (await one('SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code = $1 AND release_id = $2', [r.system_code, releaseId])).n;
  await q(`UPDATE cts_releases SET status = 'INACTIVE' WHERE system_code = $1 AND status = 'ACTIVE' AND id <> $2`, [r.system_code, releaseId]);
  await q(`UPDATE cts_releases SET status = 'ACTIVE', checksum = COALESCE(NULLIF($2, ''), checksum), concept_count = $3, activated_at = now() WHERE id = $1`, [releaseId, checksum, n]);
  await q(`UPDATE cts_import_jobs SET status = 'DONE', rows_processed = GREATEST(rows_processed, $2), finished_at = now() WHERE id = $1`, [jobId, rows]);
  await audit(actorId, 'IMPORT_DONE', 'release', releaseId, `${r.system_code} ${r.version}: ${n} konsep${checksum ? `, sha256 ${checksum.slice(0, 16)}…` : ''}`);
  return n;
}
export async function failRelease(releaseId, jobId, message, actorId) {
  await q(`UPDATE cts_releases SET status = 'FAILED' WHERE id = $1`, [releaseId]);
  await q(`UPDATE cts_import_jobs SET status = 'FAILED', error_summary = $2, finished_at = now() WHERE id = $1`, [jobId, String(message).slice(0, 1000)]);
  await audit(actorId, 'IMPORT_FAILED', 'release', releaseId, message);
}

/* ---- pencarian ---- */
export async function searchConcepts({ q: text = '', system = '', status = 'active', limit = 50, offset = 0 }) {
  const t = String(text).trim().toLowerCase();
  const params = [t, `${t}%`, `%${t}%`, system || null, status || null, Math.min(Number(limit) || 50, 200), Number(offset) || 0];
  return q(`SELECT c.system_code, c.code, c.display, c.status, c.kind, c.parent_code, s.name AS system_name,
      (SELECT term FROM cts_designations d WHERE d.system_code = c.system_code AND d.code = c.code AND lower(d.term) LIKE $3 AND $1 <> '' LIMIT 1) AS matched_synonym,
      CASE WHEN lower(c.code) = $1 THEN 0 WHEN lower(c.code) LIKE $2 THEN 1 WHEN lower(c.display) LIKE $2 THEN 2 ELSE 3 END AS rank
    FROM cts_concepts c JOIN cts_systems s ON s.code = c.system_code
    WHERE ($4::text IS NULL OR c.system_code = $4) AND ($5::text IS NULL OR c.status = $5)
      AND ($1 = '' OR lower(c.code) LIKE $2 OR lower(c.display) LIKE $3
        OR EXISTS (SELECT 1 FROM cts_designations d WHERE d.system_code = c.system_code AND d.code = c.code AND lower(d.term) LIKE $3))
    ORDER BY rank, length(c.display), c.code LIMIT $6 OFFSET $7`, params);
}

export async function conceptDetail(system, code) {
  const c = await one(`SELECT c.*, s.name AS system_name, s.canonical_uri, r.version AS release_version, r.effective_date
    FROM cts_concepts c JOIN cts_systems s ON s.code = c.system_code LEFT JOIN cts_releases r ON r.id = c.release_id
    WHERE c.system_code = $1 AND c.code = $2`, [system, code]);
  if (!c) return null;
  const [designations, ancestors, children, mappings] = await Promise.all([
    q('SELECT term, lang, use FROM cts_designations WHERE system_code = $1 AND code = $2 ORDER BY use, term LIMIT 100', [system, code]),
    q(`WITH RECURSIVE up AS (
         SELECT code, display, kind, parent_code, 1 AS depth FROM cts_concepts WHERE system_code = $1 AND code = $2
         UNION ALL SELECT p.code, p.display, p.kind, p.parent_code, up.depth + 1 FROM cts_concepts p JOIN up ON p.system_code = $1 AND p.code = up.parent_code WHERE up.depth < 30)
       SELECT code, display, kind FROM up WHERE depth > 1 ORDER BY depth DESC`, [system, code]),
    q(`SELECT code, display, kind, status FROM cts_concepts WHERE system_code = $1 AND parent_code = $2 ORDER BY code LIMIT 300`, [system, code]),
    q(`SELECT m.*, CASE WHEN m.source_system = $1 AND m.source_code = $2 THEN 'out' ELSE 'in' END AS direction,
         (SELECT display FROM cts_concepts x WHERE x.system_code = m.target_system AND x.code = m.target_code) AS target_display,
         (SELECT display FROM cts_concepts x WHERE x.system_code = m.source_system AND x.code = m.source_code) AS source_display
       FROM cts_mappings m WHERE (m.source_system = $1 AND m.source_code = $2) OR (m.target_system = $1 AND m.target_code = $2) ORDER BY m.id DESC`, [system, code]),
  ]);
  const [flags, clinical] = await Promise.all([effectiveFlags(system, [code]), system === 'ICD10' ? clinicalForCode(system, code) : []]);
  return { concept: c, designations, ancestors, children, mappings, flags: flags[code] || [], clinical };
}

/* ---- ValueSet: ekspansi compose [{system, codes:[], descendantOf}] ---- */
export async function expandValueSet(vs, { filter = '', limit = 500 } = {}) {
  const out = [];
  const f = `%${String(filter).toLowerCase()}%`;
  for (const inc of vs.compose || []) {
    if (inc.codes?.length) {
      out.push(...await q(`SELECT system_code, code, display FROM cts_concepts WHERE system_code = $1 AND code = ANY($2::text[]) AND status = 'active'
        AND ($3 = '%%' OR lower(display) LIKE $3 OR lower(code) LIKE $3) ORDER BY code`, [inc.system, inc.codes, f]));
    }
    if (inc.descendantOf) {
      out.push(...await q(`WITH RECURSIVE d AS (
          SELECT code, display, status FROM cts_concepts WHERE system_code = $1 AND parent_code = $2
          UNION SELECT c.code, c.display, c.status FROM cts_concepts c JOIN d ON c.system_code = $1 AND c.parent_code = d.code)
        SELECT $1::text AS system_code, code, display FROM d WHERE status = 'active' AND ($3 = '%%' OR lower(display) LIKE $3 OR lower(code) LIKE $3)
        ORDER BY code LIMIT $4`, [inc.system, inc.descendantOf, f, limit]));
    }
  }
  const seen = new Set();
  return out.filter(x => { const k = `${x.system_code}|${x.code}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, limit);
}
