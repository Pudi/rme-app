import { notFound, redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { currentUser } from '@/lib/auth';
import { can, getAccess } from '@/lib/access';
import { registrationDetail, audit, VISIT_LABEL } from '@/lib/registration';
import { REG_MENUS } from '@/lib/reg-http';
import { GENDER_LABEL } from '@/lib/nik';
import PrintNow from './PrintNow';

export const metadata = { title: 'Cetak - RME NOTOPURO' };
const fmtD = d => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-') : '-');
const fmtT = t => (t ? new Date(t).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) : '');

/* Bukti pendaftaran & gelang pasien (FR-011). QR hanya berisi nomor internal (tanpa data pribadi). */
export default async function Page({ params }) {
  const { kind, id } = await params;
  if (!['bukti', 'gelang'].includes(kind)) notFound();
  const user = await currentUser();
  if (!user) redirect('/login');
  const access = await getAccess(user, {});
  if (!REG_MENUS.some(m => can(access, m, 'read'))) redirect('/dashboard');
  const r = await registrationDetail(id);
  if (!r) notFound();
  const p = r.patient;
  await audit(user.id, kind === 'gelang' ? 'PRINT_WRISTBAND' : 'PRINT_RECEIPT', { patientId: r.patient_id, resourceType: 'registration', resourceId: r.registration_id });
  const code = kind === 'gelang' ? r.encounter_number : r.registration_number;
  const qr = await QRCode.toString(code, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
  const idLine = p.mrn || p.temp_id;

  return (
    <main className="print-page">
      <PrintNow />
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
            <dt>Jenis</dt><dd>{VISIT_LABEL[r.visit_type]} · {r.payer_name}</dd>
            <dt>Tanggal</dt><dd>{fmtD(r.service_date)}{r.registered_at ? ` · Jam ${fmtT(r.registered_at)}` : ''}</dd>
            <dt>No. Reg</dt><dd>{r.registration_number}</dd>
          </dl>
          {r.registration_status === 'cancelled' && <p className="slip-void">DIBATALKAN</p>}
          <footer>Simpan bukti ini dan tunggu nomor antrean Anda dipanggil.</footer>
        </section>
      ) : (
        <section className="band">
          <div className="band-txt">
            <small>RSUD R.T. NOTOPURO</small>
            <b>{p.full_name}</b>
            <span>{p.temp_id ? `ID SEMENTARA : ${p.temp_id}` : `RM : ${p.mrn}`}</span>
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
