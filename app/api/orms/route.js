import { wlRoute, json } from '@/lib/wl-http';
import { body } from '@/lib/http';
import * as or from '@/lib/orms';
import { providers } from '@/lib/worklist';

/* ORMS — Instalasi Bedah Sentral. GET ?view=episode|links|board|queue|rooms|quality|case ; POST {action, ...} */
export const GET = wlRoute(async (req, { user, can }) => {
  const s = new URL(req.url).searchParams; const v = s.get('view') || 'board';
  if (v === 'episode') return json(await or.episode(user, s.get('encounter'), can));
  if (v === 'links') return json(await or.links(user, s.get('encounter'), can));
  if (v === 'doctors') return json({ rows: await providers(s.get('q') || '', ['ppa', 'nurse'].includes(s.get('kind')) ? s.get('kind') : 'doctor', s.get('prefer') || '') });
  if (v === 'case') return json(await or.caseDetail(user, s.get('id'), can));
  if (!can(or.MENU.view, 'read')) return json({ error: 'Tidak memiliki hak akses Jadwal Operasi.' }, 403);
  if (v === 'queue') return json(await or.queueList(user, can, { status: s.get('status') || 'open', source: s.get('source') || '', urgency: s.get('urgency') || '', q: s.get('q') || '' }));
  if (v === 'rooms') return json({ rows: await or.rooms(), facilities: await or.facilities(), can: { room: can(or.MENU.room, 'write') } });
  if (v === 'quality') return json(await or.quality(s.get('days')));
  return json(await or.board(user, can, { day: s.get('day') || '', facility: s.get('facility') || '' }));
}, ['svc.rekam_medis.worklist', or.MENU.view], 'read');

const ACT = {
  request_create: or.requestCreate, request_update: or.requestUpdate, request_triage: or.requestTriage, request_cancel: or.requestCancel,
  schedule: or.schedule, check: or.checkSchedule, reschedule: or.reschedule, case_cancel: or.caseCancel, add_procedure: or.addProcedure,
  prep: or.savePrep, kit: or.saveKit, preanesthesia: or.savePreAnesthesia, marking: or.saveMarking, site_plan: or.saveSitePlan, advance: or.advance, checklist: or.saveChecklist,
  report: or.saveReport, pacu: or.addPacu, handover: or.handover, room_save: or.roomSave,
};
export const POST = wlRoute(async (req, { user, can }) => {
  const b = await body(req);
  const f = ACT[b.action];
  if (!f) return json({ error: 'Aksi tidak dikenal.' }, 400);
  return json(await f(user, b, can));
}, [or.MENU.request, or.MENU.manage, or.MENU.periop, or.MENU.override, or.MENU.room], 'write');
