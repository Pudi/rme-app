import 'server-only';
import { createHash } from 'node:crypto';
import { q, one, tx } from './db';
import { fornasStatus, tallManSuggest } from './inv-calc';
import { MENU, getSettings, auditQ, txt, num, uid, newId, bad } from './inv';

/* SIM-Farmasi — alur Formularium RS: usulan KSM/dokter → skrining sekretariat → penilaian KFT (suara) → keputusan dengan tanda tangan elektronik
   Ketua + Sekretaris (hash SHA-256) → obat masuk master `cws.drug` (belum terverifikasi) + atribut farmasi. Lampiran Fornas: lampu hijau/kuning/merah. */

const STATUS_FLOW = { SUBMITTED: ['SCREENING', 'WITHDRAWN'], SCREENING: ['REVIEW', 'REJECTED', 'WITHDRAWN'], REVIEW: ['APPROVED', 'REJECTED', 'WITHDRAWN'] };
const FM_COLS = `p.id, p.number, p.status, p.ksm, p.generic_name, p.form, p.strength, p.unit, p.route, p.atc_code, p.indication, p.pathway, p.est_patients, p.evidence, p.econ_note, p.est_annual_cost::float8 AS est_annual_cost,
  p.fornas, p.restriction, p.fornas_key, p.drug_id, p.decision_note, p.chair_sig, p.secretary_sig, p.created_at, p.updated_at, p.decided_at, p.proposer_id, u.nama AS proposer_name`;
export async function listProposals({ status = '', mine = null } = {}) {
  return q(`SELECT ${FM_COLS}, (SELECT count(*) FILTER (WHERE vote = 'SETUJU')::int FROM (SELECT DISTINCT ON (reviewer_id) vote FROM inv.fm_review r WHERE r.proposal_id = p.id ORDER BY reviewer_id, at DESC) x) AS yes,
      (SELECT count(*) FILTER (WHERE vote = 'TOLAK')::int FROM (SELECT DISTINCT ON (reviewer_id) vote FROM inv.fm_review r WHERE r.proposal_id = p.id ORDER BY reviewer_id, at DESC) x) AS no
    FROM inv.fm_proposal p LEFT JOIN users u ON u.id = p.proposer_id WHERE ($1 = '' OR p.status = $1) AND ($2::int IS NULL OR p.proposer_id = $2::int) ORDER BY p.created_at DESC LIMIT 100`, [txt(status, 10), mine]);
}
export async function getProposal(id) {
  const p = await one(`SELECT ${FM_COLS} FROM inv.fm_proposal p LEFT JOIN users u ON u.id = p.proposer_id WHERE p.id = $1`, [uid(id, 'id', 'Usulan')]);
  if (!p) throw bad('Usulan tidak ditemukan.', 'id', 404);
  const [reviews, cfg, dup] = await Promise.all([
    q(`SELECT DISTINCT ON (r.reviewer_id) r.id, r.vote, r.comment, r.at, u.nama AS reviewer_name, r.reviewer_id FROM inv.fm_review r LEFT JOIN users u ON u.id = r.reviewer_id WHERE r.proposal_id = $1 ORDER BY r.reviewer_id, r.at DESC`, [p.id]),
    getSettings(),
    q(`SELECT code, name, form, strength, is_active FROM cws.drug WHERE lower(name) = lower($1) OR (atc_code IS NOT NULL AND atc_code <> '' AND atc_code = $2) ORDER BY name LIMIT 10`, [p.generic_name, p.atc_code || '']),
  ]);
  return { proposal: p, reviews, quorum: cfg.fm_quorum, similar: dup, status: fornasStatus({ fornas: p.fornas, restriction: p.restriction }), tall_man: tallManSuggest(p.generic_name) };
}
export async function submitProposal(user, ip, b) {
  const generic = txt(b.generic_name, 200), indication = txt(b.indication, 2000);
  if (generic.length < 3) throw bad('Nama generik obat wajib diisi.', 'generic_name');
  if (indication.length < 10) throw bad('Indikasi/alasan klinis wajib diisi (minimal 10 karakter).', 'indication');
  const cost = b.est_annual_cost === '' || b.est_annual_cost == null ? null : num(b.est_annual_cost);
  if (cost != null && !(cost >= 0)) throw bad('Estimasi biaya tahunan tidak valid.', 'est_annual_cost');
  const dup = await one(`SELECT number FROM inv.fm_proposal WHERE lower(generic_name) = lower($1) AND lower(strength) = lower($2) AND status IN ('SUBMITTED', 'SCREENING', 'REVIEW')`, [generic, txt(b.strength, 60)]);
  if (dup) throw bad(`Sudah ada usulan aktif untuk obat yang sama (${dup.number}).`, 'generic_name', 409);
  const fornas = !!b.fornas, restriction = txt(b.restriction, 300);
  const id = newId(), number = (await one(`SELECT inv.next_no('FM') AS n`)).n;
  await tx([[`INSERT INTO inv.fm_proposal (id, number, status, ksm, proposer_id, generic_name, form, strength, unit, route, atc_code, indication, pathway, est_patients, evidence, econ_note, est_annual_cost, fornas, restriction, fornas_key)
      VALUES ($1,$2,'SUBMITTED',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
  [id, number, txt(b.ksm, 80), user.id, generic, txt(b.form, 40), txt(b.strength, 60), txt(b.unit, 30), txt(b.route, 30), txt(b.atc_code, 10).toUpperCase(), indication, txt(b.pathway, 200), Math.max(0, Math.round(num(b.est_patients) || 0)), txt(b.evidence, 4000), txt(b.econ_note, 2000), cost, fornas, restriction, fornasStatus({ fornas, restriction }).key]],
  auditQ(user, ip, 'FM_SUBMIT', 'proposal', id, null, { number, generic, ksm: txt(b.ksm, 80), fornas })]);
  return { id, number };
}
export async function fmAdvance(user, ip, b) {
  const p = await one('SELECT * FROM inv.fm_proposal WHERE id = $1', [uid(b.id, 'id', 'Usulan')]);
  if (!p) throw bad('Usulan tidak ditemukan.', 'id', 404);
  const to = b.to;
  if (!(STATUS_FLOW[p.status] || []).includes(to) || to === 'APPROVED') throw bad(`Usulan berstatus ${p.status} tidak dapat dipindah ke ${to}.`, 'to', 409);
  const note = txt(b.note, 500);
  if (['REJECTED', 'WITHDRAWN'].includes(to) && note.length < 5) throw bad('Alasan wajib diisi.', 'note');
  if (to === 'WITHDRAWN' && p.proposer_id !== user.id && !user.group_is_system && b.can_kft !== true) throw bad('Hanya pengusul atau sekretariat KFT yang dapat menarik usulan.', 'id', 403);
  await tx([[`UPDATE inv.fm_proposal SET status = $2::text, decision_note = CASE WHEN $2::text = 'REJECTED' THEN $3::text ELSE decision_note END, decided_at = CASE WHEN $2::text = 'REJECTED' THEN now() ELSE decided_at END, updated_at = now() WHERE id = $1`, [p.id, to, note]],
    auditQ(user, ip, `FM_${to}`, 'proposal', p.id, { status: p.status }, { status: to }, note)]);
  return { ok: true };
}
export async function fmVote(user, ip, b) {
  const p = await one('SELECT id, status, proposer_id FROM inv.fm_proposal WHERE id = $1', [uid(b.id, 'id', 'Usulan')]);
  if (!p) throw bad('Usulan tidak ditemukan.', 'id', 404);
  if (p.status !== 'REVIEW') throw bad('Penilaian hanya dibuka saat usulan berstatus REVIEW.', 'id', 409);
  if (!['SETUJU', 'TOLAK', 'CATATAN'].includes(b.vote)) throw bad('Suara tidak dikenal.', 'vote');
  if (p.proposer_id === user.id && !user.group_is_system) throw bad('Konflik kepentingan: pengusul tidak memberi suara atas usulannya sendiri.', 'vote', 403);
  if (b.vote !== 'SETUJU' && txt(b.comment, 1000).length < 5) throw bad('Komentar wajib untuk suara tolak/catatan.', 'comment');
  await tx([[`INSERT INTO inv.fm_review (proposal_id, reviewer_id, vote, comment) VALUES ($1,$2,$3,$4)`, [p.id, user.id, b.vote, txt(b.comment, 1000)]], auditQ(user, ip, 'FM_VOTE', 'proposal', p.id, null, { vote: b.vote }, b.comment || '')]);
  return { ok: true };
}
const sigHash = (p, role, decision, user, at) => createHash('sha256').update([p.number, p.generic_name, p.strength, decision, role, user.id, at, p.fornas_key, p.restriction].join('|')).digest('hex');
/* Keputusan KFT: persetujuan butuh tanda tangan Ketua DAN Sekretaris (dua orang berbeda); penolakan cukup satu penanda tangan. */
export async function fmDecide(user, ip, b) {
  const p = await one('SELECT * FROM inv.fm_proposal WHERE id = $1', [uid(b.id, 'id', 'Usulan')]);
  if (!p) throw bad('Usulan tidak ditemukan.', 'id', 404);
  if (p.status !== 'REVIEW') throw bad('Keputusan hanya untuk usulan berstatus REVIEW.', 'id', 409);
  const role = b.role === 'SEKRETARIS' ? 'SEKRETARIS' : 'KETUA';
  const note = txt(b.note, 1000);
  if (p.proposer_id === user.id && !user.group_is_system) throw bad('Konflik kepentingan: pengusul tidak menandatangani keputusan atas usulannya sendiri.', 'id', 403);
  const at = new Date().toISOString();
  const sig = { user_id: user.id, name: txt(user.nama, 120), role, at };
  if (b.decision === 'REJECT') {
    if (note.length < 10) throw bad('Alasan penolakan wajib diisi (minimal 10 karakter).', 'note');
    sig.hash = sigHash(p, role, 'REJECT', user, at);
    await tx([[`UPDATE inv.fm_proposal SET status = 'REJECTED', decision_note = $2, chair_sig = $3, decided_at = now(), updated_at = now() WHERE id = $1 AND status = 'REVIEW'`, [p.id, note, JSON.stringify(sig)]],
      auditQ(user, ip, 'FM_REJECT', 'proposal', p.id, { status: 'REVIEW' }, { status: 'REJECTED', sig: sig.hash.slice(0, 12) }, note)]);
    return { ok: true, status: 'REJECTED' };
  }
  if (b.decision !== 'APPROVE') throw bad('Keputusan harus APPROVE atau REJECT.', 'decision');
  const [cfg, votes] = await Promise.all([getSettings(), one(`SELECT count(*) FILTER (WHERE vote = 'SETUJU')::int AS yes, count(*) FILTER (WHERE vote = 'TOLAK')::int AS no FROM (SELECT DISTINCT ON (reviewer_id) vote FROM inv.fm_review WHERE proposal_id = $1 ORDER BY reviewer_id, at DESC) x`, [p.id])]);
  if (votes.yes < cfg.fm_quorum) throw bad(`Kuorum belum tercapai: ${votes.yes} suara setuju dari minimal ${cfg.fm_quorum}.`, 'id', 409, 'INV-QUORUM');
  if (votes.yes <= votes.no) throw bad(`Suara setuju (${votes.yes}) tidak melebihi suara tolak (${votes.no}) — gunakan penolakan atau minta penilaian ulang.`, 'id', 409, 'INV-QUORUM');
  const other = role === 'KETUA' ? p.secretary_sig : p.chair_sig, mine = role === 'KETUA' ? p.chair_sig : p.secretary_sig;
  if (mine) throw bad(`Tanda tangan ${role === 'KETUA' ? 'Ketua' : 'Sekretaris'} sudah ada.`, 'role', 409);
  if (other && Number(other.user_id) === Number(user.id)) throw bad('Pemisahan tugas: Ketua dan Sekretaris harus dua orang yang berbeda.', 'role', 403, 'INV-SOD');
  sig.hash = sigHash(p, role, 'APPROVE', user, at);
  const col = role === 'KETUA' ? 'chair_sig' : 'secretary_sig';
  if (!other) {
    await tx([[`UPDATE inv.fm_proposal SET ${col} = $2, updated_at = now() WHERE id = $1 AND status = 'REVIEW'`, [p.id, JSON.stringify(sig)]], auditQ(user, ip, 'FM_SIGN', 'proposal', p.id, null, { role, sig: sig.hash.slice(0, 12) }, note)]);
    return { ok: true, status: 'REVIEW', waiting: role === 'KETUA' ? 'SEKRETARIS' : 'KETUA' };
  }
  // tanda tangan kedua → disetujui + obat masuk master cws.drug (belum terverifikasi → Master Formularium memverifikasi) + atribut
  const drugId = newId(), code = `KFT-${p.number.replace(/^FM-/, '')}`;
  await tx([[`UPDATE inv.fm_proposal SET status = 'APPROVED', ${col} = $2, decision_note = $3, drug_id = $4, decided_at = now(), updated_at = now() WHERE id = $1 AND status = 'REVIEW'`, [p.id, JSON.stringify(sig), note || p.decision_note, drugId]],
    [`INSERT INTO cws.drug (id, code, name, form, strength, unit, route, atc_code, fornas, high_alert, narcotic, verified, is_active, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,NULLIF($8,''),$9,false,false,false,true,$10) ON CONFLICT (code) DO NOTHING`,
      [drugId, code, p.generic_name, p.form, p.strength, p.unit, p.route, p.atc_code || '', p.fornas, `Disetujui KFT (${p.number})${p.restriction ? ` — restriksi: ${p.restriction}` : ''}`]],
    [`INSERT INTO inv.item_attr (item_id, restriction, updated_by) VALUES ($1,$2,$3) ON CONFLICT (item_id) DO NOTHING`, [drugId, p.restriction || '', user.id]],
    auditQ(user, ip, 'FM_APPROVE', 'proposal', p.id, { status: 'REVIEW' }, { status: 'APPROVED', drug_code: code, sig: sig.hash.slice(0, 12) }, note)]);
  return { ok: true, status: 'APPROVED', drug_code: code };
}
/* Daftar formularium dengan lampu Fornas & atribut farmasi (tampilan kerja KFT) */
export async function formularyItems({ q: s = '', filter = '' } = {}) {
  const t = txt(s, 60);
  const rows = await q(`SELECT d.id AS item_id, d.code, d.name, d.form, d.strength, d.unit, d.fornas, d.high_alert, d.narcotic, d.verified, d.atc_code, COALESCE(a.ven, 'E') AS ven, COALESCE(a.lasa, false) AS lasa, COALESCE(a.tall_man, '') AS tall_man,
      COALESCE(a.cold_chain, false) AS cold_chain, COALESCE(a.restriction, '') AS restriction, COALESCE(a.ekatalog_code, '') AS ekatalog_code, (a.item_id IS NOT NULL) AS has_attr
    FROM cws.drug d LEFT JOIN inv.item_attr a ON a.item_id = d.id WHERE d.is_active AND ($1 = '' OR d.name ILIKE $2 OR d.code ILIKE $2)
      AND ($3 = '' OR ($3 = 'lasa' AND a.lasa) OR ($3 = 'cold' AND a.cold_chain) OR ($3 = 'high' AND d.high_alert) OR ($3 = 'noattr' AND a.item_id IS NULL) OR ($3 = 'unverified' AND NOT d.verified) OR ($3 = 'nonfornas' AND NOT d.fornas)) ORDER BY d.name LIMIT 300`, [t, `%${t}%`, txt(filter, 12)]);
  return rows.map(r => ({ ...r, fornas_state: fornasStatus(r), tall_man_suggest: r.tall_man ? '' : tallManSuggest(r.name) }));
}
export { MENU };
