import { wlRoute, json } from '@/lib/wl-http';
import { authorizeEncounter, WlError } from '@/lib/worklist';
import { one } from '@/lib/db';
import { encounterPpi, startEpisode, closeEpisode, saveMonitoring, retractMonitoring } from '@/lib/ppi';

/* Tab "Pengkajian PPI" di EHR. Baca: tim/unit perawatan (otorisasi episode) atau petugas PPI (lintas ruangan).
   Tulis: hak svc.ppi.patients.monitor (PPA ruangan, IPCLN, IPCN). */
const body = async req => { try { return await req.json(); } catch { return {}; } };
const MENUS = ['svc.rekam_medis.worklist', 'svc.ppi.patients'];
export const GET = wlRoute(async (req, { user, params, can }) => {
  if (!can('svc.ppi.patients')) await authorizeEncounter(user, params.id);
  return json({ ...(await encounterPpi(params.id)), canWrite: can('svc.ppi.patients.monitor', 'write') });
}, MENUS);
export const POST = wlRoute(async (req, { user, params, can }) => {
  if (!can('svc.ppi.patients')) await authorizeEncounter(user, params.id);
  const b = await body(req);
  if (b.action === 'start') return json(await startEpisode(user, params.id, b));
  const ref = b.action === 'retract' ? b.monitoring_id : b.episode_id;
  const own = ref ? await one(b.action === 'retract' ? 'SELECT ep.encounter_id FROM ppi.monitoring m JOIN ppi.episode ep ON ep.id = m.episode_id WHERE m.id = $1' : 'SELECT encounter_id FROM ppi.episode WHERE id = $1', [ref]).catch(() => null) : null;
  if (!ref || own?.encounter_id !== params.id) throw new WlError('Episode PPI bukan milik kunjungan ini.', 400);
  if (b.action === 'close') return json(await closeEpisode(user, b.episode_id, b));
  if (b.action === 'monitor') return json(await saveMonitoring(user, b.episode_id, b));
  if (b.action === 'retract') return json(await retractMonitoring(user, b.monitoring_id, b.reason));
  throw new WlError('Aksi tidak dikenal.', 400);
}, ['svc.ppi.patients.monitor'], 'write');
