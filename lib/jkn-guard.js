import 'server-only';
import { q, one } from './db';
import { peserta, vclaimConfig } from './vclaim';

/* ===== Proteksi Klaim JKN & Readmisi (double check pendaftaran) =====
   Satu sumber aturan untuk (1) cek langsung di layar loket dan (2) penegakan di server saat simpan.
   level: block  → tidak dapat disimpan (hanya bisa lewat jalur yang benar, mis. rujukan internal)
          warn   → wajib dikonfirmasi petugas (ack, sebagian dengan alasan) — tercatat di log
          info   → informasi alur klaim
          ok     → lolos pemeriksaan
   Batas hari mengikuti praktik verifikasi klaim JKN yang umum (dapat disesuaikan kebijakan RS & Tim Casemix). */
export const RULES = { READMIT_DAYS: 30, FRAGMENT_DAYS: 7, REFERRAL_DAYS: 90, REFERRAL_WARN_DAYS: 80, CONTROL_WINDOW: 7 };
// warn yang butuh alasan tertulis (bukan sekadar centang)
export const ACK_REASON = new Set(['READMISSION', 'FRAGMENTATION', 'SAME_DAY_IGD', 'INPATIENT_ACTIVE']);

const days = (a, b) => Math.round((Date.parse(`${String(a).slice(0, 10)}T00:00:00Z`) - Date.parse(`${String(b).slice(0, 10)}T00:00:00Z`)) / 864e5);
const fmt = d => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');

/* ctx: { patientId, clinic (row reg.clinic), payer (row reg.payer), serviceDate, visitType, referral, referralDate, skdp, parentId, linkType, bpjsCard }
   opts.online: cek kepesertaan ke V-Claim bila terkonfigurasi */
export async function evaluateGuard(ctx, { online = false } = {}) {
  const { patientId, clinic, payer, serviceDate, visitType, parentId, linkType } = ctx;
  const jkn = payer?.payer_group === 'jkn';
  const emergency = visitType === 'emergency' || clinic?.service_line === 'igd';
  const rj = !emergency && ['outpatient', 'control'].includes(visitType);
  const checks = [];
  const add = (level, code, title, detail = '', data = null) => checks.push({ level, code, title, detail, data, reason: ACK_REASON.has(code) });
  let parent = null; let letter = null;

  if (jkn && clinic?.service_line === 'eksekutif') add('warn', 'EXEC_JKN', 'Poli eksekutif dengan penjamin JKN',
    'Pastikan pasien menandatangani persetujuan selisih biaya layanan eksekutif sebelum dilayani. Tanpa persetujuan, arahkan ke poli spesialis reguler.');

  if (patientId) {
    const [inpt, sameDay, igdToday, prevClinic, disc, ctl, card] = await Promise.all([
      one(`SELECT e.encounter_number FROM reg.encounter e WHERE e.patient_id = $1 AND e.encounter_class = 'IMP' AND e.status IN ('arrived','in-progress')
           UNION ALL SELECT e.encounter_number FROM rwm.assignment a JOIN reg.encounter e USING (encounter_id) WHERE a.patient_id = $1 AND a.status = 'active' LIMIT 1`, [patientId]),
      rj && jkn ? one(`SELECT r.registration_id, r.registration_number, r.sep_number, c.name AS clinic_name, c.code AS clinic_code FROM reg.registration r LEFT JOIN reg.clinic c ON c.code = r.clinic_code
           WHERE r.patient_id = $1 AND r.service_date = $2::date AND r.episode_guard = 'jkn_rj' AND r.registration_status <> 'cancelled' LIMIT 1`, [patientId, serviceDate]) : null,
      rj && jkn ? one(`SELECT r.registration_number FROM reg.registration r JOIN reg.payer py ON py.code = r.payer_code
           WHERE r.patient_id = $1 AND r.service_date = $2::date AND r.visit_type = 'emergency' AND py.payer_group = 'jkn' AND r.registration_status <> 'cancelled' LIMIT 1`, [patientId, serviceDate]) : null,
      rj && jkn ? one(`SELECT r.registration_number, r.service_date::text AS d FROM reg.registration r JOIN reg.payer py ON py.code = r.payer_code
           WHERE r.patient_id = $1 AND r.clinic_code = $2 AND py.payer_group = 'jkn' AND r.registration_status <> 'cancelled'
             AND r.service_date < $3::date AND r.service_date >= $3::date - $4::int ORDER BY r.service_date DESC LIMIT 1`, [patientId, clinic.code, serviceDate, RULES.FRAGMENT_DAYS]) : null,
      one(`SELECT max(t)::date::text AS d FROM (
             SELECT a.ended_at AS t FROM rwm.assignment a WHERE a.patient_id = $1 AND a.status = 'ended' AND a.end_reason = 'discharge'
             UNION ALL SELECT e.period_end FROM reg.encounter e WHERE e.patient_id = $1 AND e.encounter_class = 'IMP' AND e.status = 'finished' AND e.period_end IS NOT NULL) x
           WHERE t < $2::date + 1`, [patientId, serviceDate]),
      rj ? one(`SELECT letter_id, letter_number, control_date::text AS control_date, clinic_code FROM reg.control_letter
           WHERE patient_id = $1 AND status = 'active' AND clinic_code = $2 AND control_date BETWEEN $3::date - $4::int AND $3::date + $4::int
           ORDER BY abs(control_date - $3::date) LIMIT 1`, [patientId, clinic?.code || '', serviceDate, RULES.CONTROL_WINDOW]) : null,
      jkn ? one(`SELECT display_masked FROM reg.patient_identifier WHERE patient_id = $1 AND identifier_type = 'BPJS' AND is_active LIMIT 1`, [patientId]) : null,
    ]);
    letter = ctl;

    if (inpt) add(jkn ? 'block' : 'warn', 'INPATIENT_ACTIVE', 'Pasien sedang dirawat inap',
      `Kunjungan ${inpt.encounter_number} masih aktif. ${jkn ? 'Pelayanan spesialis lain selama rawat inap dilakukan lewat konsul antar-bagian (masuk paket rawat inap), bukan registrasi rawat jalan BPJS baru.' : 'Pastikan bukan konsul rawat inap.'}`);

    // (1) satu episode rawat jalan BPJS per hari
    if (sameDay) {
      if (parentId && parentId === sameDay.registration_id && linkType === 'internal_referral') {
        add('ok', 'SAME_DAY', 'Rujukan internal pada episode yang sama', `Menginduk ke ${sameDay.registration_number} (${sameDay.clinic_name}) — tanpa SEP baru, ditagihkan dalam satu episode.`);
      } else {
        parent = sameDay;
        add('block', 'SAME_DAY', 'Sudah terdaftar BPJS rawat jalan hari ini',
          `${sameDay.registration_number} di ${sameDay.clinic_name}${sameDay.sep_number ? ` · SEP ${sameDay.sep_number}` : ''}. Satu pasien hanya satu episode rawat jalan BPJS per hari. Bila perlu poli lain, daftarkan sebagai rujukan internal (konsul) dari poli asal.`, { parent: sameDay });
      }
    } else if (rj && jkn) add('ok', 'SAME_DAY', 'Belum ada episode BPJS rawat jalan hari ini');
    if (igdToday) add('warn', 'SAME_DAY_IGD', 'Sudah ada kunjungan IGD BPJS hari ini', `${igdToday.registration_number}. Bila keluhan sama, tindak lanjut sebaiknya bagian dari episode IGD.`);

    // (2) readmisi ≤30 hari pasca rawat inap
    if (disc?.d) {
      const gap = days(serviceDate, disc.d);
      if (gap >= 0 && gap <= RULES.READMIT_DAYS) {
        if (emergency || visitType === 'inpatient') add(jkn ? 'warn' : 'info', 'READMISSION', `Readmisi: pulang rawat inap ${gap} hari lalu`,
          `Pulang ${fmt(disc.d)}. ${jkn ? 'Rawat inap ulang ≤30 hari dengan diagnosis sama berisiko dinilai satu episode oleh verifikator. Catat alasan klinis (kondisi baru / komplikasi / terencana).' : ''}`, { discharge: disc.d, gap });
        else if (rj && jkn) {
          if (ctx.skdp || letter) add('ok', 'POST_DISCHARGE', 'Kontrol pasca rawat inap memakai Surat Kontrol', ctx.skdp ? `SKDP ${ctx.skdp}` : `Surat kontrol ${letter.letter_number} (${fmt(letter.control_date)})`);
          else add('warn', 'POST_DISCHARGE', `Kunjungan ${gap} hari pasca rawat inap tanpa Surat Kontrol`,
            `Pulang ${fmt(disc.d)}. Kontrol pasca rawat inap ≤30 hari memakai Surat Kontrol/SKDP dari DPJP, bukan rujukan FKTP. Terbitkan SKDP atau konfirmasi bahwa ini keluhan baru.`, { discharge: disc.d, gap });
        }
      }
    }

    // (3) fragmentasi: poli sama ≤7 hari tanpa surat kontrol
    if (prevClinic && !ctx.skdp && !letter) add('warn', 'FRAGMENTATION', `Kunjungan ulang ke poli yang sama ${days(serviceDate, prevClinic.d)} hari lalu`,
      `${prevClinic.registration_number} (${fmt(prevClinic.d)}). Kunjungan berulang tanpa surat kontrol berisiko dianggap fragmentasi layanan. Gunakan SKDP bila kontrol terjadwal, atau catat indikasi medis.`);

    // (4) surat kontrol yang tersedia (otomatis diusulkan)
    if (letter && !ctx.skdp) add('info', 'CONTROL_LETTER', 'Ada surat kontrol aktif untuk poli ini', `${letter.letter_number} · rencana ${fmt(letter.control_date)}. Gunakan nomor ini sebagai SKDP.`, { letter });

    // (5) kepesertaan
    if (jkn) {
      if (!card && !ctx.bpjsCard) add('block', 'ELIGIBILITY', 'No. kartu BPJS belum tercatat', 'Isi No. kartu BPJS pada data pasien (Ubah data) sebelum mendaftar dengan penjamin BPJS.');
      else if (online && vclaimConfig().configured && ctx.bpjsCardValue) {
        try {
          const p = await peserta(ctx.bpjsCardValue, serviceDate);
          if (!p.aktif) add('block', 'ELIGIBILITY', 'Kepesertaan JKN tidak aktif', `${p.status || 'Tidak aktif'} — arahkan ke penjamin lain/Umum atau pengurusan kepesertaan.`);
          else add('ok', 'ELIGIBILITY', `Peserta aktif · ${p.kelasNama || `kelas ${p.kelas}`}`, [p.jenis, p.faskes1 && `FKTP ${p.faskes1}`].filter(Boolean).join(' · '), { kelas: p.kelas });
        } catch (e) { add('warn', 'ELIGIBILITY', 'Cek kepesertaan online gagal', `${e.message} Verifikasi manual di aplikasi V-Claim.`); }
      } else add('warn', 'ELIGIBILITY', 'Verifikasi kepesertaan & hak kelas', 'Bridging V-Claim belum aktif — cek status peserta di aplikasi V-Claim/Mobile JKN sebelum melanjutkan.');
    }
  } else if (jkn) {
    add(ctx.bpjsCard ? 'warn' : 'block', 'ELIGIBILITY', ctx.bpjsCard ? 'Verifikasi kepesertaan & hak kelas' : 'No. kartu BPJS belum diisi', ctx.bpjsCard ? 'Pasien baru — cek status peserta di V-Claim.' : 'Isi No. kartu BPJS pada form pasien baru.');
  }

  // (6) rujukan FKTP (kunjungan pertama rawat jalan BPJS tanpa SKDP)
  if (jkn && rj && visitType === 'outpatient' && !ctx.skdp && !letter && linkType !== 'internal_referral') {
    if (!ctx.referral) add('block', 'REFERRAL', 'Nomor rujukan FKTP wajib', 'Kunjungan pertama rawat jalan BPJS memerlukan rujukan FKTP yang masih berlaku, atau Surat Kontrol untuk kunjungan lanjutan.');
    else if (ctx.referralDate) {
      const age = days(serviceDate, ctx.referralDate);
      if (age < 0) add('block', 'REFERRAL', 'Tanggal rujukan setelah tanggal kunjungan', 'Periksa tanggal rujukan.');
      else if (age > RULES.REFERRAL_DAYS) add('block', 'REFERRAL', `Rujukan kedaluwarsa (${age} hari)`, `Masa berlaku rujukan ${RULES.REFERRAL_DAYS} hari sejak diterbitkan. Minta rujukan baru dari FKTP.`);
      else if (age > RULES.REFERRAL_WARN_DAYS) add('info', 'REFERRAL', `Rujukan berlaku ${RULES.REFERRAL_DAYS - age} hari lagi`, 'Ingatkan pasien untuk memperbarui rujukan sebelum kontrol berikutnya.');
      else add('ok', 'REFERRAL', `Rujukan berlaku (hari ke-${age})`);
    } else add('info', 'REFERRAL', 'Tanggal rujukan belum diisi', 'Isi tanggal rujukan agar masa berlaku 90 hari dapat dicek otomatis.');
  }

  if (jkn && emergency) add('info', 'IGD_EPISODE', 'IGD → rawat inap = satu episode',
    'Bila pasien MRS dari IGD, SEP rawat inap diterbitkan dari IGD pada hari yang sama; layanan IGD masuk paket rawat inap.');
  if (linkType === 'switch_igd') add('info', 'SWITCH', 'Alih dari poli eksekutif', 'Episode poli eksekutif sebelumnya ditutup dengan penjamin asalnya; IGD memulai episode baru dengan penjamin yang dipilih.');

  const order = { block: 0, warn: 1, info: 2, ok: 3 };
  checks.sort((a, b) => order[a.level] - order[b.level]);
  return { checks, blocked: checks.some(c => c.level === 'block'), needAck: checks.filter(c => c.level === 'warn').map(c => c.code), parent, letter, jkn };
}

// Ack valid: setiap warn dikonfirmasi; warn tertentu wajib alasan ≥5 karakter
export function missingAck(result, ack = {}) {
  return result.checks.filter(c => c.level === 'warn' && !(ack?.[c.code] && (!c.reason || String(ack[c.code]).trim().length >= 5)));
}

export async function logGuard({ registrationId = null, patientId = null, context, result, ack = null, outcome, actorId }) {
  await q(`INSERT INTO reg.claim_guard_log (registration_id, patient_id, context, checks, acknowledged, outcome, actor_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [registrationId, patientId, context, JSON.stringify(result.checks.filter(c => c.level !== 'ok').map(({ level, code, title }) => ({ level, code, title }))), ack ? JSON.stringify(ack) : null, outcome, actorId]).catch(() => {});
}
