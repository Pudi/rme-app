import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from '@/lib/db';
import { WlError, authorizeEncounter } from '@/lib/worklist';

const text = (v, n = 4000) => String(v ?? '').trim().slice(0, n);
const TYPES = ['consultation', 'escalation', 'handover', 'critical'];
const URGENCY = ['routine', 'urgent', 'high'];
const PPA_GROUPS = ['DOKTER','DOKTER_SP','DOKTER_SP_RAD','DOKTER_SP_LAB','PPDS','PERAWAT','PERAWAT_BEDAH','PERAWAT_ANESTESI','BIDAN','APOTEKER','ASISTEN_APOTEKER','FISIO','AHLI_GIZI','TERAPI_OKUPASI','TERAPI_WICARA','PSIKOLOG','REFRAKSIONIS','ORTOTIK_PROSTETIK','ANALIS','MIKROBIOLOGI','TTD','RADIOGRAFER','RADIOTERAPI','FISIKAWAN_MEDIS'];
const requirePpa = user => { if (!PPA_GROUPS.includes(user.group_kode)) throw new WlError('Fitur ini hanya tersedia bagi tenaga kesehatan dengan kewenangan PPA.',403); };
const auditEvent = (actor, encounter, patient, id, action, detail = null) =>
  ['INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,\'sbar_document\',$4,$5,$6)',
    [actor, encounter, patient, id, action, detail ? JSON.stringify(detail) : null]];
async function context(user, encounterId) {
  const auth = await authorizeEncounter(user, encounterId);
  if (auth.e.status === 'cancelled') throw new WlError('Episode dibatalkan.', 409);
  return auth;
}
export async function listSbar(user, encounterId) {
  await authorizeEncounter(user, encounterId);
  return q("SELECT s.*, au.nama AS author_name, ru.nama AS recipient_user_name, ab.nama AS acknowledged_by_name FROM cws.sbar_document s LEFT JOIN users au ON au.id=s.author_id LEFT JOIN users ru ON ru.id=s.recipient_user_id LEFT JOIN users ab ON ab.id=s.acknowledged_by WHERE s.encounter_id=$1 AND (s.status <> 'draft' OR s.author_id=$2) ORDER BY s.created_at DESC", [encounterId, user.id]);
}
export async function listSbarInbox(user) {
  requirePpa(user);
  const rows = await q(`SELECT s.id, s.encounter_id, s.patient_id, s.communication_type, s.urgency,
      s.recipient_name, s.situation, s.background, s.assessment, s.recommendation,
      s.status, s.sent_at, s.acknowledged_at, s.recipient_response,
      au.nama AS author_name, e.encounter_number, p.full_name AS patient_name, p.mrn
    FROM cws.sbar_document s
    JOIN reg.encounter e ON e.encounter_id=s.encounter_id
    JOIN reg.patient p ON p.patient_id=s.patient_id
    LEFT JOIN users au ON au.id=s.author_id
    WHERE s.recipient_user_id=$1 AND s.status IN ('sent','acknowledged','in_progress')
    ORDER BY CASE s.urgency WHEN 'high' THEN 1 WHEN 'urgent' THEN 2 ELSE 3 END, s.sent_at DESC
    LIMIT 100`, [user.id]);
  const allowed = await Promise.all(rows.map(async row => { try { await authorizeEncounter(user,row.encounter_id); return row; } catch { return null; } }));
  return allowed.filter(Boolean);
}
export async function saveSbarDraft(user, encounterId, b) {
  requirePpa(user);
  const { e } = await context(user, encounterId);
  const f = { type: TYPES.includes(b.communication_type) ? b.communication_type : '', urgency: URGENCY.includes(b.urgency) ? b.urgency : '',
    recipient: text(b.recipient_name,160), recipientId: Number.isInteger(Number(b.recipient_user_id)) && Number(b.recipient_user_id)>0 ? Number(b.recipient_user_id) : null,
    s: text(b.situation), b: text(b.background), a: text(b.assessment), r: text(b.recommendation) };
  if (!f.type || !f.urgency || !f.recipient || !f.recipientId) throw new WlError('Jenis komunikasi, urgensi, dan penerima dari direktori wajib dipilih.');
  if (![f.s,f.b,f.a,f.r].every(Boolean)) throw new WlError('Seluruh bagian S-B-A-R wajib diisi.');
  const recipient = await one("SELECT u.id, u.nama, g.kode FROM users u JOIN user_groups g ON g.id=u.group_id WHERE u.id=$1 AND u.active AND g.kode = ANY($2)", [f.recipientId, ['DOKTER','DOKTER_SP','DOKTER_SP_RAD','DOKTER_SP_LAB','PPDS','PERAWAT','PERAWAT_BEDAH','PERAWAT_ANESTESI','BIDAN','APOTEKER','ASISTEN_APOTEKER','FISIO','AHLI_GIZI','TERAPI_OKUPASI','TERAPI_WICARA','PSIKOLOG','REFRAKSIONIS','ORTOTIK_PROSTETIK','ANALIS','MIKROBIOLOGI','TTD','RADIOGRAFER','RADIOTERAPI','FISIKAWAN_MEDIS']]);
  if (!recipient) throw new WlError('Penerima harus tenaga kesehatan aktif yang terdaftar pada direktori RME.',422);
  f.recipient = recipient.nama;
  if (b.id) {
    const old=await one('SELECT * FROM cws.sbar_document WHERE id=$1 AND encounter_id=$2',[b.id,encounterId]);
    if (!old) throw new WlError('Dokumen SBAR tidak ditemukan.',404);
    if (old.status!=='draft' || old.author_id!==user.id) throw new WlError('Hanya draft SBAR milik sendiri yang dapat diubah.',403);
    await tx([["UPDATE cws.sbar_document SET communication_type=$2, urgency=$3, recipient_name=$4, recipient_user_id=$5, situation=$6, background=$7, assessment=$8, recommendation=$9, updated_at=now() WHERE id=$1",
      [b.id,f.type,f.urgency,f.recipient,f.recipientId,f.s,f.b,f.a,f.r]], auditEvent(user.id,encounterId,e.patient_id,b.id,'UPDATE_DRAFT')]);
    return {id:b.id,status:'draft'};
  }
  const id=randomUUID();
  await tx([["INSERT INTO cws.sbar_document (id,encounter_id,patient_id,communication_type,urgency,recipient_name,recipient_user_id,situation,background,assessment,recommendation,author_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
    [id,encounterId,e.patient_id,f.type,f.urgency,f.recipient,f.recipientId,f.s,f.b,f.a,f.r,user.id]],
    ["INSERT INTO cws.sbar_event (sbar_id,encounter_id,actor_id,event_type) VALUES ($1,$2,$3,'DRAFT_CREATED')",[id,encounterId,user.id]],
    auditEvent(user.id,encounterId,e.patient_id,id,'CREATE_DRAFT')]);
  return {id,status:'draft'};
}
export async function sendSbar(user, encounterId, id) {
  requirePpa(user);
  const {e}=await context(user,encounterId);
  const s=await one('SELECT * FROM cws.sbar_document WHERE id=$1 AND encounter_id=$2',[id,encounterId]);
  if (!s) throw new WlError('Dokumen SBAR tidak ditemukan.',404);
  if (s.author_id!==user.id || s.status!=='draft') throw new WlError('Hanya penulis yang dapat mengirim draft miliknya.',403);
  if (!s.recipient_user_id) throw new WlError('Penerima harus dipilih dari direktori pengguna agar acknowledgement dapat dibatasi dengan benar.',422);
  const changed = await q(`WITH changed AS (
      UPDATE cws.sbar_document SET status='sent',sent_at=now(),updated_at=now()
      WHERE id=$1 AND encounter_id=$2 AND author_id=$3 AND status='draft' AND recipient_user_id=$4
      RETURNING id, encounter_id, patient_id, recipient_user_id
    ), ev AS (
      INSERT INTO cws.sbar_event (sbar_id,encounter_id,actor_id,event_type)
      SELECT id,encounter_id,$3,'SENT' FROM changed RETURNING id
    ), notice AS (
      INSERT INTO notifications (user_id,level,title,message)
      SELECT recipient_user_id,$5,'SBAR baru untuk Anda',$6 FROM changed RETURNING id
    ), audit AS (
      INSERT INTO cws.event_log (actor_id,encounter_id,patient_id,resource,resource_id,action,detail)
      SELECT $3,encounter_id,patient_id,'sbar_document',id,'SEND',$7::jsonb FROM changed RETURNING id
    )
    SELECT id FROM changed`, [id,encounterId,user.id,s.recipient_user_id,s.urgency==='high'?'critical':s.urgency==='urgent'?'warning':'info','Komunikasi klinis baru dari '+(user.nama || 'tenaga kesehatan')+'. Buka episode pasien untuk meninjau dan memberikan acknowledgement.',JSON.stringify({recipient_user_id:s.recipient_user_id})]);
  if (!changed.length) throw new WlError('SBAR sudah berubah atau tidak lagi berstatus Draft. Muat ulang data sebelum mencoba kembali.',409);
  return {id,status:'sent'};
}
export async function acknowledgeSbar(user, encounterId, id, response) {
  requirePpa(user);
  const {e}=await context(user,encounterId);
  const reply=text(response,2000);
  if (!reply) throw new WlError('Respons penerima wajib dicatat saat acknowledgement.');
  const changed=await q(`WITH changed AS (
      UPDATE cws.sbar_document SET status='acknowledged',recipient_response=$4,acknowledged_by=$3,acknowledged_at=now(),updated_at=now()
      WHERE id=$1 AND encounter_id=$2 AND recipient_user_id=$3 AND status='sent'
      RETURNING id,encounter_id,patient_id
    ), ev AS (
      INSERT INTO cws.sbar_event (sbar_id,encounter_id,actor_id,event_type,detail)
      SELECT id,encounter_id,$3,'ACKNOWLEDGED',$5::jsonb FROM changed RETURNING id
    ), audit AS (
      INSERT INTO cws.event_log (actor_id,encounter_id,patient_id,resource,resource_id,action)
      SELECT $3,encounter_id,patient_id,'sbar_document',id,'ACKNOWLEDGE' FROM changed RETURNING id
    ) SELECT id FROM changed`,[id,encounterId,user.id,reply,JSON.stringify({response:reply})]);
  if (!changed.length) throw new WlError('SBAR bukan milik penerima ini atau statusnya sudah berubah. Muat ulang Inbox.',409);
  return {id,status:'acknowledged'};
}
export async function startSbar(user, encounterId, id) {
  requirePpa(user);
  const {e}=await context(user,encounterId);
  const changed=await q(`WITH changed AS (
      UPDATE cws.sbar_document SET status='in_progress',started_by=$3,started_at=now(),updated_at=now()
      WHERE id=$1 AND encounter_id=$2 AND status='acknowledged' AND (recipient_user_id=$3 OR author_id=$3)
      RETURNING id,encounter_id,patient_id
    ), ev AS (
      INSERT INTO cws.sbar_event (sbar_id,encounter_id,actor_id,event_type)
      SELECT id,encounter_id,$3,'IN_PROGRESS' FROM changed RETURNING id
    ), audit AS (
      INSERT INTO cws.event_log (actor_id,encounter_id,patient_id,resource,resource_id,action)
      SELECT $3,encounter_id,patient_id,'sbar_document',id,'START' FROM changed RETURNING id
    ) SELECT id FROM changed`,[id,encounterId,user.id]);
  if (!changed.length) throw new WlError('Hanya pengirim/penerima yang berwenang dapat memulai SBAR berstatus Acknowledged.',409);
  return {id,status:'in_progress'};
}
export async function completeSbar(user, encounterId, id, outcome) {
  requirePpa(user);
  const {e}=await context(user,encounterId);
  const result=text(outcome,3000);
  if (!result) throw new WlError('Hasil tindak lanjut wajib dicatat.');
  const changed=await q(`WITH changed AS (
      UPDATE cws.sbar_document SET status='completed',follow_up_outcome=$4,completed_by=$3,completed_at=now(),updated_at=now()
      WHERE id=$1 AND encounter_id=$2 AND status='in_progress' AND (recipient_user_id=$3 OR author_id=$3)
      RETURNING id,encounter_id,patient_id
    ), ev AS (
      INSERT INTO cws.sbar_event (sbar_id,encounter_id,actor_id,event_type,detail)
      SELECT id,encounter_id,$3,'COMPLETED',$5::jsonb FROM changed RETURNING id
    ), audit AS (
      INSERT INTO cws.event_log (actor_id,encounter_id,patient_id,resource,resource_id,action,detail)
      SELECT $3,encounter_id,patient_id,'sbar_document',id,'COMPLETE',$5::jsonb FROM changed RETURNING id
    ) SELECT id FROM changed`,[id,encounterId,user.id,result,JSON.stringify({outcome:result})]);
  if (!changed.length) throw new WlError('Hanya pengirim/penerima yang berwenang dapat menyelesaikan SBAR berstatus In Progress.',409);
  return {id,status:'completed'};
}


export async function listAdime(user, encounterId) {
  await authorizeEncounter(user, encounterId);
  return q("SELECT a.*, u.nama AS author_name FROM cws.adime_document a LEFT JOIN users u ON u.id=a.author_id WHERE a.encounter_id=$1 AND (a.status <> 'draft' OR a.author_id=$2) ORDER BY a.created_at DESC", [encounterId,user.id]);
}
export async function saveAdimeDraft(user, encounterId, b) {
  const {e}=await context(user,encounterId);
  if (user.group_kode !== 'AHLI_GIZI') throw new WlError('Dokumentasi ADIME hanya dapat dibuat oleh tenaga gizi yang berwenang.',403);
  const parts={assessment:text(b.assessment),diagnosis:text(b.diagnosis),intervention:text(b.intervention),monitoring:text(b.monitoring),evaluation:text(b.evaluation)};
  if (!Object.values(parts).every(Boolean)) throw new WlError('Seluruh komponen ADIME wajib diisi sebelum draft disimpan.');
  if (b.id) {
    const old=await one('SELECT * FROM cws.adime_document WHERE id=$1 AND encounter_id=$2',[b.id,encounterId]);
    if (!old) throw new WlError('Dokumen ADIME tidak ditemukan.',404);
    if (old.status!=='draft' || old.author_id!==user.id) throw new WlError('Hanya draft ADIME milik sendiri yang dapat diubah.',403);
    await tx([["UPDATE cws.adime_document SET assessment=$2::jsonb,diagnosis=$3::jsonb,intervention=$4::jsonb,monitoring=$5::jsonb,evaluation=$6::jsonb,updated_at=now() WHERE id=$1",
      [b.id,JSON.stringify({text:parts.assessment}),JSON.stringify({text:parts.diagnosis}),JSON.stringify({text:parts.intervention}),JSON.stringify({text:parts.monitoring}),JSON.stringify({text:parts.evaluation})]],
      auditEvent(user.id,encounterId,e.patient_id,b.id,'UPDATE_DRAFT')]);
    return {id:b.id,status:'draft'};
  }
  const id=randomUUID();
  await tx([["INSERT INTO cws.adime_document (id,encounter_id,patient_id,assessment,diagnosis,intervention,monitoring,evaluation,author_id) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9)",
    [id,encounterId,e.patient_id,JSON.stringify({text:parts.assessment}),JSON.stringify({text:parts.diagnosis}),JSON.stringify({text:parts.intervention}),JSON.stringify({text:parts.monitoring}),JSON.stringify({text:parts.evaluation}),user.id]],
    auditEvent(user.id,encounterId,e.patient_id,id,'CREATE_DRAFT')]);
  return {id,status:'draft'};
}
export async function signAdime(user, encounterId, id) {
  const {e}=await context(user,encounterId);
  if (user.group_kode !== 'AHLI_GIZI') throw new WlError('Tanda tangan ADIME hanya dapat dilakukan oleh ahli gizi yang berwenang.',403);
  const changed=await q(`WITH changed AS (
      UPDATE cws.adime_document SET status='signed',signed_at=now(),updated_at=now()
      WHERE id=$1 AND encounter_id=$2 AND author_id=$3 AND status='draft'
      RETURNING id,encounter_id,patient_id
    ), audit AS (
      INSERT INTO cws.event_log (actor_id,encounter_id,patient_id,resource,resource_id,action)
      SELECT $3,encounter_id,patient_id,'adime_document',id,'SIGN' FROM changed RETURNING id
    ) SELECT id FROM changed`,[id,encounterId,user.id]);
  if (!changed.length) throw new WlError('Dokumen bukan draft milik Anda atau sudah ditandatangani. Muat ulang dokumentasi ADIME.',409);
  return {id,status:'signed'};
}
