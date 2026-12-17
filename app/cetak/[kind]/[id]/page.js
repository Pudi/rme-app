import { notFound, redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { currentUser } from '@/lib/auth';
import { can, getAccess } from '@/lib/access';
import { registrationDetail, audit, revealIdentifier, VISIT_LABEL } from '@/lib/registration';
import { controlLetter } from '@/lib/admission';
import { REG_MENUS } from '@/lib/reg-http';
import { GENDER_LABEL } from '@/lib/nik';
import PrintNow from './PrintNow';
import { rm7 } from '@/lib/mrn';
import { detail as risDetail } from '@/lib/ris';
import { MOD_TYPES } from '@/lib/ris-logic';
import Kematian from './Kematian';
import Manifest from './Manifest';

export const metadata = { title: 'Cetak - RME NOTOPURO' };
const fmtD = d => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-') : '-');
const fmtT = t => (t ? new Date(t).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) : '');

/* Bukti pendaftaran & gelang pasien (FR-011). QR hanya berisi nomor internal (tanpa data pribadi). */
const LINE = { reguler: 'Rawat Jalan Spesialis', eksekutif: 'Rawat Jalan Eksekutif', igd: 'Gawat Darurat' };

export default async function Page({ params, searchParams }) {
  const { kind, id } = await params;
  const sp = (await searchParams) || {};
  if (!['bukti', 'gelang', 'sep', 'skdp', 'jadwal-rad', 'kematian', 'manifest'].includes(kind)) notFound();
  const user = await currentUser();
  if (!user) redirect('/login');
  const access = await getAccess(user, {});
  if (kind === 'jadwal-rad') { // v0.93.0: jadwal & persiapan pemeriksaan radiologi (RIS) — hak menu Radiologi, bukan Pendaftaran
    if (!can(access, 'svc.penunjang_medis.rad', 'read')) redirect('/dashboard');
    return <JadwalRad id={id} user={user} printer={sp.printer} />;
  }
  if (kind === 'kematian') { // v0.103.0: sertifikat medis penyebab kematian — hak menu Sertifikat Kematian
    if (!can(access, 'svc.kematian.daftar', 'read')) redirect('/dashboard');
    return <Kematian id={id} user={user} can={(m, a = 'read') => can(access, m, a)} printer={sp.printer} />;
  }
  if (kind === 'manifest') { // v0.106.0: manifest distribusi gudang/depo — hak menu Farmasi › Gudang atau Persediaan
    if (!can(access, 'svc.resep.gudang', 'read') && !can(access, 'svc.resep.stok', 'read')) redirect('/dashboard');
    return <Manifest id={id} user={user} printer={sp.printer} />;
  }
  if (!REG_MENUS.some(m => can(access, m, 'read'))) redirect('/dashboard');
  if (kind === 'skdp') return <Skdp id={id} user={user} printer={sp.printer} />;
  const r = await registrationDetail(id);
  if (!r) notFound();
  const p = r.patient;
  if (kind === 'sep') return <Sep r={r} user={user} printer={sp.printer} />;
  await audit(user.id, kind === 'gelang' ? 'PRINT_WRISTBAND' : 'PRINT_RECEIPT', { patientId: r.patient_id, resourceType: 'registration', resourceId: r.registration_id });
  const code = kind === 'gelang' ? r.encounter_number : r.registration_number;
  const qr = await QRCode.toString(code, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
  const idLine = rm7(p.mrn) || p.temp_id;

  return (
    <main className="print-page">
      <PrintNow printer={sp.printer} band={kind === 'gelang' ? (p.gender_code === 'female' ? 'pink' : p.gender_code === 'male' ? 'biru' : '') : ''} />
      {kind === 'bukti' ? (
        <section className="slip">
          <header><b>RSUD R.T. NOTOPURO SIDOARJO</b><span>BUKTI PENDAFTARAN</span></header>
          <div className="slip-main">
            <div><small>No. Antrean</small><div className="slip-no">{r.queue_number || '-'}</div></div>
            <div className="slip-qr" dangerouslySetInnerHTML={{ __html: qr }} />
          </div>
          <dl>
            <dt>Nama</dt><dd>{p.full_name}</dd>
            <dt>RM</dt><dd>{idLine}</dd>
            <dt>Poliklinik</dt><dd>{r.clinic_name}</dd>
            <dt>Jenis</dt><dd>{LINE[r.service_line] || VISIT_LABEL[r.visit_type]} · {r.payer_name}</dd>
            {r.sep_number && <><dt>No. SEP</dt><dd>{r.sep_number}</dd></>}
            <dt>Tanggal</dt><dd>{fmtD(r.service_date)}{r.registered_at ? ` · Jam ${fmtT(r.registered_at)}` : ''}</dd>
            <dt>No. Reg</dt><dd>{r.registration_number}</dd>
          </dl>
          {r.registration_status === 'cancelled' && <p className="slip-void">DIBATALKAN</p>}
          <footer>Simpan bukti ini dan tunggu nomor antrean Anda dipanggil.</footer>
        </section>
      ) : (
        <section className={`band ${p.gender_code === 'female' ? 'band-p' : p.gender_code === 'male' ? 'band-l' : ''}`}>
          <div className="band-txt">
            <small>RSUD R.T. NOTOPURO</small>
            <b>{p.full_name}</b>
            <span>{p.temp_id ? `ID SEMENTARA : ${p.temp_id}` : `RM : ${rm7(p.mrn)}`}</span>
            <span>{p.temp_id && p.patient_status === 'temporary' ? (p.birth_date ? `Perkiraan usia ±${new Date().getFullYear() - Number(p.birth_date.slice(0, 4))} th · ` : '') : p.birth_date ? `Tgl Lahir : ${fmtD(p.birth_date)} · ` : ''}{GENDER_LABEL[p.gender_code] || ''}</span>
            <span>{r.encounter_class === 'EMER' ? 'IGD' : 'KUNJ'} : {r.encounter_number}</span>
            <span>Tgl : {fmtD(r.service_date)} {fmtT(r.period_start || r.created_at)}</span>
          </div>
          <div className="band-qr" dangerouslySetInnerHTML={{ __html: qr }} />
        </section>
      )}
    </main>
  );
}

const Kop = ({ title }) => <header className="doc-kop"><div><b>RSUD R.T. NOTOPURO SIDOARJO</b><small>Jl. Mojopahit No. 667 Sidoarjo</small></div><h1>{title}</h1></header>;

/* Lembar SEP (cetak dari data lokal; nomor dari bridging V-Claim atau dicatat manual dari aplikasi V-Claim) */
async function Sep({ r, user, printer }) {
  if (r.payer_group !== 'jkn') notFound();
  const p = r.patient;
  const card = await revealIdentifier(r.patient_id, 'BPJS');
  await audit(user.id, 'PRINT_SEP', { patientId: r.patient_id, resourceType: 'registration', resourceId: r.registration_id });
  const rows = [['No. SEP', r.sep_number || 'BELUM TERBIT'], ['Tgl. SEP', fmtD(r.sep_at || r.service_date)], ['No. Kartu', card || '-'], ['No. RM', rm7(p.mrn)],
    ['Nama Peserta', p.full_name], ['Tgl. Lahir', `${fmtD(p.birth_date)} · ${GENDER_LABEL[p.gender_code] || ''}`], ['Sub/Spesialis', r.visit_type === 'emergency' ? 'IGD' : r.clinic_name],
    ['Jenis Rawat', r.visit_type === 'inpatient' ? 'Rawat Inap' : 'Rawat Jalan'], ['Layanan', LINE[r.service_line] || '-'], ['Kelas Hak', r.bpjs_class ? `Kelas ${r.bpjs_class}` : '-'],
    ['No. Rujukan', r.referral_number || (r.skdp_number ? `SKDP ${r.skdp_number}` : '-')], ['Catatan', r.notes || '-']];
  return (
    <main className="print-page">
      <PrintNow printer={printer} />
      <section className="doc a5">
        <Kop title="SURAT ELEGIBILITAS PESERTA" />
        {!r.sep_number && <p className="slip-void">SEP BELUM TERBIT — BUKAN DOKUMEN KLAIM</p>}
        <dl className="doc-kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <div className="doc-sign"><div><small>Pasien/Keluarga Pasien</small><span>(......................................)</span></div>
          <div><small>Petugas</small><span>{r.sep_by_nama || user.nama}</span></div></div>
        <footer className="doc-foot">{r.sep_status === 'manual' ? 'Nomor SEP dicatat dari aplikasi V-Claim.' : r.sep_status === 'terbit' ? 'Diterbitkan melalui bridging V-Claim.' : ''} Dicetak {new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} · {r.registration_number}</footer>
      </section>
    </main>
  );
}

/* Surat Kontrol / SKDP (Surat Keterangan Dalam Perawatan) */
async function Skdp({ id, user, printer }) {
  const l = await controlLetter(id);
  if (!l) notFound();
  const pr = await registrationDetail(l.source_registration_id || '');
  const p = pr?.patient;
  await audit(user.id, 'PRINT_CONTROL_LETTER', { patientId: l.patient_id, resourceType: 'control_letter', resourceId: l.letter_id });
  const qr = await QRCode.toString(l.letter_number, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
  return (
    <main className="print-page">
      <PrintNow printer={printer} />
      <section className="doc a5">
        <Kop title={l.kind === 'spri' ? 'SURAT PERINTAH RAWAT INAP' : 'SURAT KONTROL (SKDP)'} />
        <div className="doc-no"><div><small>Nomor</small><b>{l.letter_number}</b>{l.bpjs_number && <span>No. V-Claim: {l.bpjs_number}</span>}</div><div className="slip-qr" dangerouslySetInnerHTML={{ __html: qr }} /></div>
        <p>Yang bertanda tangan di bawah ini menerangkan bahwa pasien:</p>
        <dl className="doc-kv">
          {[['Nama', p?.full_name], ['No. RM', rm7(p?.mrn)], ['Tgl. Lahir', fmtD(p?.birth_date)], ['Diagnosa', l.diagnosis || '-'], ['Kunjungan asal', `${l.source_clinic || '-'} · ${fmtD(l.source_date)}${l.sep_number ? ` · SEP ${l.sep_number}` : ''}`]]
            .map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '-'}</dd></div>)}
        </dl>
        <p>{l.kind === 'spri' ? 'Perlu dirawat inap mulai tanggal' : 'Masih dalam perawatan dan dijadwalkan kontrol kembali pada'}:</p>
        <div className="doc-plan"><b>{new Date(`${l.control_date}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</b><span>{l.clinic_name}</span></div>
        {l.reason && <p className="small">Keterangan: {l.reason}</p>}
        <div className="doc-sign"><div /><div><small>DPJP</small><span>{l.practitioner_name || '(......................................)'}</span></div></div>
        <footer className="doc-foot">Bawa surat ini, kartu identitas, dan kartu JKN saat kontrol. Berlaku untuk satu kali kunjungan kontrol.</footer>
      </section>
    </main>
  );
}

/* Jadwal & persiapan pemeriksaan radiologi (RIS): nomor antrian, waktu, instruksi persiapan. QR hanya berisi nomor order (accession). */
async function JadwalRad({ id, user, printer }) {
  let d; try { d = await risDetail(id); } catch { notFound(); }
  const a = d.appointment;
  await audit(user.id, 'PRINT_RIS_SCHEDULE', { patientId: a.patient_id, encounterId: a.encounter_id, resource: 'ris.appointment' });
  const qr = await QRCode.toString(a.order_number, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
  const t = new Date(a.scheduled_start);
  const day = t.toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const hm = x => new Date(x).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }).replace('.', ':');
  return (
    <main className="print-page">
      <PrintNow printer={printer} />
      <section className="doc a5 ris-slip">
        <Kop title={`JADWAL PEMERIKSAAN ${(MOD_TYPES[a.mod_type]?.label || 'RADIOLOGI').toUpperCase()}`} />
        <div className="doc-no"><div><small>No. Antrian</small><b>{a.queue_label}</b><span>Order {a.order_number}</span></div><div className="slip-qr" dangerouslySetInnerHTML={{ __html: qr }} /></div>
        <dl className="doc-kv">
          {[['Nama', a.full_name], ['No. RM', rm7(a.mrn)], ['Tgl. Lahir', fmtD(a.birth_date)], ['Pemeriksaan', a.exams], ['Lokasi', `${a.modality_name}${a.room ? ` · ${a.room}` : ''}`]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '-'}</dd></div>)}
        </dl>
        <div className="doc-plan"><b>{day}</b><span>Pukul {hm(a.scheduled_start)} WIB · hadir 30 menit lebih awal</span></div>
        {(d.exam.fasting_hours > 0 || a.contrast) && <p><b>{d.exam.fasting_hours > 0 ? `Puasa ${d.exam.fasting_hours} jam sebelum pemeriksaan (boleh minum air putih). ` : ''}{a.contrast ? 'Pemeriksaan memakai kontras: bawa hasil kreatinin terbaru dan beri tahu petugas bila pernah alergi kontras.' : ''}</b></p>}
        {d.exam.prep && <p className="small" style={{ whiteSpace: 'pre-line' }}>{d.exam.prep}</p>}
        <footer className="doc-foot">Bawa kartu identitas, kartu JKN/asuransi, dan surat pengantar. Bila berhalangan hadir, hubungi Instalasi Radiologi untuk menjadwalkan ulang. Dicetak {new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })}.</footer>
      </section>
    </main>
  );
}
