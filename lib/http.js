import 'server-only';
import { NextResponse, after } from 'next/server';
import { cookies } from 'next/headers';
import { currentUser, sessionEndReason, hasBearer } from './auth';
import { can, getAccess, reqCtx, invalidateAccessCache } from './access';
import { dispatchPush } from './webpush';

/* Setelah respons API tulis: kirim Web Push untuk notifikasi/chat baru (tidak menunda respons) */
const pushAfter = req => { if (req.method !== 'GET' && req.method !== 'HEAD') { try { after(() => dispatchPush().catch(e => console.warn('[push]', e.message))); } catch { /* di luar konteks request */ } } };

export const json = (data, status = 200) => NextResponse.json(data, { status });
export const err = (error, status = 400, extra = {}) => NextResponse.json({ error, ...extra }, { status });

export async function body(req) {
  try { return (await req.json()) || {}; } catch { return {}; }
}
export function clientIp(req) {
  return (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || '';
}
// Origin & RP ID untuk WebAuthn. Set ORIGIN di env bila domain produksi berbeda dari header host.
export function rpInfo(req) {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  const proto = req.headers.get('x-forwarded-proto') || (host?.startsWith('localhost') ? 'http' : 'https');
  const origin = process.env.ORIGIN || `${proto}://${host}`;
  return { origin, rpID: process.env.RP_ID || new URL(origin).hostname };
}

const ctxParams = async ctx => (ctx?.params ? await ctx.params : {});

/* Bungkus route yang wajib login, opsional dengan hak akses menu (hybrid RBAC + ABAC).
   menu: kode menu (mis. 'master.iam.users'). Aksi otomatis dari method: GET/HEAD = read, lainnya = write.
   Bisa juga { menu, action } untuk menentukan aksi secara eksplisit.
   Header x-rme-background: 1 (polling) tidak memperpanjang timeout tidak aktif. */
export function authed(handler, menu) {
  const spec = typeof menu === 'string' ? { menu } : menu;
  return async (req, ctx) => {
    try {
      const user = await currentUser({ touch: req.headers.get('x-rme-background') !== '1' });
      if (!user) {
        if (await hasBearer()) return NextResponse.json({ error: 'Token akses tidak valid, kedaluwarsa, atau sesinya telah diakhiri.', code: 'AUTH-014' }, { status: 401, headers: { 'WWW-Authenticate': 'Bearer error="invalid_token"' } });
        const why = await sessionEndReason().catch(() => null);
        if (why) { try { (await cookies()).delete('rme_session'); } catch {} }
        if (why) return err(`Akun Anda baru saja masuk di perangkat lain (${why.device}). Sesi di perangkat ini diakhiri.`, 401, { code: 'AUTH-008', device: why.device, at: why.at });
        return err('Sesi berakhir. Silakan masuk kembali.', 401, { code: 'AUTH-005' });
      }
      let access = null;
      if (spec?.menu) {
        const action = spec.action || (['GET', 'HEAD'].includes(req.method) ? 'read' : 'write');
        access = await getAccess(user, reqCtx(req));
        if (!can(access, spec.menu, action)) {
          // T04: bedakan "hanya baca" dari "tidak punya akses sama sekali" agar petugas tidak salah paham
          const ro = action === 'write' && can(access, spec.menu, 'read');
          return err(ro ? 'Anda hanya memiliki akses baca untuk menu ini.' : 'Tidak memiliki hak akses ke menu ini. Hubungi admin untuk pengaturan Hak Akses golongan Anda.', 403, { code: 'ACC-403', menu: spec.menu, action, readOnly: ro });
        }
      }
      const res = await handler(req, { user, access, params: await ctxParams(ctx) });
      pushAfter(req);
      // Perubahan menu/role/kebijakan/override: bersihkan cache hak di instance ini (instance lain ≤ 30 dtk)
      if (req.method !== 'GET' && /^\/api\/(access|menus|groups|users)(\/|$)/.test(new URL(req.url).pathname)) invalidateAccessCache();
      return res;
    } catch (e) {
      // v0.83.0: format ID/data salah (galat Postgres 22P02, mis. bukan UUID) → 400, bukan galat server
      if (e?.code === '22P02') return err('Format ID atau data tidak valid.', 400, { code: 'BAD_FORMAT' });
      console.error(e);
      return err('Terjadi kesalahan server', 500, { code: 'AUTH-500' });
    }
  };
}
export function open(handler) {
  return async (req, ctx) => {
    try { const res = await handler(req, { params: await ctxParams(ctx) }); pushAfter(req); return res; }
    catch (e) { console.error(e); return err('Layanan sedang bermasalah. Coba beberapa saat lagi.', 500, { code: 'AUTH-500', notify: true }); }
  };
}
