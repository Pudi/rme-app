import { currentUser } from '@/lib/auth';
import { receivesSecurityAlerts } from '@/lib/admin';
import { subscribe } from '@/lib/realtime';
import { q } from '@/lib/db';

/* Kehadiran (online) chat ikut diperbarui selama stream tersambung */
const presence = id => q(`INSERT INTO user_presence (user_id, seen_at) VALUES ($1, now()) ON CONFLICT (user_id) DO UPDATE SET seen_at = now() WHERE user_presence.seen_at < now() - interval '20 seconds'`, [id]).catch(() => {});

/* Server-Sent Events: sinyal real-time (notifikasi, chat, worklist, order, farmasi, bed, antrean).
   Koneksi ditutup server setelah ±2 menit lalu EventSource tersambung ulang otomatis — sesi divalidasi ulang setiap sambung.
   Tidak memperpanjang timeout tidak aktif (touch: false). */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
const LIFE_MS = 120000, PING_MS = 20000;

export async function GET(req) {
  const user = await currentUser({ touch: false }).catch(() => null);
  if (!user) return new Response('Sesi berakhir', { status: 401 });
  const isAdmin = await receivesSecurityAlerts(user).catch(() => false);
  const enc = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream({
    async start(ctrl) {
      let closed = false;
      const write = s => { if (closed) return; try { ctrl.enqueue(enc.encode(s)); } catch { end(); } };
      const unsub = await subscribe(user, { isAdmin, send: (topic, ref, id) => write(`id: ${id}\nevent: rt\ndata: ${JSON.stringify({ topic, ref })}\n\n`) });
      const ping = setInterval(() => { write(': ping\n\n'); presence(user.id); }, PING_MS);
      presence(user.id);
      const life = setTimeout(() => end(), LIFE_MS);
      function end() { if (closed) return; closed = true; clearInterval(ping); clearTimeout(life); unsub(); try { ctrl.close(); } catch {} }
      stop = end;
      req.signal?.addEventListener('abort', end);
      write(`retry: 2000\nevent: ready\ndata: {}\n\n`);
    },
    cancel() { stop(); },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' } });
}
