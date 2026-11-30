import { bedRoute, json, err } from '@/lib/rwm-http';
import { q, one, tx } from '@/lib/db';
import { auditQ, CAPABILITY, CARE_TYPE, CLASS_RANK, MENU } from '@/lib/rwm';

/* Master Lokasi (blueprint: Location Master): Gedung → Lantai → Bangsal → Kamar → Bed.
   Tidak ada hard delete — nonaktifkan; bed terisi/reservasi tidak dapat dinonaktifkan. */
const txt = (v, n = 120) => String(v ?? '').trim().slice(0, n);
const code = v => txt(v, 20).toUpperCase().replace(/\s+/g, '-');

export const GET = bedRoute(async () => {
  const [b, f, w, r, beds] = await Promise.all([
    q('SELECT * FROM rwm.building ORDER BY sort_order, code'), q('SELECT * FROM rwm.floor ORDER BY level'),
    q(`SELECT w.*, u.nama AS verified_by_nama FROM rwm.ward w LEFT JOIN users u ON u.id = w.verified_by ORDER BY w.name`),
    q('SELECT * FROM rwm.room ORDER BY sort_order, code'), q('SELECT bed_id, room_id, code, label, status, capabilities, is_operational, sort_order FROM rwm.bed ORDER BY sort_order, code'),
  ]);
  return json(b.map(x => ({ ...x, floors: f.filter(y => y.building_id === x.building_id).map(y => ({ ...y, wards: w.filter(z => z.floor_id === y.floor_id)
    .map(z => ({ ...z, rooms: r.filter(k => k.ward_id === z.ward_id).map(k => ({ ...k, beds: beds.filter(m => m.room_id === k.room_id) })) })) })) })));
}, [MENU.master, MENU.denah]);

export const POST = bedRoute(async (req, { user }) => {
  const b = await req.json();
  const caps = (Array.isArray(b.capabilities) ? b.capabilities : []).filter(c => CAPABILITY[c]);
  const cls = CLASS_RANK[b.class_code] != null ? b.class_code : null;
  let id;
  switch (b.type) {
    case 'building':
      if (!code(b.code) || txt(b.name).length < 2) return err('Kode dan nama gedung wajib diisi.');
      id = (await one(`INSERT INTO rwm.building (code, name, description, sort_order) VALUES ($1,$2,$3,$4) RETURNING building_id AS id`, [code(b.code), txt(b.name), txt(b.description, 500), Number(b.sort_order) || 0])).id; break;
    case 'floor':
      if (!Number.isInteger(Number(b.level))) return err('Nomor lantai wajib angka.');
      id = (await one(`INSERT INTO rwm.floor (building_id, level, name) VALUES ($1,$2,$3) RETURNING floor_id AS id`, [b.building_id, Number(b.level), txt(b.name) || `Lantai ${b.level}`])).id; break;
    case 'ward':
      if (!code(b.code) || txt(b.name).length < 2) return err('Kode dan nama bangsal wajib diisi.');
      if (!CARE_TYPE[b.care_type]) return err('Pilih jenis perawatan.');
      id = (await one(`INSERT INTO rwm.ward (floor_id, code, name, care_type, class_code, gender_policy, esi_zone, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ward_id AS id`,
        [b.floor_id, code(b.code), txt(b.name), b.care_type, cls || 'NONE', ['male', 'female'].includes(b.gender_policy) ? b.gender_policy : 'mixed', b.care_type === 'igd' ? txt(b.esi_zone, 40) || null : null, txt(b.notes, 500)])).id; break;
    case 'room':
      if (!code(b.code)) return err('Kode kamar wajib diisi.');
      id = (await one(`INSERT INTO rwm.room (ward_id, code, name, class_code, isolation, negative_pressure, gender_policy) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING room_id AS id`,
        [b.ward_id, code(b.code), txt(b.name, 80), cls, ['contact', 'droplet', 'airborne'].includes(b.isolation) ? b.isolation : 'none', !!b.negative_pressure, ['male', 'female', 'mixed'].includes(b.gender_policy) ? b.gender_policy : null])).id; break;
    case 'bed': {
      const room = await one('SELECT code FROM rwm.room WHERE room_id = $1', [b.room_id]);
      if (!room || !code(b.code)) return err('Kamar & kode bed wajib diisi.');
      id = (await one(`INSERT INTO rwm.bed (room_id, code, label, capabilities) VALUES ($1,$2,$3,$4) RETURNING bed_id AS id`, [b.room_id, code(b.code), txt(b.label, 40) || `${room.code}-${code(b.code)}`, caps])).id; break;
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
  return json({ ok: true, id });
}, [MENU.master]);

export const PUT = bedRoute(async (req, { user }) => {
  const b = await req.json();
  const cls = CLASS_RANK[b.class_code] != null ? b.class_code : null;
  switch (b.type) {
    case 'building': await q(`UPDATE rwm.building SET name = $2, description = $3, sort_order = $4, is_active = $5 WHERE building_id = $1`, [b.id, txt(b.name), txt(b.description, 500), Number(b.sort_order) || 0, b.is_active !== false]); break;
    case 'floor': await q(`UPDATE rwm.floor SET name = $2, is_active = $3 WHERE floor_id = $1`, [b.id, txt(b.name), b.is_active !== false]); break;
    case 'ward':
      if (b.verify) { await q(`UPDATE rwm.ward SET verified_at = now(), verified_by = $2 WHERE ward_id = $1`, [b.id, user.id]); break; }
      await q(`UPDATE rwm.ward SET name = $2, care_type = $3, class_code = $4, gender_policy = $5, esi_zone = $6, notes = $7, is_active = $8, verified_at = NULL, verified_by = NULL WHERE ward_id = $1`,
        [b.id, txt(b.name), CARE_TYPE[b.care_type] ? b.care_type : 'inpatient', cls || 'NONE', ['male', 'female'].includes(b.gender_policy) ? b.gender_policy : 'mixed', b.care_type === 'igd' ? txt(b.esi_zone, 40) || null : null, txt(b.notes, 500), b.is_active !== false]); break;
    case 'room': await q(`UPDATE rwm.room SET name = $2, class_code = $3, isolation = $4, negative_pressure = $5, gender_policy = $6, is_active = $7 WHERE room_id = $1`,
      [b.id, txt(b.name, 80), cls, ['contact', 'droplet', 'airborne'].includes(b.isolation) ? b.isolation : 'none', !!b.negative_pressure, ['male', 'female', 'mixed'].includes(b.gender_policy) ? b.gender_policy : null, b.is_active !== false]); break;
    case 'bed': {
      const cur = await one('SELECT status FROM rwm.bed WHERE bed_id = $1', [b.id]);
      if (!cur) return err('Bed tidak ditemukan.', 404);
      if (b.is_operational === false && ['occupied', 'reserved'].includes(cur.status)) return err('Bed sedang terisi/direservasi; tidak dapat dinonaktifkan.', 409);
      await q(`UPDATE rwm.bed SET label = $2, capabilities = $3, is_operational = $4 WHERE bed_id = $1`, [b.id, txt(b.label, 40), (b.capabilities || []).filter(c => CAPABILITY[c]), b.is_operational !== false]); break;
    }
    default: return err('Jenis data tidak dikenal.');
  }
  const [s, p] = auditQ(user.id, b.verify ? 'WARD_VERIFY' : 'MASTER_UPDATE', b.type, b.id, { detail: { name: b.name } });
  await q(s, p);
  return json({ ok: true });
}, [MENU.master]);
