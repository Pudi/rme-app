import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { one } from '@/lib/db';
import { authorizeEncounter, audit } from '@/lib/worklist';
import { REFERRAL_FIELDS } from '@/lib/referral';
import { GENDER_LABEL } from '@/lib/nik';
import { rm7 } from '@/lib/mrn';
import PrintNow from '../../[kind]/[id]/PrintNow';

export const metadata = { title: 'Surat Rujukan - RME NOTOPURO' };
const fmtD = d => (d ? (d instanceof Date ? d : new Date(`${String(d).slice(0, 10)}T00:00:00`)).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-') : '-');

/* Surat rujukan keluar (v0.84.0): dari status pulang Dirujuk / Pindah RS beserta ringkasan rujukan */
export default async function Page({ params }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) redirect('/login');
  try { await authorizeEncounter(user, id); } catch { notFound(); }
  const r = await one(`SELECT c.disposition, c.refer_to, c.referral, c.decided_at, u.nama AS dpjp, e.encounter_number, e.encounter_class,
      p.full_name, p.mrn, p.birth_date, p.gender_code, p.patient_id,
      (SELECT d.code || ' ' || d.display FROM cws.diagnosis d WHERE d.encounter_id = c.encounter_id AND d.rank = 'primary' AND d.status = 'active' LIMIT 1) AS dx
    FROM cws.discharge c JOIN reg.encounter e ON e.encounter_id = c.encounter_id JOIN reg.patient p ON p.patient_id = e.patient_id LEFT JOIN users u ON u.id = c.decided_by
    WHERE c.encounter_id = $1 AND c.revoked_at IS NULL AND c.disposition IN ('dirujuk','pindah_rs')`, [id]);
  if (!r || !r.referral) notFound();
  await audit(user.id, 'PRINT_REFERRAL', { patientId: r.patient_id, encounterId: id, resource: 'discharge' });
  return (
    <main className="print-page">
      <PrintNow />
      <section className="doc a5">
        <header className="doc-kop"><div><b>RSUD R.T. NOTOPURO SIDOARJO</b><small>Jl. Mojopahit No. 667 Sidoarjo</small></div><h1>SURAT RUJUKAN</h1></header>
        <p>Kepada Yth. TS dokter jaga <b>{r.refer_to || '-'}</b>. Mohon penanganan lebih lanjut untuk pasien:</p>
        <dl className="doc-kv">
          {[['Nama', r.full_name], ['No. RM', rm7(r.mrn)], ['Tgl. Lahir', `${fmtD(r.birth_date)} · ${GENDER_LABEL[r.gender_code] || ''}`], ['No. Kunjungan', r.encounter_number], ['Diagnosa', r.dx || '-'],
            ...REFERRAL_FIELDS.map(([k, l]) => [l, r.referral[k]])].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '-'}</dd></div>)}
        </dl>
        <div className="doc-sign"><div /><div><small>Dokter perujuk</small><span>{r.dpjp || '(......................................)'}</span></div></div>
        <footer className="doc-foot">Dirujuk {new Date(r.decided_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB · dicetak {new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })}</footer>
      </section>
    </main>
  );
}
