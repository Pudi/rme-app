import { regRoute, json, err } from '@/lib/reg-http';
import { q, tx } from '@/lib/db';

/* Pemetaan printer per workstation (loket/IGD): gelang laki-laki (biru), perempuan (pink), anak, bukti, SEP, SKDP.
   Nama printer = nama di sistem operasi (dideteksi via QZ Tray). Disimpan per workstation agar tiap loket punya printernya sendiri. */
const PURPOSES = ['gelang_l', 'gelang_p', 'gelang_anak', 'bukti', 'sep', 'skdp'];
const WS_RE = /^[A-Z0-9][A-Z0-9 ._-]{1,39}$/;

export const GET = regRoute(async req => {
  const ws = String(req.nextUrl.searchParams.get('ws') || '').trim().toUpperCase();
  const [devices, stations] = await Promise.all([
    ws ? q(`SELECT purpose, printer_name, method, format, is_active FROM reg.print_device WHERE workstation = $1 ORDER BY purpose`, [ws]) : [],
    q(`SELECT workstation, count(*)::int AS n, max(updated_at) AS updated_at FROM reg.print_device GROUP BY 1 ORDER BY 1`),
  ]);
  return json({ workstation: ws, devices, stations });
}, ['svc.pendaftaran.loket', 'svc.pendaftaran.igd']);

export const PUT = regRoute(async (req, { user }) => {
  const b = await req.json().catch(() => ({}));
  const ws = String(b.workstation || '').trim().toUpperCase();
  if (!WS_RE.test(ws)) return err('Nama workstation 2–40 karakter (huruf, angka, spasi, titik, minus), mis. LOKET-1.', 400, { field: 'workstation' });
  const rows = (Array.isArray(b.devices) ? b.devices : []).filter(d => PURPOSES.includes(d.purpose) && String(d.printer_name || '').trim())
    .map(d => ({ purpose: d.purpose, printer_name: String(d.printer_name).trim().slice(0, 120), method: d.method === 'browser' ? 'browser' : 'qz',
      format: d.format === 'html' || !String(d.purpose).startsWith('gelang') ? 'html' : 'zpl', is_active: d.is_active !== false }));
  await tx([
    [`DELETE FROM reg.print_device WHERE workstation = $1`, [ws]],
    ...rows.map(d => [`INSERT INTO reg.print_device (workstation, purpose, printer_name, method, format, is_active, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [ws, d.purpose, d.printer_name, d.method, d.format, d.is_active, user.id]]),
  ]);
  return json({ ok: true, workstation: ws, devices: rows });
}, ['svc.pendaftaran.loket', 'svc.pendaftaran.igd']);
