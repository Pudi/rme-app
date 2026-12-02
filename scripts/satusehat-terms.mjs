/* LOINC & SNOMED CT dari dokumentasi resmi SATUSEHAT Kemenkes (satusehat.kemkes.go.id/platform/docs/id/terminology/).
   - LOINC  : Lampiran Terminologi Laboratorium (PK bag. 1–2, PA, Mikrobiologi, Parasitologi), Radiologi (bag. 1–2, Gigi), Kedokteran Nuklir
              → pemeriksaan (kode LOINC + kode lokal Kemkes), answer list (LA…), daftar organisme/parasit/jamur/stadium
   - SNOMED : kode SNOMED CT yang dipakai di Lampiran Terminologi per use case (subset SATUSEHAT; rilis lengkap butuh Affiliate License)
   - KEMKES : kode Terminologi Klinis Kemkes (http://terminology.kemkes.go.id/CodeSystem/clinical-term) dari lampiran yang sama
   Dipakai build (scripts/cts-seed.mjs) dan tombol "Muat / perbarui" di Terminologi › Import & Rilis. query(sql, params) → { rows } */
import crypto from 'node:crypto';
import { parseCsv } from './kptl-source.mjs';

export const DOCS = 'https://satusehat.kemkes.go.id/platform/docs/id/terminology/';
export const KEMKES_URI = 'http://terminology.kemkes.go.id/CodeSystem/clinical-term';
const LOINC_RE = /^\d{1,7}-\d$/;

// [domain, label, spreadsheet id, gid, jenis tab]
const LOINC_SHEETS = [
  ['PK', 'Patologi Klinik', '1blz7jNG1deaEpKfVoqaAIU9DmuoE2P1I', 1190079850, 'test'], ['PK', 'Patologi Klinik', '1blz7jNG1deaEpKfVoqaAIU9DmuoE2P1I', 1458552692, 'answer'],
  ['PK', 'Patologi Klinik', '1hF8rbaF_DB806b6fmXEzIB61gMonemHh', 2020924006, 'test'], ['PK', 'Patologi Klinik', '1hF8rbaF_DB806b6fmXEzIB61gMonemHh', 1901070721, 'answer'],
  ['PA', 'Patologi Anatomi', '1IIxBl0lwJfAXoQI822uv5sR80Rl_-ALD', 1295806544, 'test'],
  ['MIKRO', 'Mikrobiologi Klinik', '1YaZSI6urkVSODq9BxTipzmQUHUaRSFfW', 2025256331, 'test'], ['MIKRO', 'Mikrobiologi Klinik', '1YaZSI6urkVSODq9BxTipzmQUHUaRSFfW', 2018498555, 'answer'],
  ['MIKRO', 'Identifikasi mikroorganisme (MS)', '1YaZSI6urkVSODq9BxTipzmQUHUaRSFfW', 1108021899, 'list'], ['MIKRO', 'Hasil biakan bakteri aerob', '1YaZSI6urkVSODq9BxTipzmQUHUaRSFfW', 2035477343, 'list'],
  ['MIKRO', 'Hasil biakan bakteri anaerob', '1YaZSI6urkVSODq9BxTipzmQUHUaRSFfW', 1015422030, 'list'],
  ['PARASIT', 'Parasitologi Klinik', '19Z1dsQZ-1a84ARHWJFy3fnd5bgxGN9Sh', 1408776820, 'test'], ['PARASIT', 'Parasitologi Klinik', '19Z1dsQZ-1a84ARHWJFy3fnd5bgxGN9Sh', 925544047, 'answer'],
  ['PARASIT', 'Daftar parasit', '19Z1dsQZ-1a84ARHWJFy3fnd5bgxGN9Sh', 1735842493, 'list'], ['PARASIT', 'Daftar jamur', '19Z1dsQZ-1a84ARHWJFy3fnd5bgxGN9Sh', 366498661, 'list'],
  ['PARASIT', 'Stadium', '19Z1dsQZ-1a84ARHWJFy3fnd5bgxGN9Sh', 139327381, 'list'],
  ['RAD', 'Radiologi', '1P0XsZ7uwYi0ckPuJrjnRsu9hDZy1lCLK', 1510374630, 'test'],
  ...[[1723878468, 'XR'], [639992741, 'RF/RFA'], [1086022329, 'MRI/MRA'], [1454944356, 'US/MG'], [284112335, 'BMD'], [1157840306, 'CT/CTA'], [967716966, 'Guidance'],
    [1306130803, 'Radiologi intervensional'], [2099790339, 'Lain-lain']].map(([gid, mod]) => ['RAD', `Radiologi ${mod}`, '1-ketxAVg06PSm66OOfqYV8MiJDWl-esg', gid, 'test']),
  ['GIGI', 'Radiologi Gigi', '1tcgXGGttZFpKe2IZTK0ugus2JRcbZWHb', 1497861392, 'test'],
  ['NUKLIR', 'Kedokteran Nuklir in vivo', '1ggx90l2mkiVZ946Bs4wwyJIQMsWQRf4q', 392067678, 'test'], ['NUKLIR', 'Kedokteran Nuklir in vitro', '1ggx90l2mkiVZ946Bs4wwyJIQMsWQRf4q', 28496883, 'test'],
];
export const LOINC_DOMAINS = { PK: 'Patologi Klinik', PA: 'Patologi Anatomi', MIKRO: 'Mikrobiologi', PARASIT: 'Parasitologi', RAD: 'Radiologi', GIGI: 'Radiologi Gigi', NUKLIR: 'Kedokteran Nuklir' };
const USECASES = ['anc', 'data-kelahiran', 'farmasi', 'gizi', 'igd-fase-2', 'imunisasi-covid', 'imunisasi-new', 'inc', 'kanker', 'klaim-bpjs', 'klaim', 'mcu', 'mpdn', 'mtbs',
  'neonatus-prio', 'pkpr-luar-gedung', 'pnc', 'rawat-inap-fase-2', 'rawat-jalan-gigi', 'registrasi-stroke', 'rme-rawat-jalan1', 'rujukan-spesimen', 'skrining-ptm', 'tuberkulosis', 'upd'];

const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
async function get(url, fetchImpl) {
  const r = await fetchImpl(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`Gagal mengunduh ${url} (HTTP ${r.status}).`);
  return r.text();
}
// Kolom pertama yang judulnya cocok (setelah kolom ke-`after`)
const col = (hdr, names, after = -1) => hdr.findIndex((h, i) => i > after && names.some(n => (n instanceof RegExp ? n.test(norm(h)) : norm(h) === n)));

function parseTests(rows, domain, label) {
  const [hdr, ...body] = rows;
  const iCode = col(hdr, ['code', 'kode', 'kode loinc', 'loinc code']);
  const iName = col(hdr, ['nama pemeriksaan', 'nama pemeriksaan (indonesia)', 'indonesia']);
  const iNameEn = col(hdr, ['nama pemeriksaan (english)', 'english']);
  const iDisp = col(hdr, ['display', 'long common name', 'loinc long common name', 'nama pemeriksaan'], iCode);
  const pick = (r, names) => { const i = col(hdr, names); return i >= 0 ? r[i] || '' : ''; };
  const out = [];
  for (const r of body) {
    const code = (r[iCode] || '').trim();
    if (!code || code === '-' || /\s/.test(code)) continue;
    const name = (r[iName] || '').trim(), display = (r[iDisp] || '').trim() || name;
    out.push({
      code, display: display || code, system: LOINC_RE.test(code) ? 'LOINC' : 'KEMKES',
      p: {
        domain, sumber: label, namaPemeriksaan: name, namaInggris: iNameEn >= 0 ? r[iNameEn] : '', kategori: pick(r, ['kategori/kelompok pemeriksaan', 'kategori pemeriksaan', 'kategori']),
        permintaanHasil: pick(r, ['permintaan/hasil']), spesimen: pick(r, ['spesimen']), tipeHasil: pick(r, ['tipe hasil pemeriksaan']), satuan: pick(r, ['satuan', 'unit of measure']),
        metodeAnalisis: pick(r, ['metode analisis']), component: pick(r, ['component']), property: pick(r, ['property']), timing: pick(r, ['timing']),
        system: pick(r, ['system']), scale: pick(r, ['scale']), method: pick(r, ['method']), radionuklida: pick(r, ['radionuclides/radionuklida']), farmaka: pick(r, ['pharmaceuticals/farmaka']),
      },
    });
  }
  return out;
}
function parseAnswers(rows, domain, label) {
  const [hdr, ...body] = rows;
  const iL = col(hdr, ['loincnumber', 'loinc code']), iA = col(hdr, ['answerstringid', 'code']), iD = col(hdr, ['displaytext', 'answer list']);
  const iSeq = col(hdr, ['sequencenumber']), iList = col(hdr, ['answerlistid']);
  return body.map(r => ({ loinc: (r[iL] || '').trim(), code: (r[iA] || '').trim(), display: (r[iD] || '').trim(), seq: Number(r[iSeq]) || null, list: iList >= 0 ? r[iList] : '', domain, label }))
    .filter(a => LOINC_RE.test(a.loinc) && /^LA\d+-\d$/.test(a.code) && a.display);
}
function parseList(rows, domain, label) {
  const [hdr, ...body] = rows;
  const iC = col(hdr, ['code']), iN = col(hdr, [/^nama /, 'stadium']);
  return body.map(r => ({ loinc: null, code: (r[iC] || '').trim(), display: (r[iN] || '').trim(), seq: null, list: label, domain, label })).filter(a => /^LA\d+-\d$/.test(a.code) && a.display);
}

const clean = s => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
// Kode SNOMED CT & Terminologi Klinis Kemkes dari tabel HTML Lampiran Terminologi per use case
export function parseUsecaseHtml(html, page) {
  const title = clean((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || page).replace(/^Lampiran Terminologi\s*/i, '') || page;
  const out = [];
  let head = '';
  const re = /<h([2-5])[^>]*>([\s\S]*?)<\/h\1>|<table[\s\S]*?<\/table>/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) { head = clean(m[2]); continue; }
    const rows = m[0].match(/<tr[\s\S]*?<\/tr>/g) || [];
    const cells = r => (r.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/g) || []).map(clean);
    const hdr = rows.length ? cells(rows[0]) : [];
    const elem = (hdr.find(h => /\.code$/.test(h)) || hdr.find(h => /coding/.test(h)) || '').replace(/\[i\]/g, '').replace(/\.(code|system|display)$/, '');
    let label = '';
    for (const r of rows.slice(1)) {
      const cs = cells(r);
      cs.forEach((c, i) => {
        const system = c.startsWith('http://snomed.info/sct') ? 'SNOMED' : c.startsWith(KEMKES_URI) ? 'KEMKES' : null;
        if (!system) return;
        if (i > 0 && !cs[0].startsWith('http')) label = cs[0];
        const code = cs[i + 1] || '', display = cs[i + 2] || '';
        const ok = system === 'SNOMED' ? /^\d{6,18}$/.test(code) : /^[A-Z]{1,4}\d{3,9}$/.test(code);
        if (ok && display) out.push({ system, code, display, page, usecase: title, section: head, element: elem, label: label.replace(/^\d+\.\s*/, '').replace(/;$/, '') });
      });
    }
  }
  return out;
}

async function release(query, system, version, source, checksum, userId) {
  const r = (await query(`INSERT INTO cts_releases (system_code, version, source, checksum, status, imported_by) VALUES ($1, $2, $3, $4, 'IMPORTING', $5) RETURNING id`, [system, version, source, checksum, userId])).rows[0];
  const j = (await query(`INSERT INTO cts_import_jobs (release_id, system_code, source, format, created_by) VALUES ($1, $2, $3, 'satusehat-docs', $4) RETURNING id`, [r.id, system, source, userId])).rows[0];
  return { id: r.id, job: j.id };
}
async function finish(query, system, rel, rows) {
  const n = (await query(`SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code = $1 AND release_id = $2`, [system, rel.id])).rows[0].n;
  await query(`UPDATE cts_releases SET status = 'INACTIVE' WHERE system_code = $1 AND status = 'ACTIVE' AND id <> $2`, [system, rel.id]);
  await query(`UPDATE cts_releases SET status = 'ACTIVE', concept_count = $2, activated_at = now() WHERE id = $1`, [rel.id, n]);
  await query(`UPDATE cts_import_jobs SET status = 'DONE', rows_processed = $2, finished_at = now() WHERE id = $1`, [rel.job, rows]);
  return n;
}
async function upsert(query, system, relId, list) {
  for (let i = 0; i < list.length; i += 1000) {
    const b = list.slice(i, i + 1000);
    await query(`INSERT INTO cts_concepts (system_code, code, display, status, kind, parent_code, properties, release_id, updated_at)
      SELECT $1, c, d, 'active', k, NULL, pr::jsonb, $2, now() FROM unnest($3::text[], $4::text[], $5::text[], $6::text[]) AS t(c, d, k, pr)
      ON CONFLICT (system_code, code) DO UPDATE SET display = CASE WHEN cts_concepts.properties ? 'LOINC_NUM' OR cts_concepts.properties ? 'COMPONENT' THEN cts_concepts.display ELSE EXCLUDED.display END,
        kind = CASE WHEN cts_concepts.kind = '' THEN EXCLUDED.kind ELSE cts_concepts.kind END, properties = cts_concepts.properties || EXCLUDED.properties, release_id = EXCLUDED.release_id, updated_at = now()`,
      [system, relId, b.map(x => x.code), b.map(x => x.display.slice(0, 2000)), b.map(x => x.kind), b.map(x => JSON.stringify(x.p || {}))]);
  }
}

export async function loadSatusehatTerms(query, { userId = null, fetchImpl = fetch, log = () => {}, only = null } = {}) {
  const res = {};
  await query(`INSERT INTO cts_systems (code, name, canonical_uri, uri_status, publisher, license_ref, domain, menu_code, description, sort_order)
    VALUES ('KEMKES', 'Terminologi Klinis Kemkes', $1, 'TERVERIFIKASI', 'Kementerian Kesehatan RI (SATUSEHAT)', 'Dokumentasi resmi SATUSEHAT Kemenkes', 'Klinis (lokal nasional)', 'master.cts.snomed',
      'Kode terminologi klinis Kemenkes untuk konsep yang belum tersedia di SNOMED CT/LOINC (mis. prognosis, pemeriksaan radiologi/PA lokal).', 99) ON CONFLICT (code) DO NOTHING`, [KEMKES_URI]);

  // ---------- LOINC ----------
  if (!only || only === 'LOINC') {
    const tests = new Map(), answers = [], raw = [];
    for (const [domain, label, id, gid, kind] of LOINC_SHEETS) {
      const text = await get(`https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=1&gid=${gid}`, fetchImpl);
      raw.push(text);
      const rows = parseCsv(text);
      if (kind === 'test') for (const t of parseTests(rows, domain, label)) { const k = `${t.system}|${t.code}`; const prev = tests.get(k);
        tests.set(k, prev ? { ...prev, p: { ...t.p, ...prev.p, domains: [...new Set([...(prev.p.domains || [prev.p.domain]), domain])] } } : { ...t, p: { ...t.p, domains: [domain] } }); }
      else if (kind === 'answer') answers.push(...parseAnswers(rows, domain, label));
      else answers.push(...parseList(rows, domain, label));
    }
    const list = [...tests.values()];
    if (list.length < 1000) throw new Error(`Jumlah pemeriksaan LOINC tidak wajar (${list.length}).`);
    const checksum = crypto.createHash('sha256').update(raw.join('\n')).digest('hex');
    const rel = await release(query, 'LOINC', 'SATUSEHAT Lampiran Lab & Radiologi', `${DOCS}loinc/`, checksum, userId);
    await upsert(query, 'LOINC', rel.id, list.filter(t => t.system === 'LOINC').map(t => ({ ...t, kind: ['RAD', 'GIGI', 'NUKLIR'].includes(t.p.domain) ? 'imaging' : 'lab' })));
    const la = [...new Map(answers.map(a => [a.code, a])).values()];
    await upsert(query, 'LOINC', rel.id, la.map(a => ({ code: a.code, display: a.display, kind: 'answer', p: { answer: true } })));
    const relK = await release(query, 'KEMKES', 'SATUSEHAT Lampiran Lab & Radiologi', `${DOCS}loinc/`, checksum, userId);
    await upsert(query, 'KEMKES', relK.id, list.filter(t => t.system === 'KEMKES').map(t => ({ ...t, kind: ['RAD', 'GIGI', 'NUKLIR'].includes(t.p.domain) ? 'imaging' : 'lab' })));
    await query(`DELETE FROM cts_loinc_answers`);
    const ua = [...new Map(answers.map(a => [`${a.loinc}|${a.code}|${a.list}`, a])).values()];
    for (let i = 0; i < ua.length; i += 2000) {
      const b = ua.slice(i, i + 2000);
      await query(`INSERT INTO cts_loinc_answers (loinc_code, answer_code, display, seq, list_name, domain) SELECT NULLIF(l, ''), a, d, s, n, dm
        FROM unnest($1::text[], $2::text[], $3::text[], $4::int[], $5::text[], $6::text[]) AS t(l, a, d, s, n, dm)`,
        [b.map(a => a.loinc || ''), b.map(a => a.code), b.map(a => a.display), b.map(a => a.seq), b.map(a => a.list || a.label), b.map(a => a.domain)]);
    }
    res.loinc = await finish(query, 'LOINC', rel, list.length + answers.length);
    res.kemkesLab = await finish(query, 'KEMKES', relK, list.length);
    res.answers = ua.length;
  }

  // ---------- SNOMED CT + Terminologi Klinis Kemkes (lampiran per use case) ----------
  if (!only || only === 'SNOMED') {
    const usage = [], raw = [];
    for (const p of USECASES) {
      const html = await get(`${DOCS}lampiran-terminologi/${p}/`, fetchImpl);
      raw.push(html.length);
      usage.push(...parseUsecaseHtml(html, p));
    }
    const sn = usage.filter(u => u.system === 'SNOMED');
    if (sn.length < 200) throw new Error(`Jumlah kode SNOMED CT tidak wajar (${sn.length}).`);
    const checksum = crypto.createHash('sha256').update(JSON.stringify(usage)).digest('hex');
    for (const system of ['SNOMED', 'KEMKES']) {
      const rows = usage.filter(u => u.system === system);
      const uniq = [...new Map(rows.map(u => [u.code, u])).values()];
      const rel = await release(query, system, `SATUSEHAT Lampiran Terminologi (${USECASES.length} use case)`, `${DOCS}lampiran-terminologi/`, checksum, userId);
      await upsert(query, system, rel.id, uniq.map(u => ({ code: u.code, display: u.display, kind: system === 'SNOMED' ? 'satusehat-subset' : 'clinical-term', p: { satusehat: true } })));
      res[system === 'SNOMED' ? 'snomed' : 'kemkesClinical'] = await finish(query, system, rel, rows.length);
    }
    await query(`DELETE FROM cts_term_usage`);
    const uu = [...new Map(usage.map(u => [`${u.system}|${u.code}|${u.page}|${u.section}|${u.element}`, u])).values()];
    for (let i = 0; i < uu.length; i += 2000) {
      const b = uu.slice(i, i + 2000);
      await query(`INSERT INTO cts_term_usage (system_code, code, display, usecase_key, usecase, section, element, label)
        SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[])`,
        [b.map(u => u.system), b.map(u => u.code), b.map(u => u.display), b.map(u => u.page), b.map(u => u.usecase), b.map(u => u.section.slice(0, 500)), b.map(u => u.element), b.map(u => u.label.slice(0, 300))]);
    }
    res.usage = uu.length;
    res.usecases = new Set(usage.map(u => u.page)).size;
  }
  await query(`UPDATE cts_systems SET uri_status = 'TERVERIFIKASI' WHERE code IN ('LOINC', 'SNOMED')`);
  await query(`INSERT INTO cts_audit (actor_id, action, entity, entity_id, detail) VALUES ($1, 'IMPORT_DONE', 'release', '', $2)`, [userId, `SATUSEHAT LOINC/SNOMED: ${JSON.stringify(res)}`]).catch(() => {});
  log(res);
  return res;
}
