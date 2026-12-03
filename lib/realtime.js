import 'server-only';
import { q, one } from './db';

/* Hub real-time per instance server (SSE).
   SATU kueri ringan ke rt.event setiap TICK_MS untuk SEMUA koneksi di instance ini (bukan per pengguna),
   lalu sinyal disaring per pengguna: notifikasi miliknya / keamanan umum (admin), chat percakapan miliknya, sinyal operasional umum.
   Sinyal tidak memuat data pasien — klien memuat ulang data lewat API yang tetap memeriksa hak akses. */
const TICK_MS = 1500;
const KEEP_MIN = 15;
const hub = globalThis.__rmeRtHub || (globalThis.__rmeRtHub = { last: null, subs: new Set(), timer: null, busy: false, lastClean: 0 });

async function tick() {
  if (hub.busy) return;
  hub.busy = true;
  try {
    if (hub.last == null) hub.last = Number((await one('SELECT COALESCE(max(id), 0) AS m FROM rt.event')).m);
    const rows = await q('SELECT id, topic, user_id, ref FROM rt.event WHERE id > $1 ORDER BY id LIMIT 500', [hub.last]);
    if (rows.length) {
      hub.last = Number(rows[rows.length - 1].id);
      for (const s of hub.subs) s.deliver(rows);
    }
    if (Date.now() - hub.lastClean > 5 * 60000) {
      hub.lastClean = Date.now();
      await q(`DELETE FROM rt.event WHERE created_at < now() - make_interval(mins => $1)`, [KEEP_MIN]); // tabel sinyal sementara, bukan data pengguna
    }
  } catch (e) { console.error('[rt] tick', e.message); }
  finally { hub.busy = false; }
}
function ensureTimer() {
  if (!hub.timer) hub.timer = setInterval(() => { if (!hub.subs.size) { clearInterval(hub.timer); hub.timer = null; hub.last = null; return; } tick(); }, TICK_MS);
}

/* Daftarkan satu koneksi. send(topic, ref) dipanggil untuk sinyal yang relevan bagi user ini. */
export async function subscribe(user, { isAdmin, send }) {
  const convs = new Set((await q('SELECT conversation_id FROM chat_members WHERE user_id = $1', [user.id]).catch(() => [])).map(r => String(r.conversation_id)));
  const sub = {
    async deliver(rows) {
      const seen = new Set();
      for (const r of rows) {
        if (r.topic === 'notif') { if (!(Number(r.user_id) === Number(user.id) || (r.user_id == null && isAdmin))) continue; }
        else if (r.topic === 'chat') {
          if (!convs.has(r.ref)) { // percakapan baru: cek keanggotaan sekali
            const m = await one('SELECT 1 FROM chat_members WHERE conversation_id = $1 AND user_id = $2', [Number(r.ref), user.id]).catch(() => null);
            if (!m) continue; convs.add(r.ref);
          }
        } else if (r.user_id != null && Number(r.user_id) !== Number(user.id)) continue;
        const k = `${r.topic}|${r.ref || ''}`; // gabungkan sinyal kembar dalam satu tick
        if (seen.has(k)) continue; seen.add(k);
        send(r.topic, r.ref || null, Number(r.id));
      }
    },
  };
  hub.subs.add(sub);
  ensureTimer();
  return () => { hub.subs.delete(sub); };
}
