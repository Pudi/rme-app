import { wlRoute, json, MENU } from '@/lib/wl-http';
import { addAssignment } from '@/lib/worklist';

/* POST: tetapkan DPJP utama / konsulen / pendamping / PPA (alasan opsional, histori dipertahankan) */
export const POST = wlRoute(async (req, { user, params }) => json(await addAssignment(user, params.id, await req.json())), [MENU.assign]);
