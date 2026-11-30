import { ncRoute, json, err } from '@/lib/nursing-http';
import { q, one, tx } from '@/lib/db';
import { audit, MENU } from '@/lib/nursing';

/* Versi standar SDKI/SLKI/SIKI & sumber referensi (source traceability, AC-06).
   { type: 'source' | 'version', ... } ; aktivasi versi: satu versi aktif per terminologi, versi lama tetap tersimpan */
export const POST = ncRoute(async (req, { user }) => {
  const b = await req.json();
  if (b.type === 'source') {
    const title = String(b.title || '').trim();
    if (title.length < 3) return err('Judul sumber wajib diisi.');
    const r = await one(`INSERT INTO nursing_reference_source (title, publisher, edition, year, isbn, url, license_note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [title, String(b.publisher || '').trim(), String(b.edition || '').trim(), Number(b.year) || null, String(b.isbn || '').trim(), String(b.url || '').trim(), String(b.license_note || '').trim(), user.id]);
    await audit(user.id, 'CREATE', 'SOURCE', r.id, { detail: { title } }); return json({ ok: true, id: r.id });
  }
  if (!['SDKI', 'SLKI', 'SIKI'].includes(b.terminology)) return err('Pilih terminologi.');
  const label = String(b.label || '').trim();
  if (label.length < 2) return err('Label versi wajib diisi (mis. "SDKI Edisi 1 Cetakan III").');
  const r = await one(`INSERT INTO nursing_standard_version (terminology, label, edition, year, source_id, effective_date, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [b.terminology, label, String(b.edition || '').trim(), Number(b.year) || null, b.source_id ? Number(b.source_id) : null, b.effective_date || null, String(b.notes || '').trim(), user.id]);
  await audit(user.id, 'CREATE', 'VERSION', r.id, { to: 'draft', detail: { terminology: b.terminology, label } }); return json({ ok: true, id: r.id });
}, [MENU.terms]);

export const PUT = ncRoute(async (req, { user }) => {
  const b = await req.json();
  if (b.type === 'source') {
    await q(`UPDATE nursing_reference_source SET title = $2, publisher = $3, edition = $4, year = $5, isbn = $6, url = $7, license_note = $8, is_active = $9 WHERE id = $1`,
      [Number(b.id), String(b.title || '').trim(), String(b.publisher || '').trim(), String(b.edition || '').trim(), Number(b.year) || null, String(b.isbn || '').trim(), String(b.url || '').trim(), String(b.license_note || '').trim(), b.is_active !== false]);
    await audit(user.id, 'UPDATE', 'SOURCE', Number(b.id)); return json({ ok: true });
  }
  const v = await one('SELECT * FROM nursing_standard_version WHERE id = $1', [Number(b.id)]);
  if (!v) return err('Versi tidak ditemukan.', 404);
  if (b.status && b.status !== v.status) {
    if (!['draft', 'active', 'retired'].includes(b.status)) return err('Status tidak valid.');
    const qs = [];
    if (b.status === 'active') qs.push([`UPDATE nursing_standard_version SET status = 'retired' WHERE terminology = $1 AND status = 'active' AND id <> $2`, [v.terminology, v.id]]);
    qs.push([`UPDATE nursing_standard_version SET status = $2 WHERE id = $1`, [v.id, b.status]]);
    await tx(qs);
    await audit(user.id, 'STATUS', 'VERSION', v.id, { from: v.status, to: b.status, detail: { label: v.label } });
    return json({ ok: true });
  }
  await q(`UPDATE nursing_standard_version SET label = $2, edition = $3, year = $4, source_id = $5, effective_date = $6, notes = $7 WHERE id = $1`,
    [v.id, String(b.label || v.label).trim(), String(b.edition ?? v.edition).trim(), Number(b.year) || null, b.source_id ? Number(b.source_id) : null, b.effective_date || null, String(b.notes ?? v.notes).trim()]);
  await audit(user.id, 'UPDATE', 'VERSION', v.id, { detail: { label: v.label } }); return json({ ok: true });
}, [MENU.terms]);
