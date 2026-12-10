import { authed, json } from '@/lib/http';
import { execDashboard } from '@/lib/exec-dash';

// Dashboard eksekutif Beranda: angka agregat; hak baca menu Laporan & Statistik
export const GET = authed(async req => {
  const u = new URL(req.url).searchParams;
  const pick = (v, ok, d) => (ok.includes(v) ? v : d);
  return json(await execDashboard({
    tab: pick(u.get('tab'), ['ringkasan', 'klinis', 'operasional', 'mutu', 'sistem'], 'ringkasan'),
    period: pick(u.get('period'), ['today', 'yesterday', '7d', '30d', 'month'], 'today'),
    range: pick(u.get('range'), ['7d', '30d', '90d', '12m'], '7d'),
  }));
}, { menu: 'svc.laporan', action: 'read' });
