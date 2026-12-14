import { wlRoute, json, err } from '@/lib/wl-http';
import * as H from '@/lib/hcs';
import { MENU_TARIF, MENU_TARIF_APPROVE } from '@/scripts/hcs-const.mjs';

const body = async req => { try { return await req.json(); } catch { return {}; } };
const UUID = /^[0-9a-f-]{36}$/i;
export const GET = wlRoute(async (req, { params }) => {
  if (!UUID.test(params.id)) return err('Daftar tarif tidak ditemukan.', 404);
  return json(await H.scheduleMatrix(params.id, Object.fromEntries(new URL(req.url).searchParams)));
}, [MENU_TARIF]);
/* Aksi: save_item | fill_classes | copy (tim tarif) · activate | archive (hak Pengesahan Daftar Tarif) */
export const POST = wlRoute(async (req, { user, params, can }) => {
  if (!UUID.test(params.id)) return err('Daftar tarif tidak ditemukan.', 404);
  const b = await body(req);
  // Penyusun (hak tulis Tarif) dan pengesah (hak Pengesahan) dipisah: masing-masing hanya boleh aksinya sendiri
  if (['save_item', 'fill_classes', 'copy'].includes(b.action) && !can(MENU_TARIF, 'write')) return err('Anda hanya memiliki akses baca untuk menu Tarif.', 403, { code: 'ACC-403' });
  if (b.action === 'save_item') return json(await H.saveTariffItem(user, params.id, b));
  if (b.action === 'fill_classes') return json(await H.fillClasses(user, params.id));
  if (b.action === 'copy') return json(await H.copySchedule(user, params.id, b));
  if (b.action === 'activate' || b.action === 'archive') {
    if (!can(MENU_TARIF_APPROVE, 'write')) return err('Memberlakukan atau mengarsipkan daftar tarif memerlukan hak "Pengesahan Daftar Tarif".', 403, { code: 'ACC-403' });
    return json(b.action === 'activate' ? await H.activateSchedule(user, params.id, b) : await H.archiveSchedule(user, params.id));
  }
  return err('Aksi tidak dikenal.');
}, [MENU_TARIF, MENU_TARIF_APPROVE]);
