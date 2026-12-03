import { wlRoute, json, MENU } from '@/lib/wl-http';
import { endAssignment } from '@/lib/worklist';

/* PATCH { reason? }: akhiri penugasan (valid_to = now), tidak menghapus histori */
export const PATCH = wlRoute(async (req, { user, params }) => { const b = await req.json(); return json(await endAssignment(user, params.id, b.reason)); }, [MENU.assign]);
