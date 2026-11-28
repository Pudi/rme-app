import 'server-only';
import { NextResponse } from 'next/server';
import { currentUser } from './auth';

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

// Bungkus route yang wajib login (opsional: wajib punya hak akses tertentu)
export function authed(handler, perm) {
  return async (req, ctx) => {
    try {
      const user = await currentUser();
      if (!user) return err('Belum login', 401);
      if (perm && !(user.permissions || []).includes(perm)) return err('Tidak memiliki hak akses', 403);
      return await handler(req, { user, params: await ctxParams(ctx) });
    } catch (e) {
      console.error(e);
      return err('Terjadi kesalahan server', 500);
    }
  };
}
export function open(handler) {
  return async (req, ctx) => {
    try { return await handler(req, { params: await ctxParams(ctx) }); }
    catch (e) { console.error(e); return err('Terjadi kesalahan server', 500); }
  };
}
