import { clearDemo } from '../../../../scripts/demo-farmasi.mjs';
import { authed, body, json, err } from '@/lib/http';
import { q } from '@/lib/db';
import { getSystem, startRelease } from '@/lib/cts';
import { BUILTIN_SOURCES, runBuiltin } from '@/lib/cts-sources';

export const maxDuration = 300; // import ICD-10 penuh dapat memerlukan > 60 detik

const FORMATS = ['snomed-description', 'snomed-relationship', 'loinc-csv', 'icd9cm-cms', 'csv-generic', 'atc-who', 'kfa-csv'];

export const GET = authed(async () => json({
  builtin: Object.entries(BUILTIN_SOURCES).map(([key, s]) => ({ key, system: s.system, label: s.label })),
  jobs: await q(`SELECT j.*, r.version, u.nama AS oleh FROM cts_import_jobs j LEFT JOIN cts_releases r ON r.id = j.release_id
    LEFT JOIN users u ON u.id = j.created_by ORDER BY j.id DESC LIMIT 50`),
}), 'master.cts.search.imports');

/* FR-003: buat pekerjaan import.
   - { builtin: 'ucum-nlm' | 'icd10-who-2019' } → server mengambil & memuat sumber resmi
   - { system, version, format, filename, effective_date } → import file bertahap dari browser */
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  if (b.builtin) {
    if (!BUILTIN_SOURCES[b.builtin]) return err('Sumber tidak dikenal.');
    try { return json({ ok: true, ...(await runBuiltin(b.builtin, user.id)) }); }
    catch (e) { return err(`Import gagal: ${e.message}`, 500); }
  }
  const s = await getSystem(b.system);
  if (!s) return err('Sistem terminologi tidak valid.');
  if (!FORMATS.includes(b.format)) return err('Format tidak dikenal.');
  if (!String(b.version || '').trim()) return err('Versi rilis wajib diisi (mis. 20250131, 2.78).');
  const { release, job } = await startRelease({ system: s.code, version: String(b.version).trim().slice(0, 60),
    source: `upload:${String(b.filename || '').slice(0, 200)}`, format: b.format, effectiveDate: /^\d{4}-\d{2}-\d{2}$/.test(b.effective_date || '') ? b.effective_date : null, userId: user.id });
  // Data contoh (dummy) KFA/ATC dibersihkan begitu data resmi mulai dimuat
  if (['KFA', 'ATC'].includes(s.code)) await clearDemo((sql, p) => q(sql, p).then(rows => ({ rows })), s.code);
  // Format rilis penuh (snapshot): sinonim lama sistem ini dibersihkan sekali sebelum batch masuk
  if (['snomed-description', 'loinc-csv'].includes(b.format)) await q('DELETE FROM cts_designations WHERE system_code = $1', [s.code]);
  return json({ ok: true, jobId: job.id, releaseId: release.id });
}, 'master.cts.search.imports');
