import { authed, body, json, err } from '@/lib/http';
import { q } from '@/lib/db';
import { can, getAccess, reqCtx } from '@/lib/access';
import { loadDemo, clearDemo } from '../../../../scripts/demo-farmasi.mjs';

// Data contoh (dummy) KFA/ATC untuk uji coba: muat atau hapus. Hak tulis mengikuti menu masing-masing.
const MENU = { KFA: 'master.pharmacy.kfa', ATC: 'master.pharmacy.atc' };
const run = (sql, p) => q(sql, p).then(rows => ({ rows }));
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  if (!MENU[b.system]) return err('Sistem tidak dikenal.');
  if (!can(await getAccess(user, reqCtx(req)), MENU[b.system], 'write')) return err('Tidak memiliki hak ubah.', 403);
  if (b.action === 'clear') return json({ ok: true, removed: await clearDemo(run, b.system) });
  if (b.action === 'load') return json({ ok: true, loaded: await loadDemo(run, b.system, user.id) });
  return err('Aksi tidak dikenal.');
});
