import { NextResponse } from 'next/server';
import { clientIp } from '@/lib/http';
import { bearer } from '@/lib/inv-machine-calc';
import * as machine from '@/lib/inv-machine';

/* Gerbang mesin ATDPS/UDD (v0.107.0) — TANPA sesi pengguna; otentikasi kunci API per mesin (Authorization: Bearer ihsm_…).
   GET  ?machine=KODE[&max=5]            → pekerjaan antre (status jadi "Diambil mesin"; ditawarkan ulang bila tak dikonfirmasi 5 menit)
   POST {machine, job_id, lines:[{seq, qty_done, error?}], error?} → laporan hasil; status dihitung server dari jumlah
   Kunci dibuat/diputar di Farmasi › Integrasi (hanya hash yang disimpan). Kode mesin tak dikenal dan kunci salah menghasilkan jawaban yang sama. */
const H = { 'cache-control': 'no-store' };
const out = (data, status = 200) => NextResponse.json(data, { status, headers: H });
const unauthorized = () => out({ error: 'Kunci mesin tidak valid.', code: 'MACHINE-401' }, 401);

export async function GET(req) {
  try {
    const u = new URL(req.url);
    const m = await machine.machineAuth(u.searchParams.get('machine'), bearer(req.headers.get('authorization')));
    if (!m) return unauthorized();
    return out(await machine.machinePull(m, u.searchParams.get('max')));
  } catch (e) { console.error(e); return out({ error: 'Layanan sedang bermasalah.' }, 500); }
}

export async function POST(req) {
  try {
    const raw = await req.text();
    if (raw.length > 200_000) return out({ error: 'Muatan terlalu besar.' }, 413);
    let b = {}; try { b = JSON.parse(raw) || {}; } catch { return out({ error: 'JSON tidak valid.' }, 400); }
    const m = await machine.machineAuth(b.machine, bearer(req.headers.get('authorization')));
    if (!m) return unauthorized();
    return out(await machine.machineResult(m, clientIp(req), b));
  } catch (e) {
    if (e?.status && e.status < 500) return out({ error: e.message, ...(e.extra || {}) }, e.status);
    console.error(e); return out({ error: 'Layanan sedang bermasalah.' }, 500);
  }
}
