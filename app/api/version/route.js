import { NextResponse } from 'next/server';
import { q } from '@/lib/db';
import { APP_VERSION, BUILD_ID } from '@/lib/build';

export const dynamic = 'force-dynamic';
/* Publik: versi & build yang sedang berjalan + ringkasan rilis terbaru (catatan rilis tidak berisi data pasien).
   Dipakai PWA untuk mendeteksi pembaruan. */
export async function GET() {
  const r = await q(`SELECT version, title, notes, released_at FROM app_releases WHERE version = $1`, [APP_VERSION]).catch(() => []);
  return NextResponse.json({ version: APP_VERSION, build: BUILD_ID, release: r[0] || null }, { headers: { 'cache-control': 'no-store' } });
}
