import { bilRoute, json } from '@/lib/bil-http';
import { body } from '@/lib/http';
import { getSettings, saveSettings, priceBasis, scheduleOptions } from '@/lib/bil';

export const GET = bilRoute(async () => json({ setting: await getSettings(), basis: await priceBasis(), schedules: await scheduleOptions() }), ['master.services.tarif']);
export const PUT = bilRoute(async (req, { user }) => json({ setting: await saveSettings(user, await body(req)) }), ['master.services.tarif']);
