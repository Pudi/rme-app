import { bedRoute, json, err } from '@/lib/rwm-http';
import { MENU } from '@/lib/rwm';
import { overview, snapshots, snapshotDetail, saveLine, setLineWard, deactivateLine, saveSk, review, importWorkbook, applyBaseline, bedsOfWard, verifyBeds } from '@/lib/simkar';

/* SIMKAR v2 — Kapasitas & SK. Baca: svc.bed.capacity / verifikasi / master lokasi. Ubah master kapasitas: svc.bed.capacity (write) atau master lokasi.
   Verifikasi fisik massal: svc.bed.capacity.verify (write). */
const READ = [MENU.capacity, MENU.verify, MENU.master];

export const GET = bedRoute(async (req) => {
  const u = new URL(req.url); const view = u.searchParams.get('view');
  if (view === 'snapshots') return json(await snapshots());
  if (view === 'snapshot') return json(await snapshotDetail(u.searchParams.get('id')));
  if (view === 'beds') return json(await bedsOfWard(u.searchParams.get('ward')));
  return json(await overview());
}, READ);

export const POST = bedRoute(async (req, { user, can }) => {
  const b = await req.json();
  const admin = can(MENU.capacity, 'write') || can(MENU.master, 'write');
  if (b.action === 'verify') {
    if (!can(MENU.verify, 'write') && !admin) return err('Anda tidak memiliki kewenangan verifikasi bed.', 403);
    return json(await verifyBeds(user, b));
  }
  if (!admin) return err('Anda tidak memiliki kewenangan mengubah data kapasitas.', 403);
  switch (b.action) {
    case 'line': return json(await saveLine(user, b));
    case 'line_map': await setLineWard(user, b.line_id, b.ward_id); return json({ ok: true });
    case 'line_off': await deactivateLine(user, b.line_id, b.reason); return json({ ok: true });
    case 'sk': return json(await saveSk(user, b));
    case 'review': await review(user, b); return json({ ok: true });
    case 'import': return json(await importWorkbook(user, b));
    case 'baseline': return json(await applyBaseline(user, b.snapshot_id));
    default: return err('Aksi tidak dikenal.');
  }
}, READ);
