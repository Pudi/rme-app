import 'server-only';
import { q, one, tx } from './db';
import { WlError } from './worklist';
import { encrypt, decrypt, token, piiConfigured } from './pii';
import { ssConfig, ssCredentialed, ssFhirGet, ssMasterWilayah } from './satusehat';

/* Master Data Integration — aturan SATUSEHAT Kemenkes:
   Wilayah (kode Kemendagri; SATUSEHAT memakai kode tanpa titik), MSI/fasilitas kesehatan (kode Kemenkes & BPJS),
   Organization (root faskes → sub-organisasi "dept" dengan partOf), Practitioner (NIK → Nomor IHS; tidak dibuat lokal). */
export const MENU = { wilayah: 'master.mdi.msi.wilayah', msi: 'master.mdi.msi', org: 'master.mdi.organization', nakes: 'master.mdi.practitioner' };
const NIK_SYS = 'https://fhir.kemkes.go.id/id/nik';
const ORG_TYPE_SYS = 'http://terminology.hl7.org/CodeSystem/organization-type';
export const PROFESSIONS = {
  dokter: 'Dokter', dokter_spesialis: 'Dokter Spesialis', dokter_gigi: 'Dokter Gigi', perawat: 'Perawat', bidan: 'Bidan', apoteker: 'Apoteker', ttk: 'Tenaga Teknis Kefarmasian',
  atlm: 'Ahli Teknologi Laboratorium Medik', radiografer: 'Radiografer', fisikawan_medis: 'Fisikawan Medik', fisioterapis: 'Fisioterapis', nutrisionis: 'Nutrisionis / Dietisien',
  psikolog_klinis: 'Psikolog Klinis', refraksionis: 'Refraksionis Optisien', okupasi_terapis: 'Okupasi Terapis', terapis_wicara: 'Terapis Wicara', ortotis_prostetis: 'Ortotis Prostetis',
  perekam_medis: 'Perekam Medis & Informasi Kesehatan', lainnya: 'Lainnya',
};
const piiUsable = () => piiConfigured() || process.env.VERCEL_ENV !== 'production'; // dev memakai kunci turunan khusus dev (lib/pii)
const txt = (v, n = 300) => String(v ?? '').trim().slice(0, n);
const date = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const chg = (entity, id, actor, action, detail) => [`INSERT INTO mdi.change_log (entity, entity_id, actor_id, action, detail) VALUES ($1,$2,$3,$4,$5)`, [entity, id ? String(id) : null, actor, action, detail ? JSON.stringify(detail) : null]];
export const integrationStatus = () => { const c = ssConfig(); return { env: c.env, credentialed: ssCredentialed(), orgId: c.orgId, pii: piiUsable() }; };

/* ================= Wilayah ================= */
const LEVEL = { 1: 'Provinsi', 2: 'Kabupaten/Kota', 3: 'Kecamatan', 4: 'Kelurahan/Desa' };
const levelOf = code => ({ 2: 1, 5: 2, 8: 3, 13: 4 })[code.length] || null;
const dotted = plain => { const p = String(plain).replace(/\D/g, ''); return [p.slice(0, 2), p.slice(2, 4), p.slice(4, 6), p.slice(6, 10)].filter(Boolean).join('.'); };
export async function regions({ parent = '', q: s = '', level = '' } = {}) {
  const t = txt(s, 60);
  if (t.length >= 2) return q(`SELECT r.*, p.name AS parent_name, (SELECT count(*)::int FROM mdi.region c WHERE c.parent_code = r.code) AS children FROM mdi.region r LEFT JOIN mdi.region p ON p.code = r.parent_code
    WHERE (r.name ILIKE $1 OR r.code LIKE $2 OR r.code_plain LIKE $2) AND ($3 = '' OR r.level = $3::int) ORDER BY r.level, r.name LIMIT 100`, [`%${t}%`, `${t.replace(/[%_]/g, '')}%`, txt(level, 1)]);
  return q(`SELECT r.*, (SELECT count(*)::int FROM mdi.region c WHERE c.parent_code = r.code) AS children FROM mdi.region r
    WHERE ${parent ? 'r.parent_code = $1' : 'r.level = 1 AND $1 = $1'} ORDER BY r.code`, [txt(parent, 13)]);
}
export async function regionPath(code) {
  return q(`WITH RECURSIVE up AS (SELECT * FROM mdi.region WHERE code = $1 UNION ALL SELECT r.* FROM mdi.region r JOIN up ON r.code = up.parent_code) SELECT * FROM up ORDER BY level`, [txt(code, 13)]);
}
export const regionStats = () => q(`SELECT level, count(*)::int AS n FROM mdi.region GROUP BY 1 ORDER BY 1`);
async function upsertRegions(user, rows, source) {
  const clean = [];
  for (const r of rows) {
    const raw = txt(r.code ?? r.kode, 20); const code = raw.includes('.') ? raw : dotted(raw); const name = txt(r.name ?? r.nama, 200);
    const level = levelOf(code);
    if (!level || !name || !/^\d{2}(\.\d{2}(\.\d{2}(\.\d{4})?)?)?$/.test(code)) throw new WlError(`Kode wilayah tidak valid: "${raw}" (format Kemendagri 35 / 35.15 / 35.15.01 / 35.15.01.2001).`);
    clean.push({ code, name, level, parent: level > 1 ? code.slice(0, { 2: 2, 3: 5, 4: 8 }[level]) : null });
  }
  clean.sort((a, b) => a.level - b.level);
  const parents = [...new Set(clean.filter(c => c.parent).map(c => c.parent))];
  const have = new Set([...(await q(`SELECT code FROM mdi.region WHERE code = ANY($1)`, [parents])).map(x => x.code), ...clean.map(c => c.code)]);
  const missing = parents.filter(p => !have.has(p));
  if (missing.length) throw new WlError(`Induk wilayah belum ada: ${missing.slice(0, 5).join(', ')}. Impor level di atasnya lebih dulu (atau sertakan dalam file yang sama).`);
  let ins = 0, upd = 0;
  for (let i = 0; i < clean.length; i += 2000) {
    const r = await q(`INSERT INTO mdi.region (code, code_plain, level, name, parent_code, source, updated_at)
      SELECT x.code, replace(x.code, '.', ''), x.level, x.name, x.parent, $2, now() FROM jsonb_to_recordset($1::jsonb) AS x(code text, level int, name text, parent text) ORDER BY x.level
      ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, source = EXCLUDED.source, updated_at = now() RETURNING (xmax = 0) AS inserted`, [JSON.stringify(clean.slice(i, i + 2000)), source]);
    ins += r.filter(x => x.inserted).length; upd += r.filter(x => !x.inserted).length;
  }
  await tx([chg('region', null, user.id, 'IMPORT', { source, inserted: ins, updated: upd })]);
  return { inserted: ins, updated: upd };
}
export const importRegions = (user, b) => {
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 100000) : [];
  if (!rows.length) throw new WlError('Tidak ada baris untuk diimpor.');
  return upsertRegions(user, rows, ['KEMENDAGRI', 'SATUSEHAT', 'RS'].includes(b.source) ? b.source : 'KEMENDAGRI');
};
/* Sinkron anak satu wilayah dari master wilayah SATUSEHAT (butuh kredensial) */
export async function syncRegionChildren(user, parent) {
  const p = parent ? await one(`SELECT * FROM mdi.region WHERE code = $1`, [txt(parent, 13)]) : null;
  if (parent && !p) throw new WlError('Wilayah induk tidak ditemukan.', 404);
  if (p?.level === 4) throw new WlError('Kelurahan/desa tidak memiliki turunan.');
  const r = await ssMasterWilayah(p ? p.level + 1 : 1, p?.code_plain || '');
  if (!r.configured) throw new WlError('Kredensial SATUSEHAT belum dikonfigurasi di server (SATUSEHAT_CLIENT_ID/SECRET). Gunakan impor CSV data resmi Kemendagri.', 409);
  if (!r.items.length) return { inserted: 0, updated: 0 };
  return upsertRegions(user, r.items.map(x => ({ code: x.code, name: x.name })), 'SATUSEHAT');
}

/* ================= MSI / Fasilitas Kesehatan ================= */
export async function facilities({ q: s = '', kind = '' } = {}) {
  const t = txt(s, 60);
  return q(`SELECT f.*, r.name AS region_name, rp.name AS province_name FROM mdi.facility f LEFT JOIN mdi.region r ON r.code = f.region_code LEFT JOIN mdi.region rp ON rp.code = left(f.region_code, 2)
    WHERE ($1 = '' OR f.name ILIKE $2 OR f.kode_kemenkes ILIKE $2 OR f.kode_bpjs ILIKE $2) AND ($3 = '' OR f.kind = $3) ORDER BY f.is_self DESC, f.name LIMIT 1000`, [t, `%${t}%`, txt(kind, 12)]);
}
const FAC_KIND = ['RS', 'PUSKESMAS', 'KLINIK', 'PRAKTIK', 'LAB', 'APOTEK', 'UTD', 'LAINNYA'];
function cleanFacility(b) {
  const name = txt(b.name ?? b.nama, 200); if (!name) throw new WlError('Nama fasilitas wajib diisi.');
  const kind = txt(b.kind ?? b.jenis, 12).toUpperCase() || 'RS'; if (!FAC_KIND.includes(kind)) throw new WlError(`${name}: jenis faskes harus ${FAC_KIND.join('/')}.`);
  const kk = txt(b.kode_kemenkes, 20) || null, kb = txt(b.kode_bpjs, 20) || null;
  if (kk && !/^[0-9A-Za-z.-]{4,20}$/.test(kk)) throw new WlError(`${name}: kode Kemenkes tidak valid.`);
  if (kb && !/^[0-9A-Za-z]{4,20}$/.test(kb)) throw new WlError(`${name}: kode faskes BPJS (PPK) tidak valid.`);
  const region = txt(b.region_code ?? b.kode_wilayah, 20); const rc = region ? (region.includes('.') ? region : dotted(region)) : null;
  const email = txt(b.email, 120) || null; if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new WlError(`${name}: email tidak valid.`);
  return { name, kind, kode_kemenkes: kk, kode_bpjs: kb, rs_class: txt(b.rs_class ?? b.kelas, 12) || null, ownership: txt(b.ownership ?? b.kepemilikan, 40), accreditation: txt(b.accreditation ?? b.akreditasi, 40),
    address: txt(b.address ?? b.alamat, 500), region_code: rc, postal_code: txt(b.postal_code ?? b.kode_pos, 10) || null, phone: txt(b.phone ?? b.telepon, 40) || null, email,
    satusehat_org_id: txt(b.satusehat_org_id, 80) || null, referral_target: b.referral_target === undefined ? true : !!b.referral_target && String(b.referral_target) !== 'false', is_active: b.is_active !== false && String(b.is_active) !== 'false' };
}
async function checkRegion(code) { if (code && !(await one(`SELECT 1 FROM mdi.region WHERE code = $1`, [code]))) throw new WlError(`Kode wilayah ${code} belum ada di Master Wilayah.`); }
export async function saveFacility(user, b) {
  const f = cleanFacility(b); await checkRegion(f.region_code);
  const cols = Object.keys(f);
  try {
    let id = b.id;
    if (id) await q(`UPDATE mdi.facility SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_by = $${cols.length + 2}, updated_at = now() WHERE id = $1`, [id, ...cols.map(c => f[c]), user.id]);
    else id = (await one(`INSERT INTO mdi.facility (${cols.join(', ')}, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}) RETURNING id`, [...cols.map(c => f[c]), user.id])).id;
    await tx([chg('facility', id, user.id, b.id ? 'UPDATE' : 'CREATE', { name: f.name })]);
    // Organization ID RS sendiri dipakai sebagai root organisasi
    if (b.is_self_root && f.satusehat_org_id) await q(`UPDATE mdi.organization SET satusehat_id = $1, sync_status = 'synced' WHERE code = 'RS'`, [f.satusehat_org_id]);
    return { ok: true, id };
  } catch (e) { if (e.code === '23505' || /uq_mdi_facility/.test(e.message)) throw new WlError('Kode Kemenkes/BPJS sudah dipakai fasilitas lain.', 409); throw e; }
}
export async function importFacilities(user, b) {
  const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 20000).map(cleanFacility);
  if (!rows.length) throw new WlError('Tidak ada baris untuk diimpor.');
  const regs = [...new Set(rows.map(r => r.region_code).filter(Boolean))];
  const ok = new Set((await q(`SELECT code FROM mdi.region WHERE code = ANY($1)`, [regs])).map(x => x.code));
  for (const r of rows) if (r.region_code && !ok.has(r.region_code)) r.region_code = null; // wilayah yang belum ada dikosongkan, tidak menggagalkan impor
  const res = await q(`INSERT INTO mdi.facility (name, kind, kode_kemenkes, kode_bpjs, rs_class, ownership, accreditation, address, region_code, postal_code, phone, email, satusehat_org_id, referral_target, is_active, source, updated_by)
    SELECT x.name, x.kind, x.kode_kemenkes, x.kode_bpjs, x.rs_class, x.ownership, x.accreditation, x.address, x.region_code, x.postal_code, x.phone, x.email, x.satusehat_org_id, x.referral_target, x.is_active, $2, $3
    FROM jsonb_to_recordset($1::jsonb) AS x(name text, kind text, kode_kemenkes text, kode_bpjs text, rs_class text, ownership text, accreditation text, address text, region_code text, postal_code text,
      phone text, email text, satusehat_org_id text, referral_target boolean, is_active boolean)
    ON CONFLICT (kode_kemenkes) WHERE kode_kemenkes IS NOT NULL DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind, kode_bpjs = COALESCE(EXCLUDED.kode_bpjs, mdi.facility.kode_bpjs),
      rs_class = EXCLUDED.rs_class, ownership = EXCLUDED.ownership, accreditation = EXCLUDED.accreditation, address = EXCLUDED.address, region_code = COALESCE(EXCLUDED.region_code, mdi.facility.region_code),
      phone = EXCLUDED.phone, email = EXCLUDED.email, satusehat_org_id = COALESCE(EXCLUDED.satusehat_org_id, mdi.facility.satusehat_org_id), source = EXCLUDED.source, updated_at = now()
    RETURNING (xmax = 0) AS inserted`, [JSON.stringify(rows), ['KEMENKES', 'BPJS', 'RS'].includes(b.source) ? b.source : 'KEMENKES', user.id])
    .catch(e => { if (/uq_mdi_facility_bpjs/.test(e.message)) throw new WlError('Ada kode BPJS ganda dengan data yang sudah ada.', 409); throw e; });
  await tx([chg('facility', null, user.id, 'IMPORT', { rows: rows.length })]);
  return { inserted: res.filter(x => x.inserted).length, updated: res.filter(x => !x.inserted).length };
}

/* ================= Organisasi ================= */
export async function organizations() {
  return q(`SELECT o.*, u.kode AS unit_kode, f.name AS facility_name, (SELECT count(*)::int FROM mdi.practitioner p WHERE p.organization_id = o.id) AS practitioners
    FROM mdi.organization o LEFT JOIN units u ON u.id = o.unit_id LEFT JOIN mdi.facility f ON f.id = o.facility_id ORDER BY o.org_type = 'prov' DESC, o.name`);
}
export async function saveOrganization(user, b) {
  const code = txt(b.code, 60).toUpperCase().replace(/\s+/g, '-'), name = txt(b.name, 200);
  if (!code || !name) throw new WlError('Kode dan nama organisasi wajib diisi.');
  const type = ['prov', 'dept', 'team', 'other'].includes(b.org_type) ? b.org_type : 'dept';
  if (type !== 'prov' && !b.parent_id) throw new WlError('Sub-organisasi wajib memiliki induk (partOf).');
  if (b.id && b.parent_id === b.id) throw new WlError('Induk tidak boleh dirinya sendiri.');
  if (b.id && b.parent_id) { // cegah siklus
    const cyc = await one(`WITH RECURSIVE up AS (SELECT id, parent_id FROM mdi.organization WHERE id = $1 UNION ALL SELECT o.id, o.parent_id FROM mdi.organization o JOIN up ON o.id = up.parent_id) SELECT 1 FROM up WHERE id = $2`, [b.parent_id, b.id]);
    if (cyc) throw new WlError('Induk yang dipilih adalah turunan organisasi ini (siklus).');
  }
  const vals = [code, name, type, b.parent_id || null, b.unit_id ? Number(b.unit_id) : null, txt(b.phone, 40) || null, txt(b.email, 120) || null, txt(b.satusehat_id, 80) || null, b.is_active !== false, user.id];
  try {
    const id = b.id ? (await q(`UPDATE mdi.organization SET code=$2, name=$3, org_type=$4, parent_id=$5, unit_id=$6, phone=$7, email=$8, satusehat_id=$9, is_active=$10, updated_by=$11,
        sync_status = CASE WHEN $9::text IS NOT NULL THEN 'synced' ELSE sync_status END, updated_at=now() WHERE id=$1 RETURNING id`, [b.id, ...vals]))[0]?.id
      : (await one(`INSERT INTO mdi.organization (code, name, org_type, parent_id, unit_id, phone, email, satusehat_id, is_active, updated_by, sync_status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, CASE WHEN $8::text IS NOT NULL THEN 'synced' ELSE 'local' END) RETURNING id`, vals)).id;
    await tx([chg('organization', id, user.id, b.id ? 'UPDATE' : 'CREATE', { code })]);
    return { ok: true, id };
  } catch (e) { if (e.code === '23505' || /unique|uq_mdi_org/.test(e.message)) throw new WlError('Kode organisasi atau unit sudah terpakai.', 409); throw e; }
}
/* Antrekan registrasi Organization ke SATUSEHAT (POST; partOf = induk yang sudah punya ID). Worker integrasi yang mengirim. */
export async function queueOrganizations(user, ids) {
  const cfg = ssConfig();
  const rows = await q(`SELECT o.*, p.satusehat_id AS parent_ss FROM mdi.organization o LEFT JOIN mdi.organization p ON p.id = o.parent_id
    WHERE o.id = ANY($1::uuid[]) AND o.satusehat_id IS NULL AND o.is_active`, [ids]);
  const qs = []; const skipped = [];
  for (const o of rows) {
    const partOf = o.org_type === 'prov' ? null : (o.parent_ss || (o.parent_id ? null : cfg.orgId));
    if (o.org_type !== 'prov' && !partOf) { skipped.push(o.code); continue; }
    const payload = { resourceType: 'Organization', active: true, identifier: [{ use: 'official', system: `http://sys-ids.kemkes.go.id/organization/${cfg.orgId || '{ORG_ID}'}`, value: o.code }],
      type: [{ coding: [{ system: ORG_TYPE_SYS, code: o.org_type, display: { prov: 'Healthcare Provider', dept: 'Hospital Department', team: 'Organizational team', other: 'Other' }[o.org_type] }] }],
      name: o.name, telecom: [o.phone && { system: 'phone', value: o.phone, use: 'work' }, o.email && { system: 'email', value: o.email, use: 'work' }].filter(Boolean), ...(partOf ? { partOf: { reference: `Organization/${partOf}` } } : {}) };
    qs.push([`INSERT INTO integ.satusehat_integration_log (resource_type, local_resource_type, local_resource_id, operation, endpoint_code, idempotency_key, request_payload_redacted)
      VALUES ('Organization','organization',$1,'POST','Organization',$2,$3) ON CONFLICT (idempotency_key) DO NOTHING`, [o.id, `organization:${o.id}:POST`, JSON.stringify(payload)]]);
    qs.push([`UPDATE mdi.organization SET sync_status = 'queued' WHERE id = $1`, [o.id]]);
  }
  if (qs.length) await tx([...qs, chg('organization', null, user.id, 'QUEUE_SATUSEHAT', { count: qs.length / 2 })]);
  return { queued: qs.length / 2, skipped };
}
/* Ambil sub-organisasi yang sudah terdaftar di SATUSEHAT (partof = Organization ID RS) dan cocokkan berdasarkan identifier/kode */
export async function pullOrganizations(user) {
  const cfg = ssConfig();
  if (!cfg.orgId) throw new WlError('SATUSEHAT_ORG_ID belum diset di server.', 409);
  const r = await ssFhirGet(`/Organization?partof=${encodeURIComponent(cfg.orgId)}`);
  if (!r.configured) throw new WlError('Kredensial SATUSEHAT belum dikonfigurasi di server.', 409);
  if (r.status !== 200) throw new WlError(`SATUSEHAT menolak permintaan (HTTP ${r.status}).`, 502);
  let matched = 0;
  for (const e of r.body?.entry || []) {
    const res = e.resource; const code = res?.identifier?.find(i => String(i.system || '').includes('/organization/'))?.value;
    if (!res?.id || !code) continue;
    const u = await q(`UPDATE mdi.organization SET satusehat_id = $2, sync_status = 'synced', updated_at = now() WHERE upper(code) = upper($1) AND (satusehat_id IS NULL OR satusehat_id = $2) RETURNING id`, [code, res.id]);
    matched += u.length;
  }
  await q(`UPDATE mdi.organization SET satusehat_id = $1, sync_status = 'synced' WHERE code = 'RS' AND satusehat_id IS NULL`, [cfg.orgId]);
  await tx([chg('organization', null, user.id, 'PULL_SATUSEHAT', { total: r.body?.total ?? null, matched })]);
  return { total: (r.body?.entry || []).length, matched };
}

/* ================= Tenaga Kesehatan (Practitioner) ================= */
export async function practitioners({ q: s = '', profession = '', ihs = '', sip = '' } = {}) {
  const t = txt(s, 60);
  return q(`SELECT p.id, p.user_id, p.name, p.nik_masked, p.gender, p.birth_date, p.profession, p.specialty, p.str_number, p.str_valid_until, p.str_lifetime, p.sip_number, p.sip_valid_until,
      p.ihs_number, p.ihs_status, p.ihs_checked_at, p.ihs_message, p.organization_id, o.name AS organization_name, p.is_active, p.updated_at, u.username, u.nip,
      CASE WHEN p.sip_valid_until IS NULL THEN NULL ELSE p.sip_valid_until - (now() AT TIME ZONE 'Asia/Jakarta')::date END AS sip_days
    FROM mdi.practitioner p LEFT JOIN users u ON u.id = p.user_id LEFT JOIN mdi.organization o ON o.id = p.organization_id
    WHERE ($1 = '' OR p.name ILIKE $2 OR p.str_number ILIKE $2 OR p.sip_number ILIKE $2 OR p.ihs_number ILIKE $2 OR u.nip ILIKE $2 OR ($3 <> '' AND p.nik_token = $3))
      AND ($4 = '' OR p.profession = $4) AND ($5 = '' OR p.ihs_status = $5)
      AND ($6 = '' OR ($6 = 'expired' AND p.sip_valid_until < (now() AT TIME ZONE 'Asia/Jakarta')::date) OR ($6 = '90' AND p.sip_valid_until BETWEEN (now() AT TIME ZONE 'Asia/Jakarta')::date AND (now() AT TIME ZONE 'Asia/Jakarta')::date + 90) OR ($6 = 'none' AND p.sip_number IS NULL))
    ORDER BY p.is_active DESC, p.name LIMIT 2000`, [t, `%${t}%`, /^\d{16}$/.test(t) && piiUsable() ? token('NIK', t) : '', txt(profession, 30), txt(ihs, 12), txt(sip, 8)]);
}
export async function practitionerStats() {
  return one(`SELECT count(*) FILTER (WHERE is_active)::int AS total, count(*) FILTER (WHERE is_active AND ihs_status = 'found')::int AS ihs,
    count(*) FILTER (WHERE is_active AND nik_token IS NULL)::int AS no_nik, count(*) FILTER (WHERE is_active AND sip_valid_until < (now() AT TIME ZONE 'Asia/Jakarta')::date)::int AS sip_expired,
    count(*) FILTER (WHERE is_active AND sip_valid_until BETWEEN (now() AT TIME ZONE 'Asia/Jakarta')::date AND (now() AT TIME ZONE 'Asia/Jakarta')::date + 90)::int AS sip_90 FROM mdi.practitioner`);
}
const maskNik = n => `${n.slice(0, 4)}********${n.slice(-4)}`;
function nikValid(n) { // 16 digit; digit 1-6 kode wilayah, 7-12 tgl lahir (perempuan +40)
  if (!/^\d{16}$/.test(n)) return false;
  const d = Number(n.slice(6, 8)), m = Number(n.slice(8, 10));
  return ((d >= 1 && d <= 31) || (d >= 41 && d <= 71)) && m >= 1 && m <= 12;
}
export async function savePractitioner(user, b) {
  const name = txt(b.name, 200); if (!name) throw new WlError('Nama tenaga kesehatan wajib diisi.');
  if (!PROFESSIONS[b.profession]) throw new WlError('Pilih profesi.');
  const nik = txt(b.nik, 16);
  let nikCols = {};
  if (nik) {
    if (!nikValid(nik)) throw new WlError('NIK tidak valid (16 digit sesuai format Dukcapil).');
    if (!piiUsable()) throw new WlError('Kunci enkripsi PII belum dikonfigurasi di server; NIK tidak dapat disimpan.', 409);
    const tk = token('NIK', nik);
    const dup = await one(`SELECT name FROM mdi.practitioner WHERE nik_token = $1 AND id IS DISTINCT FROM $2::uuid`, [tk, b.id || null]);
    if (dup) throw new WlError(`NIK sudah terdaftar atas nama ${dup.name}.`, 409);
    nikCols = { nik_enc: encrypt(nik), nik_token: tk, nik_masked: maskNik(nik), ihs_status: 'pending', ihs_number: null };
  }
  const f = { name, gender: ['L', 'P'].includes(b.gender) ? b.gender : null, birth_date: date(b.birth_date), profession: b.profession, specialty: txt(b.specialty, 120),
    str_number: txt(b.str_number, 60) || null, str_valid_until: date(b.str_valid_until), str_lifetime: b.str_lifetime !== false, sip_number: txt(b.sip_number, 80) || null,
    sip_valid_until: date(b.sip_valid_until), organization_id: b.organization_id || null, is_active: b.is_active !== false, ...nikCols };
  if (f.sip_number && !f.sip_valid_until) throw new WlError('Isi masa berlaku SIP (SIP berlaku 5 tahun).');
  const cols = Object.keys(f);
  const id = b.id ? (await q(`UPDATE mdi.practitioner SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_by = $${cols.length + 2}, updated_at = now() WHERE id = $1 RETURNING id`, [b.id, ...cols.map(c => f[c]), user.id]))[0]?.id
    : (await one(`INSERT INTO mdi.practitioner (${cols.join(', ')}, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}) RETURNING id`, [...cols.map(c => f[c]), user.id])).id;
  if (!id) throw new WlError('Data tidak ditemukan.', 404);
  await tx([chg('practitioner', id, user.id, b.id ? 'UPDATE' : 'CREATE', { nik_changed: !!nik })]);
  return { ok: true, id };
}
/* Cari Nomor IHS praktisi di SATUSEHAT berdasarkan NIK (Practitioner?identifier=nik|...) */
export async function lookupIhs(user, ids) {
  if (!ssCredentialed()) throw new WlError('Kredensial SATUSEHAT belum dikonfigurasi di server (SATUSEHAT_CLIENT_ID/SECRET).', 409);
  const rows = await q(`SELECT id, nik_enc FROM mdi.practitioner WHERE id = ANY($1::uuid[]) LIMIT 50`, [ids]);
  const out = { found: 0, not_found: 0, error: 0, no_nik: 0 };
  for (const p of rows) {
    if (!p.nik_enc) { await q(`UPDATE mdi.practitioner SET ihs_status = 'no_nik', ihs_checked_at = now(), ihs_message = 'NIK belum diisi' WHERE id = $1`, [p.id]); out.no_nik++; continue; }
    try {
      const r = await ssFhirGet(`/Practitioner?identifier=${encodeURIComponent(`${NIK_SYS}|${decrypt(p.nik_enc)}`)}`);
      if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
      const ent = r.body?.entry || [];
      const st = ent.length === 1 ? 'found' : ent.length ? 'multiple' : 'not_found';
      await q(`UPDATE mdi.practitioner SET ihs_status = $2, ihs_number = $3, ihs_checked_at = now(), ihs_message = $4 WHERE id = $1`,
        [p.id, st, st === 'found' ? ent[0].resource?.id : null, st === 'not_found' ? 'NIK belum terdaftar di SATUSEHAT/SISDMK — pastikan nakes terdaftar' : st === 'multiple' ? 'Lebih dari satu hasil; verifikasi manual' : null]);
      out[st === 'found' ? 'found' : st === 'not_found' ? 'not_found' : 'error']++;
    } catch (e) {
      await q(`UPDATE mdi.practitioner SET ihs_status = 'error', ihs_checked_at = now(), ihs_message = $2 WHERE id = $1`, [p.id, String(e.message).slice(0, 200)]); out.error++;
    }
  }
  await tx([chg('practitioner', null, user.id, 'IHS_LOOKUP', out)]);
  return out;
}
export async function setIhsManual(user, id, ihs) {
  const v = txt(ihs, 40); if (!/^[0-9A-Za-z-]{6,40}$/.test(v)) throw new WlError('Nomor IHS tidak valid.');
  await tx([[`UPDATE mdi.practitioner SET ihs_number = $2, ihs_status = 'found', ihs_checked_at = now(), ihs_message = 'Diisi manual' WHERE id = $1`, [id, v]], chg('practitioner', id, user.id, 'IHS_MANUAL', null)]);
  return { ok: true };
}
export const orgOptions = () => q(`SELECT id, code, name, org_type FROM mdi.organization WHERE is_active ORDER BY org_type = 'prov' DESC, name`);
export const unitOptions = () => q(`SELECT id, kode, nama, instalasi FROM units WHERE is_active ORDER BY instalasi, nama`);
export { WlError, LEVEL };
