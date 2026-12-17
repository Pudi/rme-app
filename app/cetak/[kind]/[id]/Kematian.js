import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import PrintNow from './PrintNow';
import { forPrint } from '@/lib/ucod';
import { MANNER, PREG, STATUS_LABEL } from '@/lib/ucod-engine';
import { fmtInterval } from '@/lib/ucod-codes';
import { GENDER_LABEL } from '@/lib/nik';
import { rm7 } from '@/lib/mrn';

const WIB = { timeZone: 'Asia/Jakarta' };
const fmtDT = t => (t ? `${new Date(t).toLocaleDateString('id-ID', { ...WIB, day: '2-digit', month: 'long', year: 'numeric' })}, pukul ${new Date(t).toLocaleTimeString('id-ID', { ...WIB, hour: '2-digit', minute: '2-digit' }).replace('.', ':')} WIB` : '-');
const fmtD = t => (t ? new Date(t).toLocaleDateString('id-ID', { ...WIB, day: 'numeric', month: 'long', year: 'numeric' }) : '-');
const ageOf = (birth, at) => {
  if (!birth || !at) return '';
  const d = Math.max(0, Math.round((new Date(at) - new Date(`${birth}T00:00:00+07:00`)) / 864e5));
  return d < 28 ? `${d} hari` : d < 365 ? `${Math.floor(d / 30.4)} bulan` : `${Math.floor(d / 365.25)} tahun`;
};
const LINE = ['a', 'b', 'c', 'd'];
const LINE_HINT = ['Penyebab langsung', 'Akibat dari (atau sebagai konsekuensi dari)', 'Akibat dari (atau sebagai konsekuensi dari)', 'Akibat dari (atau sebagai konsekuensi dari)'];

/* Sertifikat Medis Penyebab Kematian (v0.103.0) — format internasional WHO, A4. QR hanya berisi nomor sertifikat (tanpa data pribadi). */
export default async function Kematian({ id, user, can, printer }) {
  let r; try { r = await forPrint(user, can, id); } catch { notFound(); }
  if (!r) notFound();
  const { c, p, content, nm } = r;
  const final = c.status === 'issued';
  const no = c.certificate_no || 'DRAF';
  const qr = await QRCode.toString(no, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
  const cond = x => <><b>{x.code || '—'}</b> {x.text || nm[x.code] || ''}{x.late_effect ? ' (efek lanjut)' : ''}</>;
  const lic = c.certifier_lic || {};
  const ucodName = c.ucod_code ? nm[c.ucod_code] || '' : '';
  return (
    <main className="print-page">
      <PrintNow printer={printer} />
      <section className="kt-sheet">
        {c.status !== 'issued' && <div className="kt-wm" aria-hidden="true">{c.status === 'void' ? 'DIBATALKAN' : 'DRAF — BELUM DITERBITKAN'}</div>}
        <header className="doc-kop"><div><b>RSUD R.T. NOTOPURO SIDOARJO</b><small>Jl. Mojopahit No. 667 Sidoarjo</small></div><h1>SERTIFIKAT MEDIS PENYEBAB KEMATIAN</h1></header>
        <div className="doc-no"><div><small>Nomor sertifikat{c.revision > 1 ? ` · revisi ${c.revision}` : ''}</small><b>{no}</b></div><div className="slip-qr" dangerouslySetInnerHTML={{ __html: qr }} /></div>

        <h2 className="kt-h">Identitas</h2>
        <dl className="kt-kv">
          {[['Nama', p.full_name], ['No. RM', rm7(p.mrn) || '-'], ['Jenis kelamin', GENDER_LABEL[p.gender_code] || '-'], ['Tanggal lahir', `${fmtD(p.birth_date)}${p.birth_date ? ` · usia ${ageOf(p.birth_date, c.death_at)}` : ''}`],
            ['Waktu kematian', fmtDT(c.death_at)], ['Tempat kematian', c.death_place || p.place || '-'], ['No. kunjungan', p.encounter_number || '-']]
            .map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>

        <h2 className="kt-h">Bagian I — Penyebab kematian (laporkan penyakit/kondisi yang langsung menyebabkan kematian pada baris a, lalu berurutan ke penyebab sebelumnya)</h2>
        <table className="kt-tb">
          <thead><tr><th style={{ width: '9mm' }} /><th>Penyakit atau kondisi</th><th style={{ width: '38mm' }}>Selang waktu awitan sampai meninggal</th></tr></thead>
          <tbody>
            {LINE.map((l, i) => {
              const cs = content.part1[i]?.conditions || [];
              return (
                <tr key={l}>
                  <td className="kt-l">{l}</td>
                  <td><small>{LINE_HINT[i]}</small>{cs.length ? cs.map((x, k) => <div key={k}>{cond(x)}</div>) : <div className="kt-dim">—</div>}</td>
                  <td>{cs.length ? cs.map((x, k) => <div key={k}>{fmtInterval(x.interval_value, x.interval_unit) || '—'}</div>) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <h2 className="kt-h">Bagian II — Kondisi penting lain yang berperan tetapi tidak berkaitan langsung dengan rantai di atas</h2>
        <div className="kt-box">{content.part2.length ? content.part2.map((x, k) => <div key={k}>{cond(x)}</div>) : <span className="kt-dim">Tidak ada</span>}</div>

        <dl className="kt-kv">
          {[['Cara kematian', MANNER[content.external?.manner] || '-'],
            ...(content.external?.manner && content.external.manner !== 'natural' ? [['Penyebab eksternal', `${content.external.code ? `${content.external.code} ` : ''}${content.external.text || nm[content.external.code] || ''}`.trim() || '-'], ['Tempat kejadian', content.external.place || '-']] : []),
            ...(content.pregnancy ? [['Kehamilan', PREG[content.pregnancy]]] : []),
            ['Operasi 4 minggu terakhir', content.surgery?.done == null ? '-' : content.surgery.done ? `Ya${content.surgery.date ? `, ${fmtD(content.surgery.date)}` : ''}${content.surgery.reason ? ` — ${content.surgery.reason}` : ''}` : 'Tidak'],
            ['Autopsi', ({ none: 'Tidak dilakukan', done: 'Sudah dilakukan', planned: 'Direncanakan' })[content.autopsy] || '-'],
            ...(content.remarks ? [['Keterangan', content.remarks]] : [])]
            .map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>

        {final && c.ucod_code && (
          <div className="kt-ucod-box">
            <small>Penyebab dasar kematian (UCoD) — ICD-10</small>
            <div><b className="kt-ucode-p">{c.ucod_code}</b> <span>{ucodName}</span></div>
            <small>{STATUS_LABEL[c.ucod_status] || ''}{c.ucod_source === 'engine' && c.ucod_status !== 'confirmed' ? ' — ditetapkan engine berbasis aturan ICD-10 WHO Vol. 2; belum diverifikasi koder.' : c.ucod_source === 'coder' ? ' — diverifikasi koder rekam medis.' : ''}</small>
          </div>
        )}
        {c.status === 'void' && <p className="slip-void">DIBATALKAN{c.void_reason ? ` — ${c.void_reason}` : ''}</p>}

        <div className="doc-sign kt-sign"><div />
          <div><small>Sidoarjo, {fmtD(c.issued_at || new Date())}<br />Dokter yang menerbitkan</small>
            <span><b>{c.certifier_name || '(......................................)'}</b>{lic.specialty ? <><br />{lic.specialty}</> : null}{lic.str ? <><br />STR {lic.str}</> : null}{lic.sip ? <><br />SIP {lic.sip}</> : null}</span></div></div>
        <footer className="doc-foot">Kode penyebab dasar ditetapkan menurut ICD-10 WHO Vol. 2. Dicetak {new Date().toLocaleString('id-ID', { ...WIB })} oleh {user.nama} · {no}</footer>
      </section>
    </main>
  );
}
