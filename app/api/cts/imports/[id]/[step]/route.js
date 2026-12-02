import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { audit, failRelease, finishRelease, replaceDesignations, setParents, upsertConcepts } from '@/lib/cts';

export const maxDuration = 60;
const MAX_ROWS = 5000; // per permintaan (body < 4,5 MB batas Vercel)

/* Import file bertahap: browser mem-parsing berkas resmi (RF2/CSV/TXT) lalu mengirim batch.
   step: rows | finish | fail */
export const POST = authed(async (req, { user, params }) => {
  const job = await one(`SELECT * FROM cts_import_jobs WHERE id = $1`, [Number(params.id)]);
  if (!job) return err('Pekerjaan import tidak ditemukan.', 404);
  if (job.status !== 'RUNNING') return err('Pekerjaan import sudah selesai.');
  if (job.created_by !== user.id) return err('Hanya pembuat pekerjaan import yang dapat melanjutkan.', 403);
  const b = await body(req);
  if (params.step === 'rows') {
    const concepts = Array.isArray(b.concepts) ? b.concepts : [];
    const designations = Array.isArray(b.designations) ? b.designations : [];
    const parents = Array.isArray(b.parents) ? b.parents : [];
    if (concepts.length + designations.length + parents.length > MAX_ROWS) return err(`Maksimal ${MAX_ROWS} baris per batch.`);
    if (concepts.some(c => !c?.code)) return err('Setiap konsep wajib memiliki kode.');
    await upsertConcepts(job.system_code, job.release_id, concepts);
    // Rilis penuh: sinonim satu konsep bisa tersebar di beberapa batch → tambah saja (dibersihkan sekali di awal job)
    await replaceDesignations(job.system_code, designations.filter(d => d?.code && d?.term), { append: job.format !== 'csv-generic' });
    await setParents(job.system_code, parents.filter(p => p?.code && p?.parents?.length));
    await q('UPDATE cts_import_jobs SET rows_processed = rows_processed + $2 WHERE id = $1', [job.id, concepts.length + designations.length + parents.length]);
    return json({ ok: true });
  }
  if (params.step === 'finish') {
    if (job.format === 'snomed-relationship') {
      // Pelengkap hierarki untuk rilis Description yang aktif — tidak menggantikan rilis aktif
      await q(`UPDATE cts_releases SET status = 'INACTIVE', concept_count = 0, checksum = $2 WHERE id = $1`, [job.release_id, b.checksum || '']);
      await q(`UPDATE cts_import_jobs SET status = 'DONE', finished_at = now() WHERE id = $1`, [job.id]);
      await audit(user.id, 'IMPORT_DONE', 'release', job.release_id, `${job.system_code}: hierarki IS-A diperbarui (${job.rows_processed} relasi)`);
      return json({ ok: true, concepts: 0, hierarchy: job.rows_processed });
    }
    const n = await finishRelease(job.release_id, job.id, { checksum: /^[a-f0-9]{64}$/.test(b.checksum || '') ? b.checksum : '', actorId: user.id });
    return json({ ok: true, concepts: n });
  }
  if (params.step === 'fail') {
    await failRelease(job.release_id, job.id, String(b.message || 'Dibatalkan pengguna'), user.id);
    return json({ ok: true });
  }
  return err('Langkah tidak dikenal.', 404);
}, { menu: 'master.cts.search.imports', action: 'write' });
