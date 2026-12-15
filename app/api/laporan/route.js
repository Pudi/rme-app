import { authed, json } from '@/lib/http';
import { can, getAccess, reqCtx } from '@/lib/access';
import { REPORTS, GROUPS, LOCK_MENU } from '@/lib/report-const';

/* Katalog laporan yang boleh dibuka pengguna (per kelompok: Rekam Medis, PPA, Manajemen) */
export const GET = authed(async (req, { user }) => {
  const access = await getAccess(user, reqCtx(req));
  const groups = Object.entries(GROUPS).filter(([, g]) => can(access, g.menu, 'read'))
    .map(([k, g]) => ({ key: k, ...g, write: can(access, g.menu, 'write') }));
  const keys = groups.map(g => g.key);
  const reports = REPORTS.filter(r => keys.includes(r.group)).filter(r => !r.linkMenu || can(access, r.linkMenu, 'read'));
  return json({ groups, reports, canLock: can(access, LOCK_MENU, 'write') });
});
