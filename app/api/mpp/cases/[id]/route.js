import { mppRoute, json, err, deny } from '@/lib/mpp-http';
import { body } from '@/lib/http';
import { one, tx } from '@/lib/db';
import { caseDetail, runScreening, transition, assignCase, auditQ, CLAIM_STATUS, DISCHARGE_NEEDS, claimItems, claimSummary, episodes, scopeOf } from '@/lib/mpp';

const UUID = /^[0-9a-f-]{36}$/i;
const txt = (v, n = 2000) => String(v ?? '').trim().slice(0, n);
const intOrNull = v => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
const tsOrNull = v => { if (!v) return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
const LEVEL = ['RENDAH', 'SEDANG', 'TINGGI', 'KRITIS'];
const NOTE_TYPES = ['ASSESSMENT', 'NOTE', 'INTERVENTION', 'COORDINATION', 'LOS_REASON', 'PATHWAY_REVIEW', 'UTILIZATION', 'DISCHARGE'];

export const GET = mppRoute(async (req, { user, access, params }) => {
  if (!UUID.test(params.id)) return err('ID episode tidak valid.', 400);
  // ?brief=1: ringkasan ringan untuk chip MPP di header EHR
  if (new URL(req.url).searchParams.get('brief') === '1') {
    const scope = await scopeOf(user, access);
    const { rows } = await episodes({ encounterId: params.id });
    const r = rows[0];
    if (!r) return json({ episode: null });
    if (!scope.full && !(r.team_ids?.includes(user.id) || (r.ward_unit_id && scope.units.includes(r.ward_unit_id)))) return json({ episode: null });
    return json({ episode: { active: r.active, actual_los: r.actual_los, expected_los: r.expected_los, variance: r.variance, los_state: r.los_state, case_status: r.case_status, risk_level: r.risk_level || r.auto_level, edd: r.edd, barriers_open: r.barriers_open, claim_pct: r.claim.pct } });
  }
  return json(await caseDetail(params.id, user, access));
}, ['svc.mpp.census']);

/* Aksi pada Patient Case Workspace. Hak per aksi:
   skrining/aktivasi/penugasan/penutupan → svc.mpp.census.case · catatan/hambatan/tugas/rencana pulang → svc.mpp.census (tulis)
   claim readiness → svc.mpp.census.claim atau svc.mpp.census.case */
export const POST = mppRoute(async (req, { user, access, params, can }) => {
  const enc = params.id;
  if (!UUID.test(enc)) return err('ID episode tidak valid.', 400);
  await caseDetail(enc, user, access); // validasi episode & cakupan akses
  const b = await body(req);
  const caseW = can('svc.mpp.census.case', 'write');
  const censusW = can('svc.mpp.census', 'write') || caseW;
  const claimW = can('svc.mpp.census.claim', 'write') || caseW;
  const c = await one(`SELECT * FROM mpp.case WHERE encounter_id = $1 AND status NOT IN ('CLOSED','REJECTED')`, [enc]);
  const caseId = c?.case_id || null;

  switch (b.action) {
    case 'screen': {
      if (!caseW) return deny('Skrining & validasi case hanya untuk MPP/Case Manager.');
      const manual = Array.isArray(b.manual) ? b.manual.map(x => txt(x, 30)) : [];
      const ol = LEVEL.slice(0, 3).includes(b.override_level) ? b.override_level : null;
      return json(await runScreening(enc, user, { manual, override_level: ol, override_reason: txt(b.override_reason, 500) }));
    }
    case 'transition': {
      if (!caseW) return deny('Perubahan status case hanya untuk MPP/Case Manager.');
      await transition(enc, user, { to: txt(b.to, 20), reason: txt(b.reason, 1000), outcome: txt(b.outcome, 30) || null });
      return json({ ok: true });
    }
    case 'assign': {
      if (!caseW) return deny();
      await assignCase(enc, user, intOrNull(b.user_id));
      return json({ ok: true });
    }
    case 'note': {
      if (!censusW) return deny();
      const type = NOTE_TYPES.includes(b.note_type) ? b.note_type : 'NOTE';
      const text = txt(b.body, 4000), problem = txt(b.problem, 2000), goal = txt(b.goal, 2000), plan = txt(b.plan, 2000);
      if (!text && !problem) return err('Isi catatan wajib diisi.', 400, { code: 'MPP-REQ', field: 'body' });
      const r = await tx([[`INSERT INTO mpp.note (case_id, encounter_id, note_type, category, problem, goal, plan, body, author_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING note_id`,
        [caseId, enc, type, txt(b.category, 40) || null, problem || null, goal || null, plan || null, text, user.id]], auditQ(user.id, 'NOTE_ADD', 'note', null, enc, null, { type, category: b.category || null })]);
      return json({ ok: true, id: r[0][0]?.note_id });
    }
    case 'barrier_add': {
      if (!censusW) return deny();
      const desc = txt(b.description, 2000), cat = txt(b.category, 30);
      if (!cat) return err('Pilih kategori hambatan.', 400, { code: 'MPP-REQ', field: 'category' });
      if (!desc) return err('Uraikan hambatan.', 400, { code: 'MPP-REQ', field: 'description' });
      const sev = LEVEL.includes(b.severity) ? b.severity : 'SEDANG';
      const pic = intOrNull(b.pic_user_id), unit = intOrNull(b.pic_unit_id), due = tsOrNull(b.due_at);
      const qs = [[`INSERT INTO mpp.barrier (case_id, encounter_id, category, description, severity, pic_user_id, pic_unit_id, due_at, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING barrier_id`,
        [caseId, enc, cat, desc, sev, pic, unit, due, user.id]]];
      const r = await tx(qs);
      const bid = r[0][0].barrier_id;
      const more = [auditQ(user.id, 'BARRIER_ADD', 'barrier', bid, enc, null, { category: cat, severity: sev, pic, due })];
      if (b.with_task && (pic || unit)) more.push([`INSERT INTO mpp.task (case_id, encounter_id, barrier_id, source, category, title, detail, assignee_id, unit_id, priority, due_at, created_by)
        VALUES ($1,$2,$3,'BARRIER',$4,$5,$6,$7,$8,$9,$10,$11)`, [caseId, enc, bid, cat, `Selesaikan hambatan: ${desc.slice(0, 120)}`, desc, pic, unit, sev, due, user.id]]);
      if (pic && pic !== user.id) more.push(['INSERT INTO notifications (user_id, level, title, message) VALUES ($1,$2,$3,$4)', [pic, 'info', 'MPP: hambatan ditugaskan kepada Anda', desc.slice(0, 300)]]);
      await tx(more);
      return json({ ok: true, id: bid });
    }
    case 'barrier_update': {
      if (!censusW) return deny();
      const cur = await one('SELECT * FROM mpp.barrier WHERE barrier_id = $1 AND encounter_id = $2', [b.id, enc]);
      if (!cur) return err('Hambatan tidak ditemukan.', 404);
      const st = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED'].includes(b.status) ? b.status : cur.status;
      const resolution = txt(b.resolution, 2000);
      if (['RESOLVED', 'CANCELLED'].includes(st) && !resolution && !cur.resolution) return err('Tuliskan hasil penyelesaian / alasan pembatalan.', 400, { code: 'MPP-REQ', field: 'resolution' });
      await tx([[`UPDATE mpp.barrier SET status = $2, resolution = COALESCE(NULLIF($3,''), resolution), pic_user_id = COALESCE($4, pic_user_id), due_at = COALESCE($5, due_at),
          resolved_by = CASE WHEN $2 IN ('RESOLVED','CANCELLED') THEN $6::int ELSE NULL END, resolved_at = CASE WHEN $2 IN ('RESOLVED','CANCELLED') THEN now() ELSE NULL END, updated_at = now() WHERE barrier_id = $1`,
        [cur.barrier_id, st, resolution, intOrNull(b.pic_user_id), tsOrNull(b.due_at), user.id]],
        auditQ(user.id, 'BARRIER_UPDATE', 'barrier', cur.barrier_id, enc, { status: cur.status }, { status: st, resolution })]);
      return json({ ok: true });
    }
    case 'task_add': {
      if (!censusW && !can('svc.mpp.tasks', 'write')) return deny();
      const title = txt(b.title, 300);
      if (!title) return err('Judul tugas wajib diisi.', 400, { code: 'MPP-REQ', field: 'title' });
      const pic = intOrNull(b.assignee_id), unit = intOrNull(b.unit_id);
      if (!pic && !unit) return err('Tentukan PIC atau unit penerima tugas.', 400, { code: 'MPP-REQ', field: 'assignee_id' });
      const due = tsOrNull(b.due_at) || new Date(Date.now() + 24 * 3600000).toISOString();
      const pr = LEVEL.includes(b.priority) ? b.priority : 'SEDANG';
      const src = ['MANUAL', 'CLAIM', 'DISCHARGE', 'PATHWAY', 'UTILIZATION'].includes(b.source) ? b.source : 'MANUAL';
      const r = await tx([[`INSERT INTO mpp.task (case_id, encounter_id, source, category, title, detail, assignee_id, unit_id, priority, due_at, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING task_id`,
        [caseId, enc, src, txt(b.category, 30) || 'KOORDINASI', title, txt(b.detail, 2000), pic, unit, pr, due, user.id]],
        ['INSERT INTO notifications (user_id, level, title, message) SELECT $1,$2,$3,$4 WHERE $1::int IS NOT NULL AND $1::int <> $5', [pic, 'info', 'MPP: tugas baru untuk Anda', title, user.id]]]);
      await tx([auditQ(user.id, 'TASK_ADD', 'task', r[0][0].task_id, enc, null, { title, pic, unit, priority: pr, due, source: src })]);
      return json({ ok: true, id: r[0][0].task_id });
    }
    case 'plan_save': {
      if (!censusW) return deny();
      const cur = await one('SELECT * FROM mpp.discharge_plan WHERE encounter_id = $1', [enc]);
      const edd = /^\d{4}-\d{2}-\d{2}$/.test(b.edd || '') ? b.edd : null;
      const needs = {};
      for (const [k] of DISCHARGE_NEEDS) { const n = b.needs?.[k]; if (n && (n.need || n.done || n.note)) needs[k] = { need: !!n.need, done: !!n.done, note: txt(n.note, 300) }; }
      const eddChanged = cur && String(cur.edd ? new Date(cur.edd).toISOString().slice(0, 10) : '') !== String(edd || '');
      if (eddChanged && cur.edd && !txt(b.edd_reason, 300)) return err('Tuliskan alasan perubahan estimasi tanggal pulang (EDD).', 400, { code: 'MPP-REQ', field: 'edd_reason' });
      const hist = [...(cur?.edd_history || [])];
      if (!cur || eddChanged) hist.push({ edd, at: new Date().toISOString(), by: user.id, reason: txt(b.edd_reason, 300) || (cur ? '' : 'EDD awal') });
      await tx([[`INSERT INTO mpp.discharge_plan (encounter_id, case_id, edd, needs, admin_ready, ready_for_dpjp, note, edd_history, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
          ON CONFLICT (encounter_id) DO UPDATE SET case_id = COALESCE(EXCLUDED.case_id, mpp.discharge_plan.case_id), edd = EXCLUDED.edd, needs = EXCLUDED.needs, admin_ready = EXCLUDED.admin_ready,
          ready_for_dpjp = EXCLUDED.ready_for_dpjp, note = EXCLUDED.note, edd_history = EXCLUDED.edd_history, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [enc, caseId, edd, JSON.stringify(needs), !!b.admin_ready, !!b.ready_for_dpjp, txt(b.note, 2000), JSON.stringify(hist.slice(-30)), user.id]],
        auditQ(user.id, cur ? 'DISCHARGE_PLAN_UPDATE' : 'DISCHARGE_PLAN_CREATE', 'discharge', enc, enc, cur ? { edd: cur.edd, admin_ready: cur.admin_ready, ready_for_dpjp: cur.ready_for_dpjp } : null, { edd, admin_ready: !!b.admin_ready, ready_for_dpjp: !!b.ready_for_dpjp })]);
      return json({ ok: true });
    }
    case 'claim_check': {
      if (!claimW) return deny('Konfirmasi checklist klaim untuk Casemix/MPP.');
      const code = txt(b.item_code, 30);
      const def = await one('SELECT code FROM mpp.claim_item_def WHERE code = $1', [code]);
      if (!def) return err('Item checklist tidak dikenal.', 400);
      if (b.status === 'AUTO') {
        await tx([['DELETE FROM mpp.claim_check WHERE encounter_id = $1 AND item_code = $2', [enc, code]], auditQ(user.id, 'CLAIM_CHECK_RESET', 'claim', code, enc, null, null)]);
        return json({ ok: true });
      }
      const st = ['OK', 'MISSING', 'NA'].includes(b.status) ? b.status : null;
      if (!st) return err('Status tidak valid.', 400);
      await tx([[`INSERT INTO mpp.claim_check (encounter_id, item_code, status, note, checked_by) VALUES ($1,$2,$3,$4,$5)
          ON CONFLICT (encounter_id, item_code) DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note, checked_by = EXCLUDED.checked_by, checked_at = now()`, [enc, code, st, txt(b.note, 500), user.id]],
        auditQ(user.id, 'CLAIM_CHECK', 'claim', code, enc, null, { status: st, note: txt(b.note, 500) })]);
      return json({ ok: true });
    }
    case 'claim_status': {
      if (!claimW) return deny('Status kesiapan klaim untuk Casemix/MPP.');
      if (!c) return err('Belum ada case untuk episode ini. Jalankan skrining terlebih dahulu.', 409, { code: 'MPP-NOCASE' });
      const st = Object.keys(CLAIM_STATUS).includes(b.status) ? b.status : null;
      if (!st) return err('Status tidak valid.', 400);
      if (['READY_FOR_CODING', 'READY_FOR_VERIFICATION', 'COMPLETED'].includes(st)) {
        const { rows, ctx } = await episodes({ encounterId: enc });
        const sum = claimSummary(claimItems(rows[0], ctx.defs, ctx.checks[enc] || []));
        if (sum.pct < 100) return err(`Checklist wajib belum lengkap (${sum.ok}/${sum.total}): ${sum.missing.slice(0, 3).join(', ')}.`, 409, { code: 'MPP-CLAIM-INCOMPLETE' });
      }
      if (st === 'RETURNED_FOR_CORRECTION' && !txt(b.reason, 500)) return err('Tuliskan alasan pengembalian untuk koreksi.', 400, { code: 'MPP-REQ', field: 'reason' });
      await tx([[`UPDATE mpp.case SET claim_status = $2, updated_at = now() WHERE case_id = $1`, [c.case_id, st]],
        auditQ(user.id, 'CLAIM_STATUS', 'case', c.case_id, enc, { claim_status: c.claim_status }, { claim_status: st, reason: txt(b.reason, 500) || null })]);
      return json({ ok: true });
    }
    default: return err('Aksi tidak dikenal.', 400);
  }
}, ['svc.mpp.census', 'svc.mpp.census.case', 'svc.mpp.census.claim', 'svc.mpp.tasks']);
