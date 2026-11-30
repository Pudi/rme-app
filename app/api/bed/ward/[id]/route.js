import { bedRoute, json, err } from '@/lib/rwm-http';
import { one } from '@/lib/db';
import { wardMap, MENU } from '@/lib/rwm';

// Denah satu bangsal: kamar & bed + penghuni/reservasi/tugas (identitas disamarkan untuk IPSRS)
export const GET = bedRoute(async (req, { params, showPatient, can }) => {
  const w = await one(`SELECT w.*, f.level, f.name AS floor_name, b.name AS building_name, b.code AS building_code FROM rwm.ward w JOIN rwm.floor f ON f.floor_id = w.floor_id JOIN rwm.building b ON b.building_id = f.building_id WHERE w.ward_id = $1`, [params.id]);
  if (!w) return err('Bangsal tidak ditemukan.', 404);
  return json({ ward: w, beds: await wardMap(w.ward_id, { showPatient }), can: { ward: can(MENU.ward, 'write'), ops: can(MENU.ops, 'write'), allocate: can(MENU.allocate, 'write') } });
}, [MENU.denah, MENU.dashboard, MENU.ops, MENU.ward]);
