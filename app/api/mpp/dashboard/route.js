import { mppRoute, json } from '@/lib/mpp-http';
import { dashboard } from '@/lib/mpp';
import { mppSummary } from '@/lib/sak';

export const GET = mppRoute(async (req, { user, access, can }) => {
  const sp = new URL(req.url).searchParams;
  const d = await dashboard(user, access, { building: sp.get('building') || '', ward: sp.get('ward') || '', payer: sp.get('payer') || '' });
  // Ringkasan Evaluasi SAK (FR-029): MPP melihat tanpa hak mengubah hasil audit
  if (user.group_is_system || can('svc.mpp.sak')) d.sak = await mppSummary().catch(() => null);
  return json(d);
}, ['svc.mpp.dashboard']);
