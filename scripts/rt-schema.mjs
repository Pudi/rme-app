/* Real-time (v0.44): sinyal perubahan untuk SSE + antrean Web Push.
   - rt.event: sinyal ringan (topik + id episode/percakapan) — TANPA data pasien; klien memuat ulang data lewat API berotorisasi.
     Tabel sementara: baris > 15 menit dibersihkan otomatis oleh server SSE.
   - Trigger AFTER pada tabel klinis/operasional menulis sinyal; kegagalan trigger tidak pernah menggagalkan transaksi asal.
   - rt.push_queue + rt.push_subscription: Web Push tanpa payload (isi diambil service worker dari API setelah login). */
export const RT_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS rt;
CREATE TABLE IF NOT EXISTS rt.event (
  id bigserial PRIMARY KEY, topic varchar(20) NOT NULL, user_id integer, ref text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_rt_event_created ON rt.event (created_at);
CREATE TABLE IF NOT EXISTS rt.push_queue (
  id bigserial PRIMARY KEY, user_id integer NOT NULL, kind varchar(10) NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS rt.push_subscription (
  id bigserial PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE, p256dh text NOT NULL, auth text NOT NULL, user_agent varchar(300) NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), last_ok_at timestamptz, fail_count integer NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_rt_push_sub_user ON rt.push_subscription (user_id);

-- sinyal umum: argumen = topik; baris → ref = encounter_id bila ada
CREATE OR REPLACE FUNCTION rt.emit() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  BEGIN
    IF TG_LEVEL = 'ROW' THEN
      INSERT INTO rt.event (topic, ref) VALUES (TG_ARGV[0], to_jsonb(COALESCE(NEW, OLD)) ->> 'encounter_id');
    ELSE
      INSERT INTO rt.event (topic) VALUES (TG_ARGV[0]);
    END IF;
  EXCEPTION WHEN others THEN NULL;
  END;
  RETURN NULL;
END $f$;

-- notifikasi: sinyal per user (NULL = notifikasi keamanan umum untuk admin) + antrean push
CREATE OR REPLACE FUNCTION rt.emit_notif() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  BEGIN
    -- notifikasi massal (mis. "Aplikasi diperbarui" saat build) memakai set_config('rt.quiet','on',true): tanpa sinyal & push
    IF current_setting('rt.quiet', true) = 'on' THEN RETURN NULL; END IF;
    INSERT INTO rt.event (topic, user_id) VALUES ('notif', NEW.user_id);
    IF NEW.user_id IS NOT NULL THEN INSERT INTO rt.push_queue (user_id, kind) VALUES (NEW.user_id, 'notif'); END IF;
  EXCEPTION WHEN others THEN NULL;
  END;
  RETURN NULL;
END $f$;

-- chat: sinyal per percakapan + antrean push untuk anggota selain pengirim
CREATE OR REPLACE FUNCTION rt.emit_chat() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  BEGIN
    INSERT INTO rt.event (topic, ref) VALUES ('chat', NEW.conversation_id::text);
    IF NOT NEW.is_system THEN
      INSERT INTO rt.push_queue (user_id, kind)
        SELECT m.user_id, 'chat' FROM chat_members m WHERE m.conversation_id = NEW.conversation_id AND m.user_id IS DISTINCT FROM NEW.sender_id;
    END IF;
  EXCEPTION WHEN others THEN NULL;
  END;
  RETURN NULL;
END $f$;
`;

/* [tabel, topik, level] — dipasang hanya bila tabel ada (to_regclass) */
export const RT_TRIGGERS = [
  ['reg.encounter', 'worklist', 'ROW'], ['reg.registration', 'worklist', 'STATEMENT'], ['wl.encounter_state', 'worklist', 'ROW'],
  ['wl.provider_assignment', 'worklist', 'ROW'], ['reg.queue_ticket', 'queue', 'STATEMENT'],
  ['cws.vital_sign', 'ehr', 'ROW'], ['cws.clinical_note', 'ehr', 'ROW'], ['cws.diagnosis', 'ehr', 'ROW'], ['cws.assessment', 'ehr', 'ROW'],
  ['cws.allergy', 'ehr', 'ROW'], ['cws.nursing_care', 'ehr', 'ROW'], ['cws.attachment', 'ehr', 'STATEMENT'], ['cws.discharge', 'ehr', 'ROW'], ['cws.encounter_pathway', 'ehr', 'ROW'], ['triage.assessment', 'ehr', 'ROW'],
  ['cws.service_order', 'orders', 'ROW'], ['cws.service_order_item', 'orders', 'STATEMENT'], ['cws.result', 'orders', 'STATEMENT'],
  ['cws.prescription', 'pharmacy', 'ROW'],
  ['imms.home_med', 'pharmacy', 'ROW'], ['imms.reconciliation', 'pharmacy', 'ROW'], ['imms.intervention', 'pharmacy', 'ROW'], ['imms.counseling', 'pharmacy', 'ROW'],
  ['imms.pto_case', 'pharmacy', 'ROW'], ['imms.meso', 'pharmacy', 'ROW'], ['imms.handover', 'pharmacy', 'ROW'], ['imms.handover_item', 'pharmacy', 'STATEMENT'],
  ['imms.administration', 'pharmacy', 'ROW'], ['imms.med_return', 'pharmacy', 'ROW'],
  ['onko.protocol', 'pharmacy', 'ROW'], ['onko.session', 'pharmacy', 'ROW'], ['onko.compounding', 'pharmacy', 'ROW'], ['onko.regimen', 'pharmacy', 'ROW'],
  ['ris.appointment', 'orders', 'ROW'], ['cws.blood_request', 'orders', 'ROW'], ['cws.blood_unit', 'orders', 'ROW'], ['cws.transfusion_obs', 'orders', 'ROW'], ['cws.diet_order', 'orders', 'ROW'], ['cws.diet_meal', 'orders', 'ROW'],
  ['orms.request', 'orms', 'ROW'], ['orms.surgical_case', 'orms', 'ROW'], ['orms.procedure', 'orms', 'STATEMENT'], ['orms.checklist', 'orms', 'STATEMENT'],
  ['rwm.bed', 'bed', 'STATEMENT'], ['rwm.bed_request', 'bed', 'STATEMENT'], ['rwm.assignment', 'bed', 'STATEMENT'], ['rwm.reservation', 'bed', 'STATEMENT'],
  ['rwm.transfer', 'bed', 'STATEMENT'], ['rwm.cleaning_task', 'bed', 'STATEMENT'], ['rwm.maintenance_ticket', 'bed', 'STATEMENT'],
];

export async function applyRealtime(db) {
  await db.query(RT_SCHEMA);
  for (const [t, topic, level] of RT_TRIGGERS) {
    const ok = (await db.query('SELECT to_regclass($1) IS NOT NULL AS ok', [t])).rows[0].ok;
    if (!ok) continue;
    await db.query(`CREATE OR REPLACE TRIGGER rt_emit AFTER INSERT OR UPDATE OR DELETE ON ${t} FOR EACH ${level} EXECUTE FUNCTION rt.emit('${topic}')`);
  }
  await db.query(`CREATE OR REPLACE TRIGGER rt_emit AFTER INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION rt.emit_notif()`);
  if ((await db.query(`SELECT to_regclass('chat_messages') IS NOT NULL AS ok`)).rows[0].ok)
    await db.query(`CREATE OR REPLACE TRIGGER rt_emit AFTER INSERT ON chat_messages FOR EACH ROW EXECUTE FUNCTION rt.emit_chat()`);
}
