import { ncRoute, json, err } from '@/lib/nursing-http';
import { q, one, tx } from '@/lib/db';
import { KINDS, audit, MENU } from '@/lib/nursing';

/* Impor massal melalui staging (blueprint 6.5): validasi → laporan per baris → terapkan sebagai DRAFT.
   format 'terms'     : SDKI kode,nama,jenis,kategori,subkategori,definisi,keterangan | SLKI kode,nama,ekspektasi,definisi,keterangan | SIKI kode,nama,definisi,keterangan
   format 'components': SDKI kode,komponen,kelompok,deskripsi | SLKI kode,indikator,skor_1..skor_5 | SIKI kode,tipe,aktivitas[,implementasi]
   Diterapkan hanya bila TIDAK ada galat (semua atau tidak sama sekali). */
const SDKI_COMP = { penyebab: ['etiologies'], faktor_risiko: ['risk_factors'], kondisi_klinis: ['conditions'],
  gejala_mayor_subjektif: ['symptoms', 'mayor', 'subjektif'], gejala_mayor_objektif: ['symptoms', 'mayor', 'objektif'],
  gejala_minor_subjektif: ['symptoms', 'minor', 'subjektif'], gejala_minor_objektif: ['symptoms', 'minor', 'objektif'] };
const norm = s => String(s ?? '').trim();

export const POST = ncRoute(async (req, { user }) => {
  const b = await req.json();
  const kind = String(b.kind || '').toUpperCase();
  const K = KINDS[kind];
  if (!K) return err('Pilih jenis terminologi.');
  const v = await one('SELECT * FROM nursing_standard_version WHERE id = $1 AND terminology = $2', [Number(b.version_id), kind]);
  if (!v) return err(`Pilih versi standar ${kind}.`);
  if (v.status === 'retired') return err('Versi sudah tidak berlaku.');
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 5000) : [];
  if (!rows.length) return err('Berkas kosong.');
  const report = []; const seen = new Set();
  const existing = new Map((await q(`SELECT code, max(revision_no) AS rev, bool_or(status = 'draft') AS has_draft,
      (array_agg(id ORDER BY revision_no DESC) FILTER (WHERE status = 'draft'))[1] AS draft_id FROM ${K.table} WHERE version_id = $1 GROUP BY code`, [v.id])).map(r => [r.code, r]));
  const cats = kind === 'SDKI' ? await q('SELECT id, code, lower(name) AS name FROM nursing_category') : [];
  const subs = kind === 'SDKI' ? await q('SELECT id, category_id, code, lower(name) AS name FROM nursing_subcategory') : [];
  const findC = (list, x) => list.find(c => c.code === norm(x).toUpperCase() || c.name === norm(x).toLowerCase());
  const plan = [];

  rows.forEach((r, i) => {
    const line = i + 2; const errs = []; const code = norm(r.kode).toUpperCase();
    if (!code) errs.push('kode kosong');
    if (b.format === 'components') {
      const ex = existing.get(code);
      if (!ex) errs.push(`kode ${code} belum ada di ${v.label}`);
      else if (!ex.has_draft) errs.push(`${code} tidak memiliki draft (buat revisi dahulu)`);
      let item = null;
      if (kind === 'SDKI') {
        const m = SDKI_COMP[norm(r.komponen).toLowerCase()];
        if (!m) errs.push(`komponen "${r.komponen}" tidak dikenal`);
        if (!norm(r.deskripsi)) errs.push('deskripsi kosong');
        if (m) item = { key: m[0], level: m[1], data_type: m[2], etiology_group: norm(r.kelompok), description: norm(r.deskripsi) };
      } else if (kind === 'SLKI') {
        if (!norm(r.indikator)) errs.push('indikator kosong');
        const scales = [1, 2, 3, 4, 5].map(n => ({ score: n, description: norm(r[`skor_${n}`]) })).filter(s => s.description);
        if (scales.length < 2) errs.push('minimal 2 deskripsi skor');
        item = { key: 'indicators', name: norm(r.indikator), scales };
      } else {
        const t = norm(r.tipe).toLowerCase();
        if (!['observasi', 'terapeutik', 'edukasi', 'kolaborasi'].includes(t)) errs.push(`tipe "${r.tipe}" tidak dikenal`);
        if (!norm(r.aktivitas)) errs.push('aktivitas kosong');
        item = { key: 'activities', activity_type: t, description: norm(r.aktivitas), implementation_text: norm(r.implementasi) };
      }
      if (!errs.length) plan.push({ id: Number(ex.draft_id), code, item });
    } else {
      if (seen.has(code)) errs.push('kode ganda dalam berkas'); seen.add(code);
      if (existing.has(code)) errs.push(`kode ${code} sudah ada di ${v.label}`);
      if (norm(r.nama).length < 3) errs.push('nama kosong');
      const d = { code, name: norm(r.nama), definition: norm(r.definisi), notes: norm(r.keterangan) };
      if (kind === 'SDKI') {
        d.diagnosis_type = { aktual: 'aktual', risiko: 'risiko', promosi: 'promosi', 'promosi kesehatan': 'promosi' }[norm(r.jenis).toLowerCase()];
        if (!d.diagnosis_type) errs.push(`jenis "${r.jenis}" harus aktual/risiko/promosi`);
        const c = norm(r.kategori) ? findC(cats, r.kategori) : null; const s = norm(r.subkategori) ? findC(subs, r.subkategori) : null;
        if (norm(r.kategori) && !c) errs.push(`kategori "${r.kategori}" tidak dikenal`);
        if (norm(r.subkategori) && !s) errs.push(`subkategori "${r.subkategori}" tidak dikenal`);
        if (c && s && Number(s.category_id) !== Number(c.id)) errs.push('subkategori bukan bagian dari kategori');
        d.category_id = c?.id || (s ? s.category_id : null); d.subcategory_id = s?.id || null;
      }
      if (kind === 'SLKI') { d.expectation = norm(r.ekspektasi).toLowerCase(); if (!['meningkat', 'menurun', 'membaik'].includes(d.expectation)) errs.push(`ekspektasi "${r.ekspektasi}" harus meningkat/menurun/membaik`); }
      if (!errs.length) plan.push(d);
    }
    report.push({ line, code, ok: !errs.length, errors: errs });
  });

  const bad = report.filter(r => !r.ok).length;
  if (!b.apply || bad) return json({ applied: false, total: rows.length, valid: rows.length - bad, invalid: bad, report: report.filter(r => !r.ok).slice(0, 200) });

  const qs = [];
  if (b.format === 'components') {
    const seq = {};
    for (const p of plan) {
      const k = `${p.id}:${p.item.key}`;
      seq[k] = (seq[k] ?? Number((await one(`SELECT COALESCE(max(sequence_no), 0) AS n FROM ${p.item.key === 'indicators' ? 'nursing_slki_indicator' : KINDS[kind].components[p.item.key].table} WHERE ${K.fk} = $1`, [p.id])).n)) + 1;
      if (p.item.key === 'indicators') {
        const [{ id: iid }] = await q(`SELECT nextval(pg_get_serial_sequence('nursing_slki_indicator', 'id'))::bigint AS id`);
        qs.push(['INSERT INTO nursing_slki_indicator (id, slki_id, name, sequence_no) VALUES ($1,$2,$3,$4)', [iid, p.id, p.item.name, seq[k]]]);
        for (const s of p.item.scales) qs.push(['INSERT INTO nursing_slki_scale (indicator_id, score, description) VALUES ($1,$2,$3)', [iid, s.score, s.description]]);
      } else {
        const c = K.components[p.item.key];
        qs.push([`INSERT INTO ${c.table} (${K.fk}, ${c.cols.join(', ')}, sequence_no) VALUES ($1, ${c.cols.map((_, j) => `$${j + 2}`).join(', ')}, $${c.cols.length + 2})`, [p.id, ...c.cols.map(col => p.item[col] ?? ''), seq[k]]]);
      }
    }
  } else {
    for (const d of plan) {
      const cols = ['version_id', 'code', 'name', 'definition', 'notes', ...K.fields, 'source_id', 'created_by', 'updated_by'];
      qs.push([`INSERT INTO ${K.table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, [v.id, d.code, d.name, d.definition, d.notes, ...K.fields.map(f => d[f] ?? null), v.source_id, user.id, user.id]]);
    }
  }
  qs.push([`INSERT INTO nursing_master_audit (actor_id, action, entity_type, detail) VALUES ($1,'IMPORT',$2,$3)`, [user.id, kind, JSON.stringify({ version: v.label, format: b.format || 'terms', rows: plan.length })]]);
  await tx(qs);
  return json({ applied: true, total: rows.length, imported: plan.length });
}, [MENU.terms]);
