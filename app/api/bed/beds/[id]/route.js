import { bedRoute, json, err } from '@/lib/rwm-http';
import { classifyBed, verifyBeds } from '@/lib/simkar';
import { bedDetail, placeInIgd, endAssignment, completeCleaning, openTicket, closeTicket, requestTransfer, decideTransfer, MENU } from '@/lib/rwm';

export const GET = bedRoute(async (req, { params, showPatient }) => {
  const b = await bedDetail(params.id, { showPatient });
  return b ? json(b) : err('Bed tidak ditemukan.', 404);
}, [MENU.denah, MENU.ops, MENU.ward, MENU.dashboard]);

/* Aksi bed sesuai kewenangan:
   ruangan (svc.bed.denah.ward): place_igd, discharge, transfer_request, transfer_accept, transfer_reject
   IPSRS   (svc.bed.denah.ops) : clean_done, maint_open, maint_close
   SIMKAR  : verify (svc.bed.capacity.verify), classify (svc.bed.capacity) */
export const POST = bedRoute(async (req, { params, user, can }) => {
  const b = await req.json();
  const need = m => { if (!can(m, 'write')) throw Object.assign(new Error(), { forbidden: true }); };
  try {
    switch (b.action) {
      case 'place_igd': if (!can(MENU.ward, 'write') && !can(MENU.allocate, 'write')) return err('Tidak berwenang menempatkan pasien.', 403); return json(await placeInIgd({ encounter_id: b.encounter_id, bed_id: params.id }, user));
      case 'discharge': need(MENU.ward); await endAssignment(b.assignment_id, b.reason, b.note, user); break;
      case 'transfer_request': need(MENU.ward); return json(await requestTransfer({ assignment_id: b.assignment_id, to_bed_id: b.to_bed_id, reason: b.reason_text }, user));
      case 'transfer_accept': need(MENU.ward); await decideTransfer(b.transfer_id, true, b.note, user); break;
      case 'transfer_reject': need(MENU.ward); await decideTransfer(b.transfer_id, false, b.note, user); break;
      case 'clean_done': need(MENU.ops); await completeCleaning(params.id, b.note, user); break;
      case 'maint_open': need(MENU.ops); await openTicket(params.id, b.kind || 'maintenance', b.reason_text, user); break;
      case 'maint_close': need(MENU.ops); await closeTicket(params.id, b.note, user); break;
      case 'verify': if (!can(MENU.verify, 'write') && !can(MENU.master, 'write')) return err('Anda tidak memiliki kewenangan verifikasi bed.', 403); await verifyBeds(user, { ...b, bed_ids: [params.id] }); break;
      case 'classify': if (!can(MENU.capacity, 'write') && !can(MENU.master, 'write')) return err('Anda tidak memiliki kewenangan mengubah klasifikasi bed.', 403); await classifyBed(user, params.id, b); break;
      default: return err('Aksi tidak dikenal.');
    }
  } catch (e) { if (e.forbidden) return err('Anda tidak memiliki kewenangan untuk aksi ini.', 403); throw e; }
  return json({ ok: true });
}, [MENU.ward, MENU.ops, MENU.allocate, MENU.verify, MENU.capacity, MENU.master]);
