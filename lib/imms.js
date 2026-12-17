import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter, audit } from './worklist';

/* IMMS — Integrated Medication Management System (Blueprint IMMS v1.0).
   Prinsip: satu modul enam domain, memakai master & alur existing (cws.drug, cws.prescription, cws.allergy, reg.*).
   Kuantitas: order ≠ dilayani ≠ diserahkan ≠ diterima ≠ diberikan ≠ retur diminta ≠ retur diterima ≠ layak stok (BR-001).
   Custody perawat = diterima − diberikan − retur diterima fisik (BR-002..BR-004). Event kuantitas append-only (BR-009). */

const txt = (v, n = 2000) => String(v ?? '').trim().slice(0, n);
const qty = v => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN; };
const pick = (v, list, def = null) => (list.includes(v) ? v : def);
const ev = (actor, encounterId, patientId, resource, resourceId, action, detail = null) =>
  [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [actor, encounterId, patientId, resource, resourceId, action, detail ? JSON.stringify(detail) : null]];
const notify = (userId, level, title, message) => [`INSERT INTO notifications (user_id, level, title, message) SELECT $1,$2,$3,$4 WHERE $1::int IS NOT NULL`, [userId, level, title, message]];
/* Ledger kuantitas append-only. idem: kunci idempotensi (event ganda tidak menggandakan transaksi — BR-018) */
export const medEvent = ({ patientId, encounterId, orderItemId = null, hoiId = null, type, quantity = null, unit = '', actor, ref = '', corr, idem = null, reason = '', correctionOf = null, source = 'RME' }) =>
  [`INSERT INTO imms.medication_event (patient_id, encounter_id, order_item_id, handover_item_id, event_type, quantity, unit_code, actor_id, source_system, source_ref, correlation_id, idempotency_key, reason, correction_of)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (idempotency_key) DO NOTHING`,
  [patientId, encounterId, orderItemId, hoiId, type, quantity, txt(unit, 30), actor, source, txt(ref, 120), corr || randomUUID(), idem, txt(reason, 500), correctionOf]];

/* ---------- peran (kewenangan klinis; hak menu tetap dicek di route) ---------- */
export function roleOf(user) {
  const k = user.group_kode || '';
  if (user.group_is_system) return 'admin';
  if (/^(APOTEKER)$/.test(k)) return 'pharmacist';
  if (/^(ASISTEN_APOTEKER)$/.test(k)) return 'ttk';
  if (/^(DOKTER|PPDS)/.test(k)) return 'doctor';
  if (/^(PERAWAT|BIDAN)/.test(k)) return 'nurse';
  return 'other';
}
const need = (user, roles, what) => {
  const r = roleOf(user);
  if (r === 'admin' || roles.includes(r)) return r;
  throw new WlError(`${what} hanya dapat dilakukan oleh ${roles.map(x => ROLE_LABEL[x]).join(' / ')}.`, 403, { code: 'IMMS-ROLE' });
};
export const ROLE_LABEL = { pharmacist: 'Apoteker', ttk: 'TTK', doctor: 'Dokter', nurse: 'Perawat/Bidan', other: 'PPA lain', admin: 'Administrator' };

export const LABELS = {
  source: { wawancara: 'Wawancara pasien', keluarga: 'Keluarga', kemasan: 'Kemasan obat', resep_lama: 'Resep lama', faskes_lain: 'Faskes lain', rekam_medis: 'Rekam medis', lainnya: 'Lainnya' },
  kind: { resep: 'Obat resep', obat_luar: 'Obat luar', otc: 'Bebas (OTC)', suplemen: 'Suplemen', herbal: 'Herbal' },
  transition: { admisi: 'Admisi', transfer: 'Transfer', pulang: 'Pulang' },
  comparison: { sesuai: 'Sesuai — lanjut', tanpa_order: 'Belum tercantum di order', beda_dosis: 'Dosis/aturan berbeda', order_baru: 'Order baru' },
  classification: { no_discrepancy: 'Tidak ada perbedaan', intentional: 'Disengaja (intentional)', unintentional: 'Tidak disengaja (unintentional)', unclear: 'Belum jelas' },
  decision: { lanjut: 'Lanjutkan', ubah: 'Ubah', hentikan: 'Hentikan', tunda: 'Tunda', baru: 'Obat baru' },
  admin: { given: 'Diberikan', omitted: 'Terlewat', hold: 'Ditunda (hold)', refused: 'Ditolak pasien', unavailable: 'Obat tidak tersedia', other: 'Lainnya' },
  disposition: { reusable: 'Layak pakai (kembali stok)', quarantine: 'Karantina', not_fit: 'Tidak layak pakai', dispose: 'Dimusnahkan sesuai SOP' },
  intervention: { dosis: 'Dosis', indikasi: 'Indikasi', interaksi: 'Interaksi', duplikasi: 'Duplikasi', alergi: 'Alergi/kontraindikasi', rute: 'Rute/cara pakai', ketersediaan: 'Ketersediaan obat', administratif: 'Administratif', lainnya: 'Lainnya' },
};

/* ---------- konteks episode ---------- */
async function ctx(user, encounterId, { write = false } = {}) {
  const auth = await authorizeEncounter(user, encounterId);
  if (write && auth.e.status === 'cancelled') throw new WlError('Episode dibatalkan; dokumentasi obat baru tidak dapat ditambahkan.', 409);
  return auth;
}

/* Saldo custody per item serah-terima */
const CUSTODY_SQL = `SELECT hi.*, h.prescription_id, h.encounter_id, h.patient_id, h.created_at AS handover_at, p.number AS rx_number, hb.nama AS handover_by_name, ab.nama AS accepted_by_name,
    pi.signa, pi.route, dr.high_alert, dr.narcotic,
    COALESCE((SELECT sum(a.dose_qty) FROM imms.administration a WHERE a.handover_item_id = hi.id AND a.status = 'given' AND NOT a.voided), 0) AS given_qty,
    COALESCE((SELECT sum(r.received_qty) FROM imms.med_return r WHERE r.handover_item_id = hi.id AND r.status IN ('received','dispositioned')), 0) AS returned_qty,
    COALESCE((SELECT sum(r.requested_qty) FROM imms.med_return r WHERE r.handover_item_id = hi.id AND r.status = 'requested'), 0) AS return_pending_qty,
    (SELECT max(a.actual_at) FROM imms.administration a WHERE a.handover_item_id = hi.id AND NOT a.voided) AS last_admin_at
  FROM imms.handover_item hi JOIN imms.handover h ON h.id = hi.handover_id JOIN cws.prescription p ON p.id = h.prescription_id
  JOIN cws.prescription_item pi ON pi.id = hi.order_item_id LEFT JOIN cws.drug dr ON dr.id = pi.drug_id
  LEFT JOIN users hb ON hb.id = h.created_by LEFT JOIN users ab ON ab.id = hi.accepted_by`;
const withCustody = r => ({ ...r, custody: Math.max(0, Number(r.accepted_qty || 0) - Number(r.given_qty) - Number(r.returned_qty)),
  returnable: Math.max(0, Number(r.accepted_qty || 0) - Number(r.given_qty) - Number(r.returned_qty) - Number(r.return_pending_qty)) });

/* ================= Medication 360 per episode (Mockup B) ================= */
export async function medProfile(user, encounterId) {
  const { e, via } = await ctx(user, encounterId);
  const pid = e.patient_id;
  const [homeMeds, orders, allergies, recons, interventions, counseling, pto, meso, custody, admins, returns, events] = await Promise.all([
    q(`SELECT h.*, rb.nama AS recorded_by_name, vb.nama AS verified_by_name, eb.nama AS ended_by_name, d.high_alert
       FROM imms.home_med h LEFT JOIN users rb ON rb.id = h.recorded_by LEFT JOIN users vb ON vb.id = h.verified_by LEFT JOIN users eb ON eb.id = h.ended_by LEFT JOIN cws.drug d ON d.id = h.drug_id
       WHERE h.patient_id = $1 AND h.status <> 'entered-in-error' ORDER BY h.status = 'active' DESC, h.created_at DESC`, [pid]),
    // Order aktif episode ini (resep existing — tidak menggandakan): status belum batal
    q(`SELECT pi.id, pi.name, pi.qty, pi.unit, pi.signa, pi.route, pi.drug_id, pi.racik_no, pi.racik_form, pi.racik_qty, pi.racik_dose, pi.racik_note, p.id AS prescription_id, p.number, p.status, p.kind, p.created_at, u.nama AS prescriber_name, d.high_alert, d.narcotic
       FROM cws.prescription_item pi JOIN cws.prescription p ON p.id = pi.prescription_id LEFT JOIN users u ON u.id = p.prescriber_id LEFT JOIN cws.drug d ON d.id = pi.drug_id
       WHERE p.encounter_id = $1 AND p.status <> 'cancelled' ORDER BY p.created_at DESC, pi.seq`, [encounterId]),
    q(`SELECT id, category, substance, reaction, severity, created_at FROM cws.allergy WHERE patient_id = $1 AND status = 'active' ORDER BY category = 'nka', created_at DESC`, [pid]),
    q(`SELECT r.*, pb.nama AS performed_by_name, sb.nama AS signed_by_name,
         COALESCE((SELECT json_agg(i ORDER BY i.seq) FROM (SELECT ri.*, rb.nama AS resolved_by_name FROM imms.recon_item ri LEFT JOIN users rb ON rb.id = ri.resolved_by WHERE ri.recon_id = r.id) i), '[]') AS items
       FROM imms.reconciliation r LEFT JOIN users pb ON pb.id = r.performed_by LEFT JOIN users sb ON sb.id = r.signed_by WHERE r.encounter_id = $1 ORDER BY r.created_at DESC`, [encounterId]),
    q(`SELECT i.*, cb.nama AS created_by_name, ct.nama AS communicated_to_name, rb.nama AS responded_by_name, p.number AS rx_number
       FROM imms.intervention i LEFT JOIN users cb ON cb.id = i.created_by LEFT JOIN users ct ON ct.id = i.communicated_to LEFT JOIN users rb ON rb.id = i.responded_by
       LEFT JOIN cws.prescription p ON p.id = i.prescription_id WHERE i.encounter_id = $1 ORDER BY i.status = 'open' DESC, i.created_at DESC`, [encounterId]),
    q(`SELECT c.*, u.nama AS created_by_name FROM imms.counseling c LEFT JOIN users u ON u.id = c.created_by WHERE c.encounter_id = $1 ORDER BY c.created_at DESC`, [encounterId]),
    q(`SELECT c.*, o.nama AS owner_name, (c.status = 'active' AND c.due_at <= now()) AS overdue,
         COALESCE((SELECT json_agg(x ORDER BY x.observed_at DESC) FROM (SELECT ob.*, u.nama AS recorded_by_name FROM imms.pto_obs ob LEFT JOIN users u ON u.id = ob.recorded_by WHERE ob.case_id = c.id) x), '[]') AS observations
       FROM imms.pto_case c LEFT JOIN users o ON o.id = c.owner_id WHERE c.encounter_id = $1 ORDER BY c.status = 'active' DESC, c.due_at`, [encounterId]),
    q(`SELECT m.*, u.nama AS created_by_name, o.nama AS owner_name FROM imms.meso m LEFT JOIN users u ON u.id = m.created_by LEFT JOIN users o ON o.id = m.owner_id WHERE m.encounter_id = $1 ORDER BY m.created_at DESC`, [encounterId]),
    q(`${CUSTODY_SQL} WHERE h.encounter_id = $1 ORDER BY hi.status = 'pending' DESC, h.created_at DESC`, [encounterId]),
    q(`SELECT a.*, u.nama AS performer_name, dc.nama AS double_check_name FROM imms.administration a LEFT JOIN users u ON u.id = a.performer_id LEFT JOIN users dc ON dc.id = a.double_check_by
       WHERE a.encounter_id = $1 ORDER BY a.actual_at DESC LIMIT 300`, [encounterId]),
    q(`SELECT r.*, rq.nama AS requested_by_name, rc.nama AS received_by_name, ds.nama AS disp_by_name FROM imms.med_return r LEFT JOIN users rq ON rq.id = r.requested_by
       LEFT JOIN users rc ON rc.id = r.received_by LEFT JOIN users ds ON ds.id = r.disp_by WHERE r.encounter_id = $1 ORDER BY r.requested_at DESC`, [encounterId]),
    q(`SELECT m.id, m.event_type, m.quantity, m.unit_code, m.order_item_id, m.handover_item_id, m.occurred_at, m.source_ref, m.reason, m.correction_of, m.correlation_id, u.nama AS actor_name
       FROM imms.medication_event m LEFT JOIN users u ON u.id = m.actor_id WHERE m.encounter_id = $1 ORDER BY m.occurred_at DESC LIMIT 400`, [encounterId]),
  ]);
  await audit(user.id, 'IMMS_VIEW', { patientId: pid, encounterId, resource: 'medication_profile' });
  const cust = custody.map(withCustody);
  const openDisc = recons.flatMap(r => r.items).filter(i => i.status === 'open' && i.comparison !== 'sesuai').length;
  return {
    encounter: { id: encounterId, patient_id: pid, status: e.status, encounter_class: e.encounter_class }, access: via, role: roleOf(user),
    home_meds: homeMeds, orders, allergies, reconciliations: recons, interventions, counseling, pto, meso, custody: cust, administrations: admins, returns, events,
    summary: {
      home_active: homeMeds.filter(h => h.status === 'active').length, orders_active: orders.filter(o => o.status !== 'dispensed' || o.kind !== 'pulang').length,
      discrepancy_open: openDisc, handover_pending: cust.filter(c => c.status === 'pending').length, custody_items: cust.filter(c => c.custody > 0).length,
      pto_active: pto.filter(c => c.status === 'active').length, pto_overdue: pto.filter(c => c.overdue).length,
      meso_open: meso.filter(m => m.status === 'open').length, interventions_open: interventions.filter(i => i.status === 'open').length,
      high_alert: orders.some(o => o.high_alert) || cust.some(c => c.high_alert && c.custody > 0),
      recon_admisi_signed: recons.some(r => r.transition === 'admisi' && r.status === 'signed'),
    },
    labels: LABELS,
  };
}

/* ================= Aksi per episode ================= */
export async function encounterAction(user, encounterId, b = {}) {
  const { e } = await ctx(user, encounterId, { write: true });
  const pid = e.patient_id;
  const a = String(b.action || '');
  const H = ACTIONS[a];
  if (!H) throw new WlError('Aksi tidak dikenal.');
  const out = await H({ user, e, pid, encounterId, b });
  await audit(user.id, `IMMS_${a.toUpperCase().replace(/\./g, '_')}`, { patientId: pid, encounterId, resource: a.split('.')[0] });
  return out || { ok: true };
}

const ACTIONS = {
  /* ---- D01 bank obat / BPMH ---- */
  'home.add': async ({ user, pid, encounterId, b }) => {
    need(user, ['pharmacist', 'ttk', 'doctor', 'nurse'], 'Pencatatan riwayat obat');
    const name = txt(b.name, 200);
    if (name.length < 2) throw new WlError('Nama obat wajib diisi.', 400, { field: 'name' });
    const source = pick(b.source, Object.keys(LABELS.source));
    if (!source) throw new WlError('Pilih sumber informasi obat (provenance).', 400, { field: 'source' });
    const drug = b.drug_id ? await one(`SELECT id FROM cws.drug WHERE id = $1`, [b.drug_id]) : null;
    const id = randomUUID();
    await tx([[`INSERT INTO imms.home_med (id, patient_id, encounter_id, drug_id, name, strength, dose, route, frequency, indication, last_taken, adherence, kind, source, source_note, recorded_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [id, pid, encounterId, drug?.id || null, name, txt(b.strength, 60), txt(b.dose, 60), txt(b.route, 30), txt(b.frequency, 60), txt(b.indication, 200), txt(b.last_taken, 60),
        pick(b.adherence, ['patuh', 'tidak_patuh', 'tidak_diketahui'], 'tidak_diketahui'), pick(b.kind, Object.keys(LABELS.kind), 'resep'), source, txt(b.source_note, 200), user.id]],
      ev(user.id, encounterId, pid, 'home_med', id, 'CREATE', { name, source })]);
    return { id };
  },
  'home.verify': async ({ user, pid, encounterId, b }) => {
    need(user, ['pharmacist', 'doctor'], 'Verifikasi riwayat obat');
    const h = await one(`SELECT * FROM imms.home_med WHERE id = $1 AND patient_id = $2`, [b.id, pid]);
    if (!h) throw new WlError('Data obat tidak ditemukan.', 404);
    await tx([[`UPDATE imms.home_med SET verified_by = $2, verified_at = now() WHERE id = $1`, [h.id, user.id]], ev(user.id, encounterId, pid, 'home_med', h.id, 'VERIFY')]);
  },
  'home.end': async ({ user, pid, encounterId, b }) => {
    need(user, ['pharmacist', 'ttk', 'doctor', 'nurse'], 'Perubahan riwayat obat');
    const status = b.status === 'entered-in-error' ? 'entered-in-error' : 'stopped';
    const reason = txt(b.reason, 300);
    if (!reason) throw new WlError('Tuliskan alasan.', 400, { field: 'reason' });
    const h = await one(`SELECT * FROM imms.home_med WHERE id = $1 AND patient_id = $2 AND status = 'active'`, [b.id, pid]);
    if (!h) throw new WlError('Data obat tidak ditemukan atau sudah tidak aktif.', 404);
    await tx([[`UPDATE imms.home_med SET status = $2, ended_by = $3, ended_at = now(), end_reason = $4 WHERE id = $1`, [h.id, status, user.id, reason]],
      ev(user.id, encounterId, pid, 'home_med', h.id, status === 'stopped' ? 'STOP' : 'ENTERED_IN_ERROR', { reason })]);
  },

  /* ---- D02 rekonsiliasi: BPMH vs order aktif (FR-005, FR-006) ---- */
  'recon.create': async ({ user, e, pid, encounterId, b }) => {
    need(user, ['pharmacist', 'doctor'], 'Rekonsiliasi obat');
    const transition = pick(b.transition, ['admisi', 'transfer', 'pulang']);
    if (!transition) throw new WlError('Pilih jenis transisi.');
    const open = await one(`SELECT id FROM imms.reconciliation WHERE encounter_id = $1 AND transition = $2 AND status <> 'signed'`, [encounterId, transition]);
    if (open) throw new WlError(`Rekonsiliasi ${LABELS.transition[transition].toLowerCase()} masih terbuka — selesaikan yang ada lebih dulu.`, 409, { id: open.id });
    const home = await q(`SELECT * FROM imms.home_med WHERE patient_id = $1 AND status = 'active' ORDER BY created_at`, [pid]);
    // pulang: order = resep pulang; admisi/transfer: order aktif episode (bukan resep pulang)
    const orders = await q(`SELECT pi.* FROM cws.prescription_item pi JOIN cws.prescription p ON p.id = pi.prescription_id
      WHERE p.encounter_id = $1 AND p.status <> 'cancelled' AND (($2 = 'pulang') = (p.kind = 'pulang')) ORDER BY p.created_at, pi.seq`, [encounterId, transition]);
    const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const key = s => norm(s).split(' ').find(w => w.length >= 4) || norm(s);
    const used = new Set();
    const items = [];
    for (const h of home) {
      const o = orders.find(x => !used.has(x.id) && ((h.drug_id && x.drug_id === h.drug_id) || key(x.name) === key(h.name) || norm(x.name).includes(key(h.name))));
      const homeText = [h.name, h.strength, h.dose, h.frequency].filter(Boolean).join(' · ');
      if (o) {
        used.add(o.id);
        const same = norm(o.signa).replace(/\s/g, '') === norm(`${h.dose} ${h.frequency}`).replace(/\s/g, '') || (!h.dose && !h.frequency);
        items.push({ home: h.id, order: o.id, name: h.name, homeText, orderText: [o.name, o.signa].filter(Boolean).join(' · '), cmp: same ? 'sesuai' : 'beda_dosis' });
      } else items.push({ home: h.id, order: null, name: h.name, homeText, orderText: '', cmp: 'tanpa_order' });
    }
    for (const o of orders.filter(x => !used.has(x.id))) items.push({ home: null, order: o.id, name: o.name, homeText: '', orderText: [o.name, o.signa].filter(Boolean).join(' · '), cmp: 'order_baru' });
    const id = randomUUID();
    const qs = [[`INSERT INTO imms.reconciliation (id, encounter_id, patient_id, transition, status, performed_by, note) VALUES ($1,$2,$3,$4,'in_review',$5,$6)`, [id, encounterId, pid, transition, user.id, txt(b.note, 1000)]]];
    items.forEach((it, i) => qs.push([`INSERT INTO imms.recon_item (recon_id, home_med_id, order_item_id, name, home_text, order_text, comparison, classification, decision, status, resolved_by, resolved_at, seq)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [id, it.home, it.order, it.name, txt(it.homeText, 200), txt(it.orderText, 200), it.cmp,
      it.cmp === 'sesuai' ? 'no_discrepancy' : null, it.cmp === 'sesuai' ? 'lanjut' : null, it.cmp === 'sesuai' ? 'resolved' : 'open', it.cmp === 'sesuai' ? user.id : null, it.cmp === 'sesuai' ? new Date() : null, i]]));
    qs.push(ev(user.id, encounterId, pid, 'reconciliation', id, 'CREATE', { transition, items: items.length, discrepancies: items.filter(x => x.cmp !== 'sesuai').length }));
    await tx(qs);
    return { id, items: items.length, discrepancies: items.filter(x => x.cmp !== 'sesuai').length, empty: !home.length };
  },
  'recon.item': async ({ user, pid, encounterId, b }) => {
    const role = need(user, ['pharmacist', 'doctor'], 'Keputusan rekonsiliasi');
    const it = await one(`SELECT ri.*, r.status AS recon_status, r.encounter_id FROM imms.recon_item ri JOIN imms.reconciliation r ON r.id = ri.recon_id WHERE ri.id = $1`, [b.id]);
    if (!it || it.encounter_id !== encounterId) throw new WlError('Item rekonsiliasi tidak ditemukan.', 404);
    if (it.recon_status === 'signed') throw new WlError('Rekonsiliasi sudah ditandatangani; buat rekonsiliasi baru untuk perubahan.', 409);
    const classification = pick(b.classification, Object.keys(LABELS.classification));
    const decision = pick(b.decision, Object.keys(LABELS.decision));
    const assignee = pick(b.assignee, ['dokter', 'apoteker', 'unit']);
    const clarification = txt(b.clarification, 1000), responder = txt(b.responder, 120);
    const resolve = !!b.resolve;
    // BR-010: discrepancy tidak ditutup tanpa keputusan & dokumentasi; BR-011: perubahan terapi oleh prescriber berwenang
    if (resolve) {
      if (!classification || !decision) throw new WlError('Tentukan klasifikasi dan keputusan sebelum menutup perbedaan.', 400);
      if (classification !== 'no_discrepancy' && !clarification) throw new WlError('Catat hasil klarifikasi (dasar keputusan) sebelum menutup perbedaan.', 400, { field: 'clarification' });
      if (['ubah', 'hentikan', 'baru', 'tunda'].includes(decision) && role !== 'doctor' && role !== 'admin' && !responder) throw new WlError('Keputusan perubahan terapi ditetapkan prescriber — isi nama dokter yang memutuskan.', 400, { field: 'responder' });
    }
    const due = b.due_at && !Number.isNaN(Date.parse(b.due_at)) ? new Date(b.due_at) : null;
    await tx([[`UPDATE imms.recon_item SET classification = $2, decision = $3, assignee = $4, clarification = $5, responder = $6, due_at = $7,
        status = CASE WHEN $8 THEN 'resolved' ELSE 'open' END, resolved_by = CASE WHEN $8 THEN $9::int END, resolved_at = CASE WHEN $8 THEN now() END WHERE id = $1`,
      [it.id, classification, decision, assignee, clarification, responder || (role === 'doctor' ? user.nama : ''), due, resolve, user.id]],
    [`UPDATE imms.reconciliation SET status = CASE WHEN EXISTS (SELECT 1 FROM imms.recon_item WHERE recon_id = $1 AND status = 'open')
        THEN (CASE WHEN EXISTS (SELECT 1 FROM imms.recon_item WHERE recon_id = $1 AND status = 'open' AND assignee IS NOT NULL) THEN 'pending_clarification' ELSE 'in_review' END) ELSE 'resolved' END WHERE id = $1 AND status <> 'signed'`, [it.recon_id]],
    ev(user.id, encounterId, pid, 'reconciliation', it.recon_id, resolve ? 'ITEM_RESOLVE' : 'ITEM_UPDATE', { item: it.name, classification, decision })]);
  },
  'recon.sign': async ({ user, pid, encounterId, b }) => {
    need(user, ['pharmacist', 'doctor'], 'Penandatanganan rekonsiliasi');
    const r = await one(`SELECT * FROM imms.reconciliation WHERE id = $1 AND encounter_id = $2`, [b.id, encounterId]);
    if (!r) throw new WlError('Rekonsiliasi tidak ditemukan.', 404);
    if (r.status === 'signed') throw new WlError('Rekonsiliasi sudah ditandatangani.', 409);
    const open = await one(`SELECT count(*)::int AS n FROM imms.recon_item WHERE recon_id = $1 AND status = 'open'`, [r.id]);
    if (open.n) throw new WlError(`${open.n} perbedaan belum diputuskan. Selesaikan semua perbedaan sebelum menandatangani.`, 409, { code: 'IMMS-OPEN-DISC' });
    await tx([[`UPDATE imms.reconciliation SET status = 'signed', signed_by = $2, signed_at = now(), note = CASE WHEN $3 <> '' THEN $3 ELSE note END WHERE id = $1`, [r.id, user.id, txt(b.note, 1000)]],
      ev(user.id, encounterId, pid, 'reconciliation', r.id, 'SIGN', { transition: r.transition }),
      medEvent({ patientId: pid, encounterId, type: 'reconciliation.completed', actor: user.id, ref: r.id, corr: r.id, idem: `recon-sign:${r.id}` })]);
  },

  /* ---- D03 intervensi (dokter merespons; apoteker menutup dengan outcome) & PIO/KIE ---- */
  'intervention.add': async ({ user, pid, encounterId, b }) => {
    need(user, ['pharmacist'], 'Intervensi farmasi');
    const problem = txt(b.problem, 1000);
    if (problem.length < 5) throw new WlError('Uraikan masalah terkait obat.', 400, { field: 'problem' });
    let rx = null;
    if (b.prescription_id) rx = await one(`SELECT id, prescriber_id, number FROM cws.prescription WHERE id = $1 AND encounter_id = $2`, [b.prescription_id, encounterId]);
    const to = Number(b.communicated_to) || rx?.prescriber_id || null;
    const id = randomUUID();
    await tx([[`INSERT INTO imms.intervention (id, encounter_id, patient_id, prescription_id, order_item_id, category, problem, recommendation, communicated_to, channel, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [id, encounterId, pid, rx?.id || null, b.order_item_id || null, pick(b.category, Object.keys(LABELS.intervention), 'lainnya'),
      problem, txt(b.recommendation, 1000), to, pick(b.channel, ['rme', 'telepon', 'langsung', 'lainnya'], 'rme'), user.id]],
    ev(user.id, encounterId, pid, 'intervention', id, 'CREATE', { category: b.category }),
    notify(to, 'warning', 'Rekomendasi farmasi menunggu respons', `${rx ? `Resep ${rx.number}: ` : ''}${problem.slice(0, 160)}`)]);
    return { id };
  },
  'intervention.respond': async ({ user, pid, encounterId, b }) => {
    need(user, ['doctor'], 'Respons rekomendasi farmasi');
    const i = await one(`SELECT * FROM imms.intervention WHERE id = $1 AND encounter_id = $2`, [b.id, encounterId]);
    if (!i) throw new WlError('Intervensi tidak ditemukan.', 404);
    if (i.status !== 'open') throw new WlError('Intervensi sudah ditutup.', 409);
    const response = pick(b.response, ['accepted', 'modified', 'rejected']);
    if (!response) throw new WlError('Pilih respons: diterima, dimodifikasi, atau ditolak.');
    if (response !== 'accepted' && !txt(b.note)) throw new WlError('Tuliskan alasan/penyesuaian.', 400, { field: 'note' });
    await tx([[`UPDATE imms.intervention SET response = $2, response_note = $3, responded_by = $4, responded_at = now() WHERE id = $1`, [i.id, response, txt(b.note, 1000), user.id]],
      ev(user.id, encounterId, pid, 'intervention', i.id, 'RESPOND', { response }),
      notify(i.created_by, 'info', 'Respons dokter atas rekomendasi farmasi', `${{ accepted: 'Diterima', modified: 'Dimodifikasi', rejected: 'Ditolak' }[response]}${b.note ? `: ${txt(b.note, 160)}` : ''}`)]);
  },
  'intervention.close': async ({ user, pid, encounterId, b }) => closeIntervention(user, b, encounterId, pid),
  'counseling.add': async ({ user, pid, encounterId, b }) => {
    need(user, ['pharmacist', 'ttk'], 'PIO/KIE');
    const topics = (Array.isArray(b.topics) ? b.topics : []).map(t => txt(t, 40)).filter(Boolean).slice(0, 12);
    const planned = b.status === 'planned';
    if (!planned && !topics.length) throw new WlError('Pilih minimal satu topik edukasi.', 400, { field: 'topics' });
    if (!txt(b.medications)) throw new WlError('Sebutkan obat yang diedukasi.', 400, { field: 'medications' });
    const fu = b.follow_up_at && !Number.isNaN(Date.parse(b.follow_up_at)) ? new Date(b.follow_up_at) : null;
    const id = randomUUID();
    await tx([[`INSERT INTO imms.counseling (id, encounter_id, patient_id, trigger, medications, topics, method, recipient, teach_back, note, follow_up, follow_up_at, status, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [id, encounterId, pid,
      pick(b.trigger, ['obat_baru', 'perubahan', 'high_alert', 'cara_khusus', 'pulang', 'penyerahan', 'permintaan', 'lainnya'], 'lainnya'), txt(b.medications, 500), topics,
      pick(b.method, ['lisan', 'tertulis', 'demonstrasi', 'video', 'lainnya'], 'lisan'), pick(b.recipient, ['pasien', 'keluarga', 'pendamping'], 'pasien'),
      planned ? 'tidak_dilakukan' : pick(b.teach_back, ['berhasil', 'sebagian', 'gagal', 'tidak_dilakukan'], 'tidak_dilakukan'), txt(b.note, 1000), txt(b.follow_up, 500), fu, planned ? 'planned' : 'done', user.id]],
    ev(user.id, encounterId, pid, 'counseling', id, planned ? 'PLAN' : 'CREATE', { topics: topics.length })]);
    return { id };
  },
  'counseling.done': async ({ user, pid, encounterId, b }) => {
    need(user, ['pharmacist', 'ttk'], 'PIO/KIE');
    const c = await one(`SELECT * FROM imms.counseling WHERE id = $1 AND encounter_id = $2 AND status = 'planned'`, [b.id, encounterId]);
    if (!c) throw new WlError('Jadwal PIO/KIE tidak ditemukan.', 404);
    const topics = (Array.isArray(b.topics) ? b.topics : []).map(t => txt(t, 40)).filter(Boolean).slice(0, 12);
    if (!topics.length) throw new WlError('Pilih minimal satu topik edukasi.', 400);
    await tx([[`UPDATE imms.counseling SET status = 'done', topics = $2, teach_back = $3, note = $4, method = $5, created_at = now() WHERE id = $1`,
      [c.id, topics, pick(b.teach_back, ['berhasil', 'sebagian', 'gagal', 'tidak_dilakukan'], 'tidak_dilakukan'), txt(b.note, 1000), pick(b.method, ['lisan', 'tertulis', 'demonstrasi', 'video', 'lainnya'], c.method)]],
      ev(user.id, encounterId, pid, 'counseling', c.id, 'DONE')]);
  },

  /* ---- D06 PTO & dugaan ESO ---- */
  'pto.add': async ({ user, pid, encounterId, b }) => {
    need(user, ['pharmacist', 'doctor'], 'Pemantauan terapi obat');
    const problem = txt(b.problem, 1000), parameter = txt(b.parameter, 120);
    if (!problem || !parameter) throw new WlError('Masalah terkait obat dan parameter pemantauan wajib diisi.', 400);
    const hours = Math.min(720, Math.max(1, Number(b.interval_hours) || 24));
    const id = randomUUID();
    await tx([[`INSERT INTO imms.pto_case (id, encounter_id, patient_id, problem, goal, parameter, target, baseline, data_source, medications, interval_hours, due_at, owner_id, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now() + make_interval(hours => $11), $12, $12)`,
      [id, encounterId, pid, problem, txt(b.goal, 500), parameter, txt(b.target, 120), txt(b.baseline, 120), txt(b.data_source, 60), txt(b.medications, 500), hours, user.id]],
    ev(user.id, encounterId, pid, 'pto', id, 'CREATE', { parameter })]);
    return { id };
  },
  'pto.obs': async ({ user, pid, encounterId, b }) => {
    need(user, ['pharmacist', 'doctor', 'nurse'], 'Hasil pemantauan');
    const c = await one(`SELECT * FROM imms.pto_case WHERE id = $1 AND encounter_id = $2 AND status = 'active'`, [b.id, encounterId]);
    if (!c) throw new WlError('Kasus PTO aktif tidak ditemukan.', 404);
    const evaluation = pick(b.evaluation, ['tercapai', 'belum', 'memburuk']);
    if (!txt(b.value) || !evaluation) throw new WlError('Isi nilai/hasil dan evaluasi.', 400);
    await tx([[`INSERT INTO imms.pto_obs (case_id, value, evaluation, recommendation, recorded_by) VALUES ($1,$2,$3,$4,$5)`, [c.id, txt(b.value, 120), evaluation, txt(b.recommendation, 1000), user.id]],
      [`UPDATE imms.pto_case SET due_at = now() + make_interval(hours => interval_hours) WHERE id = $1`, [c.id]],
      ev(user.id, encounterId, pid, 'pto', c.id, 'OBSERVATION', { evaluation })]);
  },
  'pto.close': async ({ user, pid, encounterId, b }) => {
    need(user, ['pharmacist', 'doctor'], 'Penutupan PTO');
    const c = await one(`SELECT * FROM imms.pto_case WHERE id = $1 AND encounter_id = $2 AND status = 'active'`, [b.id, encounterId]);
    if (!c) throw new WlError('Kasus PTO aktif tidak ditemukan.', 404);
    if (!txt(b.note)) throw new WlError('Tuliskan kesimpulan/tindak lanjut.', 400, { field: 'note' });
    await tx([[`UPDATE imms.pto_case SET status = 'closed', close_note = $2, closed_at = now() WHERE id = $1`, [c.id, txt(b.note, 1000)]], ev(user.id, encounterId, pid, 'pto', c.id, 'CLOSE')]);
  },
  'meso.add': async ({ user, pid, encounterId, b }) => {
    need(user, ['pharmacist', 'ttk', 'doctor', 'nurse'], 'Pelaporan dugaan ESO');
    const suspect = txt(b.suspect, 500), description = txt(b.description, 2000);
    if (!suspect || !description) throw new WlError('Obat tersangka dan deskripsi reaksi wajib diisi.', 400);
    const seriousness = pick(b.seriousness, ['tidak_serius', 'serius'], 'tidak_serius');
    if (seriousness === 'serius' && !txt(b.serious_criteria)) throw new WlError('Pilih kriteria serius.', 400, { field: 'serious_criteria' });
    const id = randomUUID();
    await tx([[`INSERT INTO imms.meso (id, encounter_id, patient_id, suspect, concomitant, drug_started, onset, description, seriousness, serious_criteria, action, outcome, owner_id, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13)`, [id, encounterId, pid, suspect, txt(b.concomitant, 500), txt(b.drug_started, 40), txt(b.onset, 40), description,
      seriousness, txt(b.serious_criteria, 120), pick(b.act, ['lanjut', 'kurangi_dosis', 'hentikan', 'ganti', 'lainnya'], 'lanjut'),
      pick(b.outcome, ['sembuh', 'membaik', 'belum_sembuh', 'gejala_sisa', 'meninggal', 'tidak_diketahui'], 'belum_sembuh'), user.id]],
    ev(user.id, encounterId, pid, 'meso', id, 'CREATE', { seriousness })]);
    return { id };
  },
  'meso.update': async ({ user, pid, encounterId, b }) => {
    need(user, ['pharmacist'], 'Tindak lanjut laporan ESO');
    const m = await one(`SELECT * FROM imms.meso WHERE id = $1 AND encounter_id = $2`, [b.id, encounterId]);
    if (!m) throw new WlError('Laporan tidak ditemukan.', 404);
    const close = !!b.close;
    await tx([[`UPDATE imms.meso SET outcome = COALESCE($2, outcome), report_status = COALESCE($3, report_status), status = CASE WHEN $4 THEN 'closed' ELSE status END, updated_at = now() WHERE id = $1`,
      [m.id, pick(b.outcome, ['sembuh', 'membaik', 'belum_sembuh', 'gejala_sisa', 'meninggal', 'tidak_diketahui']), pick(b.report_status, ['draft', 'internal', 'bpom']), close]],
    ev(user.id, encounterId, pid, 'meso', m.id, close ? 'CLOSE' : 'UPDATE', { report_status: b.report_status, outcome: b.outcome })]);
  },

  /* ---- D04 serah-terima, eMAR, retur ---- */
  'handover.accept': async ({ user, pid, encounterId, b }) => {
    need(user, ['nurse'], 'Penerimaan obat di ruangan');
    const items = Array.isArray(b.items) ? b.items.slice(0, 50) : [];
    if (!items.length) throw new WlError('Pilih item yang diterima.');
    const qs = [];
    for (const x of items) {
      const hi = await one(`SELECT hi.*, h.encounter_id, h.prescription_id FROM imms.handover_item hi JOIN imms.handover h ON h.id = hi.handover_id WHERE hi.id = $1`, [x.id]);
      if (!hi || hi.encounter_id !== encounterId) throw new WlError('Item serah-terima tidak ditemukan.', 404);
      if (hi.status !== 'pending') throw new WlError(`${hi.name} sudah dikonfirmasi.`, 409);
      const acc = qty(x.accepted_qty), ho = Number(hi.handover_qty);
      // BR-002/BR-003: hanya jumlah diterima yang menambah custody; jumlah ditolak tidak masuk custody (wajib alasan)
      if (!Number.isFinite(acc) || acc < 0 || acc > ho) throw new WlError(`Jumlah diterima ${hi.name} harus 0–${ho}.`, 400);
      const rej = Math.round((ho - acc) * 100) / 100;
      if (rej > 0 && !txt(x.reason)) throw new WlError(`Tuliskan alasan ${rej} ${hi.unit} ${hi.name} tidak diterima.`, 400, { field: 'reason', id: hi.id });
      const st = acc === ho ? 'accepted' : acc === 0 ? 'rejected' : 'partial';
      const corr = hi.handover_id;
      qs.push([`UPDATE imms.handover_item SET accepted_qty = $2, rejected_qty = $3, reject_reason = $4, status = $5, accepted_by = $6, accepted_at = now() WHERE id = $1 AND status = 'pending'`,
        [hi.id, acc, rej, txt(x.reason, 200), st, user.id]]);
      if (acc > 0) qs.push(medEvent({ patientId: pid, encounterId, orderItemId: hi.order_item_id, hoiId: hi.id, type: 'handover.accepted', quantity: acc, unit: hi.unit, actor: user.id, ref: hi.id, corr, idem: `hoi-acc:${hi.id}` }));
      if (rej > 0) qs.push(medEvent({ patientId: pid, encounterId, orderItemId: hi.order_item_id, hoiId: hi.id, type: 'handover.rejected', quantity: rej, unit: hi.unit, actor: user.id, ref: hi.id, corr, idem: `hoi-rej:${hi.id}`, reason: txt(x.reason, 200) }));
      qs.push(ev(user.id, encounterId, pid, 'handover', hi.handover_id, st === 'accepted' ? 'ACCEPT' : st === 'partial' ? 'PARTIAL_ACCEPT' : 'REJECT', { item: hi.name, accepted: acc, rejected: rej }));
    }
    await tx(qs);
  },
  'admin.record': async ({ user, pid, encounterId, b }) => {
    need(user, ['nurse'], 'Pencatatan pemberian obat');
    const status = pick(b.status, Object.keys(LABELS.admin));
    if (!status) throw new WlError('Pilih status pemberian.');
    const rows = await q(`${CUSTODY_SQL} WHERE hi.id = $1`, [b.handover_item_id]);
    const hi = rows[0] && withCustody(rows[0]);
    if (!hi || hi.encounter_id !== encounterId) throw new WlError('Item obat tidak ditemukan di ruangan ini.', 404);
    const dose = status === 'given' ? qty(b.dose_qty) : 0;
    let checks = b.checks || {};
    let bcmaUse = null;
    if (status === 'given') { // BCMA (SIM-Farmasi v0.107.0): pindai gelang + etiket menjadi bukti "benar pasien" & "benar obat"; mode wajib → harus ada pindai atau alasan
      const g = await (await import('./inv-bcma')).gate(user, hi, b);
      if (g) { checks = { ...checks, ...g.evidence }; bcmaUse = g.use; }
    }
    if (status === 'given') {
      // BR-014: verifikasi pasien, obat, dosis, rute, waktu sebelum pemberian
      const miss = ['pasien', 'obat', 'dosis', 'rute', 'waktu'].filter(k => !checks[k]);
      if (miss.length) throw new WlError(`Lengkapi verifikasi: ${miss.join(', ')}.`, 400, { code: 'IMMS-5R' });
      if (!Number.isFinite(dose) || dose <= 0) throw new WlError('Isi dosis yang diberikan.', 400, { field: 'dose_qty' });
      if (dose > hi.custody) throw new WlError(`Dosis melebihi saldo obat di ruangan (${hi.custody} ${hi.unit}). Terima obat dari farmasi lebih dulu.`, 409, { code: 'IMMS-CUSTODY' });
    } else if (!txt(b.reason)) throw new WlError('Tuliskan alasan obat tidak diberikan.', 400, { field: 'reason' });
    let dc = null;
    if (status === 'given' && (hi.high_alert || hi.narcotic)) {
      // Independent double-check untuk high-alert/narkotika: petugas kedua berbeda (username/NIP)
      const ident = txt(b.double_check, 100);
      if (!ident) throw new WlError('Obat high-alert/narkotika: isi username/NIP petugas kedua untuk double-check.', 400, { field: 'double_check', code: 'IMMS-DC' });
      dc = await one(`SELECT id, nama FROM users WHERE active AND (lower(username) = lower($1) OR (nip <> '' AND nip = $1)) LIMIT 1`, [ident]);
      if (!dc || dc.id === user.id) throw new WlError('Petugas double-check harus akun aktif yang berbeda dari pemberi obat.', 400, { field: 'double_check' });
    }
    const at = b.actual_at && !Number.isNaN(Date.parse(b.actual_at)) ? new Date(b.actual_at) : new Date();
    if (at > new Date(Date.now() + 5 * 60000)) throw new WlError('Waktu pemberian tidak boleh di masa depan.', 400, { field: 'actual_at' });
    const id = randomUUID();
    const sch = b.scheduled_at && !Number.isNaN(Date.parse(b.scheduled_at)) ? new Date(b.scheduled_at) : null;
    await tx([[`INSERT INTO imms.administration (id, encounter_id, patient_id, handover_item_id, order_item_id, name, dose_qty, unit, route, scheduled_at, actual_at, status, reason, checks, double_check_by, performer_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`, [id, encounterId, pid, hi.id, hi.order_item_id, hi.name, dose || 0, hi.unit, txt(b.route || hi.route, 30), sch, at, status, txt(b.reason, 300), JSON.stringify(checks), dc?.id || null, user.id]],
      medEvent({ patientId: pid, encounterId, orderItemId: hi.order_item_id, hoiId: hi.id, type: status === 'given' ? 'administration.given' : `administration.${status}`, quantity: status === 'given' ? dose : 0, unit: hi.unit, actor: user.id, ref: id, corr: hi.handover_id, idem: `adm:${id}`, reason: txt(b.reason, 300) }),
      ev(user.id, encounterId, pid, 'administration', id, status.toUpperCase(), { item: hi.name, dose, double_check: dc?.nama || null }), ...(bcmaUse ? [bcmaUse] : [])]);
    return { id };
  },
  'admin.void': async ({ user, pid, encounterId, b }) => {
    need(user, ['nurse'], 'Koreksi pemberian obat');
    const a = await one(`SELECT a.*, hi.handover_id FROM imms.administration a LEFT JOIN imms.handover_item hi ON hi.id = a.handover_item_id WHERE a.id = $1 AND a.encounter_id = $2`, [b.id, encounterId]);
    if (!a || a.voided) throw new WlError('Catatan pemberian tidak ditemukan atau sudah dikoreksi.', 404);
    if (!txt(b.reason)) throw new WlError('Alasan koreksi wajib diisi.', 400, { field: 'reason' });
    if (a.performer_id !== user.id && roleOf(user) !== 'admin') throw new WlError('Koreksi hanya oleh petugas yang mencatat.', 403);
    const orig = await one(`SELECT id FROM imms.medication_event WHERE idempotency_key = $1`, [`adm:${a.id}`]);
    // BR-009: catatan asal tidak dihapus — ditandai voided + event koreksi (kuantitas negatif) di ledger
    await tx([[`UPDATE imms.administration SET voided = true WHERE id = $1`, [a.id]],
      medEvent({ patientId: pid, encounterId, orderItemId: a.order_item_id, hoiId: a.handover_item_id, type: 'administration.corrected', quantity: a.status === 'given' ? -Number(a.dose_qty) : 0, unit: a.unit, actor: user.id, ref: a.id, corr: a.handover_id || a.id, idem: `adm-void:${a.id}`, reason: txt(b.reason, 300), correctionOf: orig?.id || null }),
      ev(user.id, encounterId, pid, 'administration', a.id, 'CORRECTION', { reason: txt(b.reason, 300) })]);
  },
  'return.request': async ({ user, pid, encounterId, b }) => {
    need(user, ['nurse'], 'Pengajuan retur obat');
    const rows = await q(`${CUSTODY_SQL} WHERE hi.id = $1`, [b.handover_item_id]);
    const hi = rows[0] && withCustody(rows[0]);
    if (!hi || hi.encounter_id !== encounterId) throw new WlError('Item obat tidak ditemukan.', 404);
    const n = qty(b.qty);
    if (!Number.isFinite(n) || n <= 0) throw new WlError('Isi jumlah retur.', 400, { field: 'qty' });
    if (n > hi.returnable) throw new WlError(`Jumlah retur melebihi saldo yang dapat diretur (${hi.returnable} ${hi.unit}).`, 409);
    if (!txt(b.reason)) throw new WlError('Pilih/tuliskan alasan retur.', 400, { field: 'reason' });
    const id = randomUUID();
    // BR-004: pengajuan retur TIDAK mengurangi custody
    await tx([[`INSERT INTO imms.med_return (id, encounter_id, patient_id, handover_item_id, name, unit, requested_qty, reason, requested_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, encounterId, pid, hi.id, hi.name, hi.unit, n, txt(b.reason, 200), user.id]],
    medEvent({ patientId: pid, encounterId, orderItemId: hi.order_item_id, hoiId: hi.id, type: 'return.requested', quantity: n, unit: hi.unit, actor: user.id, ref: id, corr: hi.handover_id, idem: `ret-req:${id}`, reason: txt(b.reason, 200) }),
    ev(user.id, encounterId, pid, 'return', id, 'REQUEST', { item: hi.name, qty: n })]);
    return { id };
  },
  'return.cancel': async ({ user, pid, encounterId, b }) => {
    need(user, ['nurse'], 'Pembatalan retur');
    const r = await one(`SELECT * FROM imms.med_return WHERE id = $1 AND encounter_id = $2 AND status = 'requested'`, [b.id, encounterId]);
    if (!r) throw new WlError('Pengajuan retur tidak ditemukan atau sudah diproses farmasi.', 404);
    await tx([[`UPDATE imms.med_return SET status = 'cancelled' WHERE id = $1`, [r.id]], ev(user.id, encounterId, pid, 'return', r.id, 'CANCEL')]);
  },
};

async function closeIntervention(user, b, encounterId = null, pid = null) {
  need(user, ['pharmacist'], 'Penutupan intervensi');
  const i = await one(`SELECT * FROM imms.intervention WHERE id = $1`, [b.id]);
  if (!i || (encounterId && i.encounter_id !== encounterId)) throw new WlError('Intervensi tidak ditemukan.', 404);
  if (i.status !== 'open') throw new WlError('Intervensi sudah ditutup.', 409);
  if (!txt(b.outcome)) throw new WlError('Tuliskan outcome intervensi.', 400, { field: 'outcome' });
  await tx([[`UPDATE imms.intervention SET status = 'closed', outcome = $2, closed_at = now() WHERE id = $1`, [i.id, txt(b.outcome, 1000)]],
    ev(user.id, i.encounter_id, pid || i.patient_id, 'intervention', i.id, 'CLOSE', { response: i.response })]);
  return { ok: true };
}

/* ================= Integrasi dengan alur farmasi existing (cws.pharmacyAction) =================
   Dipanggil di transaksi yang sama: tidak membuat alur tandingan, hanya menautkan jejak IMMS. */
export async function dispenseQueries(user, p, b) {
  const e = await one(`SELECT encounter_class FROM reg.encounter WHERE encounter_id = $1`, [p.encounter_id]);
  const items = await q(`SELECT * FROM cws.prescription_item WHERE prescription_id = $1 AND NOT excluded ORDER BY seq`, [p.id]); // item yang tidak diberikan farmasi (TRES) dilewati
  const served = b.served && typeof b.served === 'object' ? b.served : {};
  const qs = [];
  // IGD & rawat inap: obat diserahkan ke perawat ruangan (handover → custody); rawat jalan & resep pulang langsung ke pasien
  // kemoterapi (termasuk ODC/rawat jalan) selalu diserahkan ke perawat pemberi
  const ward = (['IMP', 'EMER'].includes(e?.encounter_class) && p.kind !== 'pulang') || !!p.chemo_session_id;
  const hoId = randomUUID();
  if (ward) qs.push([`INSERT INTO imms.handover (id, prescription_id, encounter_id, patient_id, created_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (prescription_id) DO NOTHING`, [hoId, p.id, p.encounter_id, p.patient_id, user.id]]);
  for (const it of items) {
    const s = served[it.id] == null ? Number(it.qty) : qty(served[it.id]);
    if (!Number.isFinite(s) || s < 0 || s > Number(it.qty)) throw new WlError(`Jumlah dilayani ${it.name} harus 0–${Number(it.qty)}.`, 400);
    qs.push(medEvent({ patientId: p.patient_id, encounterId: p.encounter_id, orderItemId: it.id, type: 'dispensing.completed', quantity: s, unit: it.unit, actor: user.id, ref: p.number, corr: p.id, idem: `disp:${it.id}`,
      reason: s < Number(it.qty) ? `Dilayani sebagian (${s}/${Number(it.qty)})` : '' }));
    if (ward && s > 0) {
      const hoiId = randomUUID();
      qs.push([`INSERT INTO imms.handover_item (id, handover_id, order_item_id, name, unit, order_qty, handover_qty) SELECT $1, h.id, $2, $3, $4, $5, $6 FROM imms.handover h WHERE h.prescription_id = $7`,
        [hoiId, it.id, it.name, it.unit, Number(it.qty), s, p.id]]);
      qs.push(medEvent({ patientId: p.patient_id, encounterId: p.encounter_id, orderItemId: it.id, hoiId, type: 'handover.created', quantity: s, unit: it.unit, actor: user.id, ref: p.number, corr: p.id, idem: `ho:${it.id}` }));
    }
  }
  // PIO saat penyerahan tercatat sebagai rekam PIO/KIE terstruktur (bukan hanya centang)
  if (b.checks?.pio && !p.chemo_session_id) qs.push([`INSERT INTO imms.counseling (encounter_id, patient_id, prescription_id, trigger, medications, topics, method, recipient, teach_back, note, created_by)
      VALUES ($1,$2,$3,'penyerahan',$4,$5,'lisan',$6,$7,$8,$9)`, [p.encounter_id, p.patient_id, p.id, items.map(i => i.name).join(', ').slice(0, 500),
    (Array.isArray(b.topics) && b.topics.length ? b.topics : ['Cara & waktu pakai', 'Dosis', 'Efek samping', 'Penyimpanan']).map(t => txt(t, 40)).slice(0, 12),
    pick(b.recipient, ['pasien', 'keluarga', 'pendamping'], ward ? 'pendamping' : 'pasien'), pick(b.teach_back, ['berhasil', 'sebagian', 'gagal', 'tidak_dilakukan'], 'tidak_dilakukan'), txt(b.note, 300), user.id]]);
  return { qs, ward };
}
/* Resep dikembalikan farmasi → intervensi terdokumentasi menunggu respons dokter (FR-008) */
export const rejectQueries = (user, p, note, category) => [[`INSERT INTO imms.intervention (encounter_id, patient_id, prescription_id, category, problem, recommendation, communicated_to, channel, created_by)
  VALUES ($1,$2,$3,$4,$5,'Resep dikembalikan untuk ditinjau ulang',$6,'rme',$7)`, [p.encounter_id, p.patient_id, p.id, pick(category, Object.keys(LABELS.intervention), 'lainnya'), txt(note, 1000), p.prescriber_id, user.id]]];

/* ================= Workspace Farmasi: workbench, distribusi & retur, dashboard ================= */
const PT = `pt.full_name, pt.mrn, pt.gender_code, pt.birth_date, e.encounter_number, e.encounter_class,
  (SELECT w.name || ' · ' || rm.code || '/' || bd.label FROM rwm.assignment a JOIN rwm.bed bd USING (bed_id) JOIN rwm.room rm ON rm.room_id = bd.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
    WHERE a.encounter_id = e.encounter_id AND a.status = 'active' ORDER BY a.started_at DESC LIMIT 1) AS location`;
/* Rawat inap = kelas IMP atau pasien IGD yang sudah ditempatkan di bed ruang rawat (bukan IGD) */
const INPATIENT = `(e.encounter_class = 'IMP' OR EXISTS (SELECT 1 FROM rwm.assignment a JOIN rwm.bed bd USING (bed_id) JOIN rwm.room rm ON rm.room_id = bd.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
  WHERE a.encounter_id = e.encounter_id AND w.care_type <> 'igd'))`;
const JOIN_PT = (alias) => `JOIN reg.patient pt ON pt.patient_id = ${alias}.patient_id JOIN reg.encounter e ON e.encounter_id = ${alias}.encounter_id`;

export async function workbench() {
  const [interventions, counseling, pto, meso, recon] = await Promise.all([
    q(`SELECT i.id, i.encounter_id, i.category, i.problem, i.recommendation, i.response, i.response_note, i.created_at, i.responded_at, ct.nama AS communicated_to_name, p.number AS rx_number, ${PT},
         (EXTRACT(EPOCH FROM (now() - i.created_at)) / 3600)::int AS age_h
       FROM imms.intervention i ${JOIN_PT('i')} LEFT JOIN users ct ON ct.id = i.communicated_to LEFT JOIN cws.prescription p ON p.id = i.prescription_id
       WHERE i.status = 'open' ORDER BY i.response = 'pending', i.created_at LIMIT 100`),
    q(`SELECT c.id, c.encounter_id, c.trigger, c.medications, c.follow_up, c.follow_up_at, c.status, c.created_at, ${PT}
       FROM imms.counseling c ${JOIN_PT('c')} WHERE c.status = 'planned' OR (c.follow_up_at IS NOT NULL AND c.follow_up_at <= now() + interval '1 day' AND c.follow_up_at > now() - interval '3 days')
       ORDER BY COALESCE(c.follow_up_at, c.created_at) LIMIT 100`),
    q(`SELECT c.id, c.encounter_id, c.problem, c.parameter, c.target, c.due_at, (c.due_at <= now()) AS overdue, o.nama AS owner_name, ${PT},
         (SELECT ob.value || ' (' || ob.evaluation || ')' FROM imms.pto_obs ob WHERE ob.case_id = c.id ORDER BY ob.observed_at DESC LIMIT 1) AS last_value
       FROM imms.pto_case c ${JOIN_PT('c')} LEFT JOIN users o ON o.id = c.owner_id WHERE c.status = 'active' AND c.due_at <= now() + interval '12 hours' ORDER BY c.due_at LIMIT 100`),
    q(`SELECT m.id, m.encounter_id, m.suspect, m.description, m.seriousness, m.report_status, m.outcome, m.created_at, ${PT}
       FROM imms.meso m ${JOIN_PT('m')} WHERE m.status = 'open' ORDER BY m.seriousness = 'serius' DESC, m.created_at LIMIT 100`),
    // Rawat inap aktif tanpa rekonsiliasi admisi bertanda tangan
    q(`SELECT e.encounter_id, e.period_start AS admitted_at, ${PT},
         (SELECT r.status FROM imms.reconciliation r WHERE r.encounter_id = e.encounter_id AND r.transition = 'admisi' ORDER BY r.created_at DESC LIMIT 1) AS recon_status,
         (SELECT count(*)::int FROM imms.recon_item ri JOIN imms.reconciliation r ON r.id = ri.recon_id WHERE r.encounter_id = e.encounter_id AND ri.status = 'open') AS open_items,
         (EXTRACT(EPOCH FROM (now() - COALESCE(e.period_start, e.created_at))) / 3600)::int AS age_h
       FROM reg.encounter e JOIN reg.patient pt ON pt.patient_id = e.patient_id
       WHERE e.status IN ('planned','arrived','in-progress') AND e.created_at > now() - interval '60 days' AND ${INPATIENT}
         AND NOT EXISTS (SELECT 1 FROM imms.reconciliation r WHERE r.encounter_id = e.encounter_id AND r.transition = 'admisi' AND r.status = 'signed')
       ORDER BY COALESCE(e.period_start, e.created_at) LIMIT 100`),
  ]);
  return { interventions, counseling, pto, meso, recon, labels: LABELS };
}

export async function distribution() {
  const [pending, returns] = await Promise.all([
    q(`SELECT hi.id, hi.name, hi.unit, hi.order_qty, hi.handover_qty, h.created_at, h.encounter_id, p.number AS rx_number, ${PT},
         (EXTRACT(EPOCH FROM (now() - h.created_at)) / 60)::int AS wait_min
       FROM imms.handover_item hi JOIN imms.handover h ON h.id = hi.handover_id JOIN cws.prescription p ON p.id = h.prescription_id ${JOIN_PT('h')}
       WHERE hi.status = 'pending' ORDER BY h.created_at LIMIT 200`),
    q(`SELECT r.*, rq.nama AS requested_by_name, rc.nama AS received_by_name, ${PT}, (EXTRACT(EPOCH FROM (now() - r.requested_at)) / 60)::int AS wait_min
       FROM imms.med_return r ${JOIN_PT('r')} LEFT JOIN users rq ON rq.id = r.requested_by LEFT JOIN users rc ON rc.id = r.received_by
       WHERE r.status IN ('requested','received') OR (r.status = 'dispositioned' AND r.disp_at > now() - interval '3 days') ORDER BY r.status = 'requested' DESC, r.status = 'received' DESC, r.requested_at LIMIT 200`),
  ]);
  return { pending, returns, labels: LABELS };
}

export async function pharmacyAction(user, b = {}) {
  const a = String(b.action || '');
  if (a === 'intervention.close') { const r = await closeIntervention(user, b); await audit(user.id, 'IMMS_INTERVENTION_CLOSE', { resource: 'intervention' }); return r; }
  if (a === 'return.receive') {
    need(user, ['pharmacist', 'ttk'], 'Penerimaan fisik retur');
    const r = await one(`SELECT r.*, hi.order_item_id, hi.handover_id FROM imms.med_return r JOIN imms.handover_item hi ON hi.id = r.handover_item_id WHERE r.id = $1`, [b.id]);
    if (!r) throw new WlError('Retur tidak ditemukan.', 404);
    if (r.status !== 'requested') throw new WlError('Retur sudah diproses.', 409);
    const n = qty(b.received_qty);
    if (!Number.isFinite(n) || n < 0 || n > Number(r.requested_qty)) throw new WlError(`Jumlah fisik diterima harus 0–${Number(r.requested_qty)}.`, 400, { field: 'received_qty' });
    if (!txt(b.condition)) throw new WlError('Catat kondisi fisik (integritas, batch/kedaluwarsa, penyimpanan).', 400, { field: 'condition' });
    // BR-004/BR-005: penerimaan fisik mengurangi custody, tetapi belum menjadikan stok layak pakai
    await tx([[`UPDATE imms.med_return SET received_qty = $2, condition = $3, received_by = $4, received_at = now(), status = 'received' WHERE id = $1 AND status = 'requested'`, [r.id, n, txt(b.condition, 200), user.id]],
      medEvent({ patientId: r.patient_id, encounterId: r.encounter_id, orderItemId: r.order_item_id, hoiId: r.handover_item_id, type: 'return.received', quantity: n, unit: r.unit, actor: user.id, ref: r.id, corr: r.handover_id, idem: `ret-rcv:${r.id}`, reason: txt(b.condition, 200) }),
      ev(user.id, r.encounter_id, r.patient_id, 'return', r.id, 'RECEIVE', { qty: n }),
      notify(r.requested_by, 'info', `Retur ${r.name} diterima farmasi`, `${n} ${r.unit} diterima fisik${n < Number(r.requested_qty) ? ` (diajukan ${Number(r.requested_qty)})` : ''}.`)]);
    await audit(user.id, 'IMMS_RETURN_RECEIVE', { patientId: r.patient_id, encounterId: r.encounter_id, resource: 'return' });
    return { ok: true };
  }
  if (a === 'return.disposition') {
    need(user, ['pharmacist'], 'Disposition retur');
    const r = await one(`SELECT r.*, hi.order_item_id, hi.handover_id FROM imms.med_return r JOIN imms.handover_item hi ON hi.id = r.handover_item_id WHERE r.id = $1`, [b.id]);
    if (!r) throw new WlError('Retur tidak ditemukan.', 404);
    if (r.status !== 'received') throw new WlError('Disposition hanya untuk retur yang sudah diterima fisik.', 409);
    const disposition = pick(b.disposition, Object.keys(LABELS.disposition));
    if (!disposition) throw new WlError('Pilih disposition.');
    const ok = disposition === 'reusable' ? qty(b.approved_qty ?? r.received_qty) : 0;
    if (!Number.isFinite(ok) || ok < 0 || ok > Number(r.received_qty)) throw new WlError(`Jumlah layak stok harus 0–${Number(r.received_qty)}.`, 400);
    if (disposition !== 'reusable' && !txt(b.reason)) throw new WlError('Tuliskan alasan disposition.', 400, { field: 'reason' });
    // BR-006/BR-007: posting stok dilakukan sistem persediaan (simpan nomor transaksinya); klaim tidak diubah otomatis
    await tx([[`UPDATE imms.med_return SET disposition = $2, approved_qty = $3, disp_reason = $4, stock_txn_ref = $5, disp_by = $6, disp_at = now(), status = 'dispositioned' WHERE id = $1 AND status = 'received'`,
      [r.id, disposition, ok, txt(b.reason, 300), txt(b.stock_txn_ref, 80), user.id]],
    medEvent({ patientId: r.patient_id, encounterId: r.encounter_id, orderItemId: r.order_item_id, hoiId: r.handover_item_id, type: `return.${disposition}`, quantity: disposition === 'reusable' ? ok : Number(r.received_qty), unit: r.unit, actor: user.id, ref: txt(b.stock_txn_ref, 80) || r.id, corr: r.handover_id, idem: `ret-disp:${r.id}`, reason: txt(b.reason, 300) }),
    ev(user.id, r.encounter_id, r.patient_id, 'return', r.id, 'DISPOSITION', { disposition, approved: ok })]);
    await audit(user.id, 'IMMS_RETURN_DISPOSITION', { patientId: r.patient_id, encounterId: r.encounter_id, resource: 'return' });
    return { ok: true };
  }
  throw new WlError('Aksi tidak dikenal.');
}

/* Dashboard IMMS (Mockup A, Bab 14) — agregat, tanpa identitas pasien */
export async function dashboard({ days = 30 } = {}) {
  const d = [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
  const P = [d];
  const [recon, disc, pio, pto, meso, ho, adm, ret, journey, interv, integ, alerts] = await Promise.all([
    one(`SELECT count(*)::int AS eligible, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM imms.reconciliation r WHERE r.encounter_id = e.encounter_id AND r.transition = 'admisi' AND r.status = 'signed'))::int AS done
       FROM reg.encounter e WHERE e.created_at > now() - make_interval(days => $1) AND e.status <> 'cancelled' AND ${INPATIENT}`, P),
    one(`SELECT count(*) FILTER (WHERE ri.comparison <> 'sesuai')::int AS total, count(*) FILTER (WHERE ri.comparison <> 'sesuai' AND ri.status = 'resolved')::int AS done,
         COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (now() - r.created_at)) / 3600) FILTER (WHERE ri.status = 'open'), 0)::int AS aging_h
       FROM imms.recon_item ri JOIN imms.reconciliation r ON r.id = ri.recon_id WHERE r.created_at > now() - make_interval(days => $1)`, P),
    one(`SELECT count(DISTINCT p.encounter_id)::int AS total, count(DISTINCT p.encounter_id) FILTER (WHERE EXISTS (SELECT 1 FROM imms.counseling c WHERE c.encounter_id = p.encounter_id AND c.status = 'done'))::int AS done
       FROM cws.prescription p WHERE p.status = 'dispensed' AND p.dispensed_at > now() - make_interval(days => $1)`, P),
    one(`SELECT count(*)::int AS active, count(*) FILTER (WHERE status = 'active' AND due_at <= now())::int AS overdue,
         count(*) FILTER (WHERE created_at + make_interval(hours => interval_hours) <= now())::int AS due,
         count(*) FILTER (WHERE created_at + make_interval(hours => interval_hours) <= now() AND EXISTS (SELECT 1 FROM imms.pto_obs o WHERE o.case_id = c.id))::int AS followed
       FROM imms.pto_case c WHERE c.created_at > now() - make_interval(days => $1)`, P),
    one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'open')::int AS open, count(*) FILTER (WHERE seriousness = 'serius')::int AS serious,
         count(*) FILTER (WHERE suspect <> '' AND description <> '' AND onset <> '' AND outcome <> 'tidak_diketahui')::int AS complete
       FROM imms.meso WHERE created_at > now() - make_interval(days => $1)`, P),
    one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE hi.status <> 'pending')::int AS done, count(*) FILTER (WHERE hi.status = 'pending')::int AS pending,
         count(*) FILTER (WHERE hi.status = 'pending' AND h.created_at < now() - interval '2 hours')::int AS late, count(*) FILTER (WHERE hi.status IN ('partial','rejected'))::int AS partial
       FROM imms.handover_item hi JOIN imms.handover h ON h.id = hi.handover_id WHERE h.created_at > now() - make_interval(days => $1)`, P),
    one(`SELECT count(*) FILTER (WHERE NOT voided)::int AS total, count(*) FILTER (WHERE NOT voided AND performer_id IS NOT NULL AND (status = 'given' OR reason <> ''))::int AS documented,
         count(*) FILTER (WHERE NOT voided AND status <> 'given')::int AS exceptions, count(*) FILTER (WHERE voided)::int AS corrected
       FROM imms.administration WHERE actual_at > now() - make_interval(days => $1)`, P),
    one(`SELECT count(*) FILTER (WHERE status = 'requested')::int AS waiting, count(*) FILTER (WHERE status = 'received')::int AS quarantine_wait,
         count(*) FILTER (WHERE disposition = 'quarantine')::int AS quarantine,
         COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (received_at - requested_at)) / 60) FILTER (WHERE received_at IS NOT NULL), 0)::int AS median_min
       FROM imms.med_return WHERE requested_at > now() - make_interval(days => $1)`, P),
    one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE hi.status <> 'pending' AND (hi.accepted_qty = 0 OR EXISTS (SELECT 1 FROM imms.administration a WHERE a.handover_item_id = hi.id AND NOT a.voided)
           OR EXISTS (SELECT 1 FROM imms.med_return r WHERE r.handover_item_id = hi.id AND r.status <> 'cancelled')))::int AS complete
       FROM imms.handover_item hi JOIN imms.handover h ON h.id = hi.handover_id WHERE h.created_at > now() - make_interval(days => $1)`, P),
    one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE response = 'accepted')::int AS accepted, count(*) FILTER (WHERE response = 'pending')::int AS pending,
         count(*) FILTER (WHERE response = 'modified')::int AS modified, count(*) FILTER (WHERE response = 'rejected')::int AS rejected
       FROM imms.intervention WHERE created_at > now() - make_interval(days => $1)`, P),
    one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status IN ('success','sent','completed','done'))::int AS ok, count(*) FILTER (WHERE status IN ('failed','error','dead'))::int AS failed,
         count(*) FILTER (WHERE status = 'queued')::int AS queued
       FROM integ.satusehat_integration_log WHERE resource_type IN ('MedicationRequest','MedicationDispense','AllergyIntolerance') AND created_at > now() - make_interval(days => $1)`, P).catch(() => null),
    one(`SELECT count(*) FILTER (WHERE m.seriousness = 'serius' AND m.status = 'open')::int AS meso_serious,
         (SELECT count(*)::int FROM imms.handover_item hi JOIN imms.handover h ON h.id = hi.handover_id WHERE hi.status = 'pending' AND h.created_at < now() - interval '2 hours') AS handover_late,
         (SELECT count(*)::int FROM imms.pto_case WHERE status = 'active' AND due_at <= now()) AS pto_overdue,
         (SELECT count(*)::int FROM imms.intervention WHERE response = 'pending' AND created_at < now() - interval '24 hours') AS interv_late
       FROM imms.meso m`),
  ]);
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  return {
    days: d,
    kpi: {
      recon: { ...recon, pct: pct(recon.done, recon.eligible) }, disc: { ...disc, pct: pct(disc.done, disc.total) }, pio: { ...pio, pct: pct(pio.done, pio.total) },
      pto: { ...pto, pct: pct(pto.followed, pto.due) }, meso: { ...meso, pct: pct(meso.complete, meso.total) }, handover: { ...ho, pct: pct(ho.done, ho.total) },
      admin: { ...adm, pct: pct(adm.documented, adm.total) }, returns: ret, journey: { ...journey, pct: pct(journey.complete, journey.total) },
      interv: { ...interv, pct: pct(interv.accepted + interv.modified, interv.total - interv.pending) }, integ: integ ? { ...integ, pct: pct(integ.ok, integ.total - integ.queued) } : null,
    },
    alerts,
  };
}
