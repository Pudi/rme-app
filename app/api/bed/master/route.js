import { bedRoute, json, err } from '@/lib/rwm-http';
import { q, one, tx } from '@/lib/db';
import { auditQ, CAPABILITY, CARE_TYPE, CLASS_RANK, MENU } from '@/lib/rwm';
import { ssConfig } from '@/lib/satusehat';

/* Master Lokasi (blueprint: Location Master): Gedung → Lantai → Ruangan → Kamar → Bed
   = SATUSEHAT Location physicalType bu → lvl → wa → ro → bd (partOf berjenjang, managingOrganization = unit pengelola ruangan).
   Tidak ada hard delete — nonaktifkan; bed terisi/reservasi tidak dapat dinonaktifkan. */
const txt = (v, n = 120) => String(v ?? '').trim().slice(0, n);
const code = v => txt(v, 20).toUpperCase().replace(/\s+/g, '-');
const pad = (n, w = 2) => String(n).padStart(w, '0');
// ID Location SATUSEHAT (UUID dari server SATUSEHAT) — diisi setelah Location terdaftar
const ssid = v => txt(v, 80).replace(/[^A-Za-z0-9-]/g, '') || null;
const unitId = v => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
const WARD_PREFIX = { inpatient: 'RI', icu: 'ICU', hcu: 'HCU', nicu: 'NICU', picu: 'PICU', isolation: 'ISO', maternity: 'KBD', perinatology: 'PERI', igd: 'IGD', observation: 'OBS' };

const maxNum = (codes, re) => Math.max(0, ...codes.map(c => Number((re.exec(c) || [])[1])).filter(Number.isFinite));

/* Kode otomatis: Gedung GD-01 · Ruangan <jenis>-01 (RI-01, ICU-01, IGD-01) · Kamar <lantai><urut> (201, 202) · Bed A, B, C */
async function nextCode(type, parent, careType) {
  if (type === 'building') return `GD-${pad(maxNum((await q('SELECT code FROM rwm.building')).map(r => r.code), /^GD-(\d+)$/) + 1)}`;
  if (type === 'floor') return String(maxNum((await q('SELECT level::text AS code FROM rwm.floor WHERE building_id = $1', [parent])).map(r => r.code), /^(-?\d+)$/) + 1);
  if (type === 'ward') { const pf = WARD_PREFIX[careType] || 'RU'; return `${pf}-${pad(maxNum((await q('SELECT code FROM rwm.ward WHERE code LIKE $1', [`${pf}-%`])).map(r => r.code), new RegExp(`^${pf}-(\\d+)$`)) + 1)}`; }
  if (type === 'room') {
    const w = await one('SELECT f.level FROM rwm.ward w JOIN rwm.floor f USING (floor_id) WHERE w.ward_id = $1', [parent]);
    const base = Math.max(0, Number(w?.level) || 0) * 100;
    const nums = (await q(`SELECT r.code FROM rwm.room r JOIN rwm.ward w USING (ward_id) WHERE w.floor_id = (SELECT floor_id FROM rwm.ward WHERE ward_id = $1)`, [parent])).map(r => r.code);
    return String(Math.max(base, maxNum(nums, /^(\d+)$/)) + 1);
  }
  if (type === 'bed') {
    const used = new Set((await q('SELECT code FROM rwm.bed WHERE room_id = $1', [parent])).map(r => r.code));
    for (let i = 0; i < 26; i++) { const c = String.fromCharCode(65 + i); if (!used.has(c)) return c; }
    let n = 1; while (used.has(String(n))) n++; return String(n);
  }
  return '';
}
const dupMsg = e => e?.code === '23505' ? (/floor/.test(e.constraint || e.message) ? 'Nomor lantai sudah dipakai di gedung ini.' : 'Kode sudah dipakai. Gunakan kode lain atau kosongkan agar dibuat otomatis.') : null;

export const GET = bedRoute(async req => {
  const sp = new URL(req.url).searchParams;
  if (sp.get('next')) return json({ code: await nextCode(sp.get('next'), sp.get('parent'), sp.get('care_type')) });
  if (sp.get('meta')) { const c = ssConfig(); return json({ org_id: c.orgId || null, env: c.env || null, configured: !!c.configured }); }
  const [b, f, w, r, beds] = await Promise.all([
    q('SELECT * FROM rwm.building ORDER BY sort_order, code'), q('SELECT * FROM rwm.floor ORDER BY level'),
    q(`SELECT w.*, u.nama AS verified_by_nama, un.nama AS unit_nama, un.kode AS unit_kode, o.satusehat_id AS org_satusehat_id FROM rwm.ward w LEFT JOIN users u ON u.id = w.verified_by
      LEFT JOIN units un ON un.id = w.unit_id LEFT JOIN mdi.organization o ON o.unit_id = w.unit_id ORDER BY w.name`),
    q('SELECT * FROM rwm.room ORDER BY sort_order, code'), q('SELECT bed_id, room_id, code, label, status, capabilities, is_operational, sort_order, satusehat_id FROM rwm.bed ORDER BY sort_order, code'),
  ]);
  return json(b.map(x => ({ ...x, floors: f.filter(y => y.building_id === x.building_id).map(y => ({ ...y, wards: w.filter(z => z.floor_id === y.floor_id)
    .map(z => ({ ...z, rooms: r.filter(k => k.ward_id === z.ward_id).map(k => ({ ...k, beds: beds.filter(m => m.room_id === k.room_id) })) })) })) })));
}, [MENU.master, MENU.denah]);

export const POST = bedRoute(async (req, ctx) => { try { return await createEntity(req, ctx); } catch (e) { const m = dupMsg(e); if (m) return err(m, 409); throw e; } }, [MENU.master]);

async function createEntity(req, { user }) {
  const b = await req.json();
  if (['building', 'ward', 'room', 'bed'].includes(b.type) && !code(b.code)) b.code = await nextCode(b.type, b.type === 'room' ? b.ward_id : b.room_id, b.care_type);
  if (b.type === 'floor' && (b.level === '' || b.level == null)) b.level = await nextCode('floor', b.building_id);
  const caps = (Array.isArray(b.capabilities) ? b.capabilities : []).filter(c => CAPABILITY[c]);
  const cls = CLASS_RANK[b.class_code] != null ? b.class_code : null;
  let id;
  switch (b.type) {
    case 'building':
      if (txt(b.name).length < 2) return err('Nama gedung wajib diisi.');
      id = (await one(`INSERT INTO rwm.building (code, name, description, sort_order, satusehat_id) VALUES ($1,$2,$3,$4,$5) RETURNING building_id AS id`, [code(b.code), txt(b.name), txt(b.description, 500), Number(b.sort_order) || 0, ssid(b.satusehat_id)])).id; break;
    case 'floor':
      if (!Number.isInteger(Number(b.level))) return err('Nomor lantai wajib angka.');
      id = (await one(`INSERT INTO rwm.floor (building_id, level, name, satusehat_id) VALUES ($1,$2,$3,$4) RETURNING floor_id AS id`, [b.building_id, Number(b.level), txt(b.name) || `Lantai ${b.level}`, ssid(b.satusehat_id)])).id; break;
    case 'ward':
      if (txt(b.name).length < 2) return err('Nama ruangan wajib diisi.');
      if (!CARE_TYPE[b.care_type]) return err('Pilih jenis perawatan.');
      id = (await one(`INSERT INTO rwm.ward (floor_id, code, name, care_type, class_code, gender_policy, esi_zone, notes, unit_id, satusehat_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ward_id AS id`,
        [b.floor_id, code(b.code), txt(b.name), b.care_type, cls || 'NONE', ['male', 'female'].includes(b.gender_policy) ? b.gender_policy : 'mixed', b.care_type === 'igd' ? txt(b.esi_zone, 40) || null : null, txt(b.notes, 500), unitId(b.unit_id), ssid(b.satusehat_id)])).id; break;
    case 'room':
      if (!code(b.code)) return err('Kode kamar wajib diisi.');
      id = (await one(`INSERT INTO rwm.room (ward_id, code, name, class_code, isolation, negative_pressure, gender_policy, satusehat_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING room_id AS id`,
        [b.ward_id, code(b.code), txt(b.name, 80), cls, ['contact', 'droplet', 'airborne'].includes(b.isolation) ? b.isolation : 'none', !!b.negative_pressure, ['male', 'female', 'mixed'].includes(b.gender_policy) ? b.gender_policy : null, ssid(b.satusehat_id)])).id; break;
    case 'bed': {
      const room = await one('SELECT code FROM rwm.room WHERE room_id = $1', [b.room_id]);
      if (!room || !code(b.code)) return err('Kamar & kode bed wajib diisi.');
      id = (await one(`INSERT INTO rwm.bed (room_id, code, label, capabilities, satusehat_id) VALUES ($1,$2,$3,$4,$5) RETURNING bed_id AS id`, [b.room_id, code(b.code), txt(b.label, 40) || `${room.code}-${code(b.code)}`, caps, ssid(b.satusehat_id)])).id; break;
    }
    case 'generate': {
      // Generator: kamar nomor [from..to] × bed per kamar (A, B, … atau 1, 2, …)
      const from = Number(b.room_from); const to = Number(b.room_to); const per = Number(b.beds_per_room);
      if (!(from > 0 && to >= from && to - from < 100 && per >= 1 && per <= 12)) return err('Rentang kamar maksimal 100 dan 1–12 bed per kamar.');
      const exist = new Set((await q('SELECT code FROM rwm.room WHERE ward_id = $1', [b.ward_id])).map(r => r.code));
      const qs = []; let nRooms = 0;
      for (let n = from; n <= to; n++) {
        const rc = `${txt(b.prefix, 6).toUpperCase()}${n}`; if (exist.has(rc)) continue;
        const [{ id: rid }] = await q(`SELECT gen_random_uuid() AS id`);
        qs.push([`INSERT INTO rwm.room (room_id, ward_id, code, class_code, isolation, negative_pressure, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [rid, b.ward_id, rc, cls, ['contact', 'droplet', 'airborne'].includes(b.isolation) ? b.isolation : 'none', b.isolation === 'airborne', n]]);
        for (let i = 0; i < per; i++) { const bc = b.bed_style === 'number' ? String(i + 1) : String.fromCharCode(65 + i); qs.push([`INSERT INTO rwm.bed (room_id, code, label, capabilities, sort_order) VALUES ($1,$2,$3,$4,$5)`, [rid, bc, `${rc}-${bc}`, caps, i]]); }
        nRooms++;
      }
      if (!qs.length) return err('Semua nomor kamar pada rentang tersebut sudah ada.');
      qs.push(auditQ(user.id, 'MASTER_GENERATE', 'ward', b.ward_id, { detail: { from, to, per, rooms: nRooms } }));
      await tx(qs);
      return json({ ok: true, rooms: nRooms, beds: nRooms * per });
    }
    default: return err('Jenis data tidak dikenal.');
  }
  const [as, ap] = auditQ(user.id, 'MASTER_CREATE', b.type, id, { detail: { code: b.code, name: b.name } });
  await q(as, ap);
  return json({ ok: true, id, code: code(b.code) || undefined });
}

export const PUT = bedRoute(async (req, ctx) => { try { return await updateEntity(req, ctx); } catch (e) { const m = dupMsg(e); if (m) return err(m, 409); throw e; } }, [MENU.master]);

async function updateEntity(req, { user }) {
  const b = await req.json();
  const cls = CLASS_RANK[b.class_code] != null ? b.class_code : null;
  const newCode = code(b.code);
  switch (b.type) {
    case 'building':
      if (txt(b.name).length < 2 || !newCode) return err('Kode dan nama gedung wajib diisi.');
      await q(`UPDATE rwm.building SET code = $2, name = $3, description = $4, sort_order = $5, is_active = $6, satusehat_id = $7 WHERE building_id = $1`, [b.id, newCode, txt(b.name), txt(b.description, 500), Number(b.sort_order) || 0, b.is_active !== false, ssid(b.satusehat_id)]); break;
    case 'floor':
      if (!Number.isInteger(Number(b.level)) || b.level === '') return err('Nomor lantai wajib angka.');
      await q(`UPDATE rwm.floor SET level = $2, name = $3, is_active = $4, satusehat_id = $5 WHERE floor_id = $1`, [b.id, Number(b.level), txt(b.name) || `Lantai ${b.level}`, b.is_active !== false, ssid(b.satusehat_id)]); break;
    case 'ward': {
      if (b.verify) { await q(`UPDATE rwm.ward SET verified_at = now(), verified_by = $2 WHERE ward_id = $1`, [b.id, user.id]); break; }
      if (txt(b.name).length < 2 || !newCode) return err('Kode dan nama ruangan wajib diisi.');
      const care = CARE_TYPE[b.care_type] ? b.care_type : 'inpatient'; const gp = ['male', 'female'].includes(b.gender_policy) ? b.gender_policy : 'mixed';
      // Verifikasi fisik direset hanya bila atribut klinis berubah (jenis, kelas, gender)
      await q(`UPDATE rwm.ward SET code = $2, name = $3, care_type = $4::varchar, class_code = $5::varchar, gender_policy = $6::varchar, esi_zone = $7, notes = $8, is_active = $9, unit_id = $10, satusehat_id = $11,
          verified_at = CASE WHEN care_type IS DISTINCT FROM $4::varchar OR class_code IS DISTINCT FROM $5::varchar OR gender_policy IS DISTINCT FROM $6::varchar THEN NULL ELSE verified_at END,
          verified_by = CASE WHEN care_type IS DISTINCT FROM $4::varchar OR class_code IS DISTINCT FROM $5::varchar OR gender_policy IS DISTINCT FROM $6::varchar THEN NULL ELSE verified_by END WHERE ward_id = $1`,
        [b.id, newCode, txt(b.name), care, cls || 'NONE', gp, care === 'igd' ? txt(b.esi_zone, 40) || null : null, txt(b.notes, 500), b.is_active !== false, unitId(b.unit_id), ssid(b.satusehat_id)]); break;
    }
    case 'room': {
      if (!newCode) return err('Kode kamar wajib diisi.');
      const old = await one('SELECT code FROM rwm.room WHERE room_id = $1', [b.id]);
      if (!old) return err('Kamar tidak ditemukan.', 404);
      await tx([
        [`UPDATE rwm.room SET code = $2, name = $3, class_code = $4, isolation = $5, negative_pressure = $6, gender_policy = $7, is_active = $8, satusehat_id = $9 WHERE room_id = $1`,
          [b.id, newCode, txt(b.name, 80), cls, ['contact', 'droplet', 'airborne'].includes(b.isolation) ? b.isolation : 'none', b.isolation === 'airborne', ['male', 'female', 'mixed'].includes(b.gender_policy) ? b.gender_policy : null, b.is_active !== false, ssid(b.satusehat_id)]],
        // label bed bawaan "<kamar>-<bed>" ikut berganti
        [`UPDATE rwm.bed SET label = $2 || '-' || code WHERE room_id = $1 AND label = $3 || '-' || code`, [b.id, newCode, old.code]],
      ]); break;
    }
    case 'bed': {
      const cur = await one('SELECT b.status, b.code, b.label, r.code AS room_code FROM rwm.bed b JOIN rwm.room r USING (room_id) WHERE b.bed_id = $1', [b.id]);
      if (!cur) return err('Bed tidak ditemukan.', 404);
      if (!newCode) return err('Kode bed wajib diisi.');
      if (b.is_operational === false && ['occupied', 'reserved'].includes(cur.status)) return err('Bed sedang terisi/direservasi; tidak dapat dinonaktifkan.', 409);
      let label = txt(b.label, 40);
      if (!label || (label === cur.label && cur.label === `${cur.room_code}-${cur.code}`)) label = `${cur.room_code}-${newCode}`;
      await q(`UPDATE rwm.bed SET code = $2, label = $3, capabilities = $4, is_operational = $5, satusehat_id = $6 WHERE bed_id = $1`, [b.id, newCode, label, (b.capabilities || []).filter(c => CAPABILITY[c]), b.is_operational !== false, ssid(b.satusehat_id)]); break;
    }
    default: return err('Jenis data tidak dikenal.');
  }
  const [s, p] = auditQ(user.id, b.verify ? 'WARD_VERIFY' : 'MASTER_UPDATE', b.type, b.id, { detail: { code: newCode || undefined, name: b.name } });
  await q(s, p);
  return json({ ok: true });
}

/* Hapus permanen (khusus data uji/duplikat): hanya bila lokasi BELUM PERNAH dipakai pasien
   (tidak ada penempatan, reservasi, maupun transfer) dan tidak dipakai Daftar Ruang. Selain itu → nonaktifkan.
   Riwayat teknis bed (status, cleaning, maintenance) ikut terhapus; keanggotaan unit kerja ruangan diakhiri. */
const SCOPE = {
  building: { label: 'Gedung', ward: `SELECT w.ward_id FROM rwm.ward w JOIN rwm.floor f USING (floor_id) WHERE f.building_id = $1`, row: 'SELECT code, name FROM rwm.building WHERE building_id = $1' },
  floor: { label: 'Lantai', ward: `SELECT ward_id FROM rwm.ward WHERE floor_id = $1`, row: `SELECT level::text AS code, name FROM rwm.floor WHERE floor_id = $1` },
  ward: { label: 'Ruangan', ward: `SELECT ward_id FROM rwm.ward WHERE ward_id = $1`, row: 'SELECT code, name FROM rwm.ward WHERE ward_id = $1' },
  room: { label: 'Kamar', ward: null, row: 'SELECT code, name FROM rwm.room WHERE room_id = $1' },
  bed: { label: 'Bed', ward: null, row: 'SELECT code, label AS name FROM rwm.bed WHERE bed_id = $1' },
};
export const DELETE = bedRoute(async (req, { user }) => {
  const b = await req.json().catch(() => ({}));
  const S = SCOPE[b.type]; if (!S || !b.id) return err('Jenis data tidak dikenal.');
  const row = await one(S.row, [b.id]).catch(() => null);
  if (!row) return err(`${S.label} tidak ditemukan.`, 404);
  const wards = S.ward ? (await q(S.ward, [b.id])).map(r => r.ward_id) : [];
  const rooms = b.type === 'room' ? [b.id] : b.type === 'bed' ? [] : (await q('SELECT room_id FROM rwm.room WHERE ward_id = ANY($1::uuid[])', [wards])).map(r => r.room_id);
  const beds = b.type === 'bed' ? [b.id] : (await q('SELECT bed_id FROM rwm.bed WHERE room_id = ANY($1::uuid[])', [rooms])).map(r => r.bed_id);
  const used = await one(`SELECT (SELECT count(*) FROM rwm.assignment WHERE bed_id = ANY($1::uuid[]))::int AS asg,
      (SELECT count(*) FROM rwm.reservation WHERE bed_id = ANY($1::uuid[]))::int AS rsv,
      (SELECT count(*) FROM rwm.transfer WHERE from_bed_id = ANY($1::uuid[]) OR to_bed_id = ANY($1::uuid[]))::int AS trf`, [beds]);
  if (used.asg || used.rsv || used.trf) return err(`${S.label} "${row.name || row.code}" sudah memiliki riwayat pasien (${used.asg} penempatan, ${used.rsv} reservasi, ${used.trf} transfer) sehingga tidak dapat dihapus permanen. Nonaktifkan saja lewat tombol Ubah.`, 409, { code: 'IN_USE' });
  const sp = ['building', 'floor'].includes(b.type) ? await one(`SELECT count(*)::int AS n FROM rwm.space WHERE ${b.type}_id = $1`, [b.id]) : { n: 0 };
  if (sp.n) return err(`${S.label} ini dipakai ${sp.n} ruang di Daftar Ruang. Hapus/pindahkan ruang tersebut dulu, atau nonaktifkan.`, 409, { code: 'IN_USE' });
  const qs = [
    ['DELETE FROM rwm.bed_status_history WHERE bed_id = ANY($1::uuid[])', [beds]],
    ['DELETE FROM rwm.cleaning_task WHERE bed_id = ANY($1::uuid[])', [beds]],
    ['DELETE FROM rwm.maintenance_ticket WHERE bed_id = ANY($1::uuid[])', [beds]],
    ['DELETE FROM rwm.bed WHERE bed_id = ANY($1::uuid[])', [beds]],
  ];
  if (b.type !== 'bed') qs.push(['UPDATE rwm.space SET room_id = NULL WHERE room_id = ANY($1::uuid[])', [rooms]], ['DELETE FROM rwm.room WHERE room_id = ANY($1::uuid[])', [rooms]]);
  if (wards.length) qs.push(
    [`UPDATE wl.user_unit_membership SET status = 'ended', valid_to = CURRENT_DATE, updated_at = now(), updated_by = $2, reason = 'Ruangan dihapus dari Master Lokasi' WHERE unit_key = ANY($1::text[]) AND valid_to IS NULL`, [wards.map(w => `ri:${w}`), user.id]],
    ['UPDATE rwm.bed_request SET preferred_ward_id = NULL WHERE preferred_ward_id = ANY($1::uuid[])', [wards]],
    ['DELETE FROM rwm.ward WHERE ward_id = ANY($1::uuid[])', [wards]]);
  if (b.type === 'floor') qs.push(['DELETE FROM rwm.floor WHERE floor_id = $1', [b.id]]);
  if (b.type === 'building') qs.push(['DELETE FROM rwm.floor WHERE building_id = $1', [b.id]], ['DELETE FROM rwm.building WHERE building_id = $1', [b.id]]);
  qs.push(auditQ(user.id, 'MASTER_DELETE', b.type, b.id, { detail: { code: row.code, name: row.name, wards: wards.length, rooms: rooms.length, beds: beds.length } }));
  await tx(qs);
  return json({ ok: true, wards: wards.length, rooms: rooms.length, beds: beds.length });
}, [MENU.master]);
