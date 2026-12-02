import crypto from 'node:crypto';
import pg from 'pg';
import { bedRoute, json, err } from '@/lib/rwm-http';
import { q, one } from '@/lib/db';
import { MENU } from '@/lib/rwm';
import { applyChoices, buildRoomPlan } from '@/lib/room-register';
import { importRoomRegister } from '@/lib/room-register-import';

/* Register ruangan (kode internal RTN-Gxx-Lxx-Rxxx): daftar ruang fisik + impor dari berkas register.
   Berkas xlsx/csv diurai di browser; baris mentah dikirim ke sini lalu DIOLAH ULANG di server (hasil browser tidak dipercaya). */
export const maxDuration = 60;
const UNITS = 'master.services.units';

export const GET = bedRoute(async req => {
  const sp = new URL(req.url).searchParams;
  if (sp.get('view') === 'summary') {
    const [c, last, cats, byB] = await Promise.all([
      one(`SELECT count(*)::int AS spaces, count(room_id)::int AS mapped, count(DISTINCT building_id)::int AS buildings, count(DISTINCT unit_id)::int AS units,
        count(*) FILTER (WHERE category = 'kamar_rawat')::int AS ward_rooms, count(*) FILTER (WHERE category = 'kamar_rawat' AND room_id IS NULL)::int AS unmapped,
        count(*) FILTER (WHERE cardinality(flags) > 0)::int AS flagged FROM rwm.space WHERE is_active`),
      one(`SELECT i.created_at, i.file_name, i.summary, u.nama AS actor FROM rwm.register_import i LEFT JOIN users u ON u.id = i.actor_id ORDER BY i.created_at DESC LIMIT 1`),
      q(`SELECT category, count(*)::int AS n FROM rwm.space WHERE is_active GROUP BY 1`),
      q(`SELECT b.code, b.name, count(s.*)::int AS n FROM rwm.building b JOIN rwm.space s USING (building_id) WHERE s.is_active GROUP BY 1, 2 ORDER BY 1`),
    ]);
    return json({ ...c, last, categories: Object.fromEntries(cats.map(r => [r.category, r.n])), building_list: byB });
  }
  const page = Math.max(1, Number(sp.get('page')) || 1), size = 50;
  const where = ['s.is_active'], p = [];
  const term = (sp.get('q') || '').trim();
  if (term) { p.push(`%${term}%`); where.push(`(s.code ILIKE $${p.length} OR s.name ILIKE $${p.length} OR s.pj_title ILIKE $${p.length} OR u.nama ILIKE $${p.length})`); }
  if (sp.get('building')) { p.push(sp.get('building')); where.push(`b.code = $${p.length}`); }
  if (sp.get('category')) { p.push(sp.get('category')); where.push(`s.category = $${p.length}`); }
  if (sp.get('mapped') === '1') where.push('s.room_id IS NOT NULL');
  if (sp.get('mapped') === '0') where.push(`s.category = 'kamar_rawat' AND s.room_id IS NULL`);
  if (sp.get('flag') === '1') where.push('cardinality(s.flags) > 0');
  const w = where.join(' AND ');
  const from = `FROM rwm.space s JOIN rwm.building b USING (building_id) JOIN rwm.floor f ON f.floor_id = s.floor_id LEFT JOIN units u ON u.id = s.unit_id
    LEFT JOIN rwm.room r ON r.room_id = s.room_id LEFT JOIN rwm.ward wd ON wd.ward_id = r.ward_id`;
  const [{ total }, rows] = await Promise.all([
    one(`SELECT count(*)::int AS total ${from} WHERE ${w}`, p),
    q(`SELECT s.space_id, s.code, s.name, s.category, s.flags, s.pj_title, b.code AS building_code, b.name AS building_name, f.level,
        u.kode AS unit_kode, u.nama AS unit_nama, r.code AS room_code, wd.name AS ward_name, wd.code AS ward_code,
        (SELECT count(*)::int FROM rwm.bed x WHERE x.room_id = s.room_id) AS beds
      ${from} WHERE ${w} ORDER BY s.code LIMIT ${size} OFFSET ${(page - 1) * size}`, p),
  ]);
  return json({ rows, total, page, size });
}, [MENU.master, UNITS]);

export const POST = bedRoute(async (req, { user, can }) => {
  const b = await req.json().catch(() => ({}));
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 5000) : [];
  if (!rows.length) return err('Tidak ada baris register yang dikirim.');
  const clean = rows.map(r => ({ row: Number(r.row) || 0, code: String(r.code ?? '').trim().toUpperCase().slice(0, 30), building: String(r.building ?? '').trim().slice(0, 160),
    floor: r.floor === null || r.floor === '' || r.floor === undefined ? null : Number(r.floor), name: String(r.name ?? '').trim().slice(0, 200), pj: String(r.pj ?? '').trim().slice(0, 220) }));
  const buildingNames = Object.fromEntries(Object.entries(b.buildingNames || {}).filter(([k]) => /^G\d{2}$/.test(k)).map(([k, v]) => [k, String(v).trim().slice(0, 120)]));
  const existingUnits = await q('SELECT id, kode, nama FROM units');
  const plan = applyChoices(buildRoomPlan({ rows: clean, buildingNames }, { existingUnits }), b.choices || {});
  if (!plan.spaces.length) return err('Tidak ada kode ruangan valid (format RTN-Gxx-Lxx-Rxxx).');
  const hash = crypto.createHash('sha256').update(JSON.stringify(clean)).digest('hex');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const r = await importRoomRegister(client, plan, { actorId: user.id, hash, fileName: b.fileName || '', createUnits: can(UNITS, 'write') });
    return json({ ok: true, ...r, notes: Object.fromEntries(Object.entries(plan.notes).map(([k, v]) => [k, v.length])) });
  } catch (e) {
    return err(`Impor dibatalkan seluruhnya (tidak ada perubahan): ${e.message}`, 500);
  } finally { await client.end().catch(() => {}); }
}, [MENU.master]);
