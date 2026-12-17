import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import PrintNow from './PrintNow';
import { getTransfer } from '@/lib/inv-dist';

const WIB = { timeZone: 'Asia/Jakarta' };
const fmtDT = t => (t ? `${new Date(t).toLocaleDateString('id-ID', { ...WIB, day: '2-digit', month: 'short', year: 'numeric' })} ${new Date(t).toLocaleTimeString('id-ID', { ...WIB, hour: '2-digit', minute: '2-digit' }).replace('.', ':')}` : '-');
const fmtED = s => (s ? `${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '-');
const nf = v => Number(v || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });

/* Manifest transfer antar-lokasi (v0.106.0): daftar petik (urut rak/bin) + QR token kemasan. QR hanya berisi token transfer (tanpa data pribadi). */
export default async function Manifest({ id, user, printer }) {
  let r; try { r = await getTransfer(id); } catch { notFound(); }
  const { transfer: t, lines, picks } = r;
  const qr = t.qr_token ? await QRCode.toString(t.qr_token, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) : '';
  const byLine = new Map(lines.map(l => [l.id, l]));
  return (
    <main className="print-page">
      <PrintNow printer={printer} />
      <section className="sf-manifest">
        <header className="doc-kop"><div><b>RSUD R.T. NOTOPURO SIDOARJO</b><small>Instalasi Farmasi</small></div><h1>MANIFEST DISTRIBUSI OBAT / BMHP</h1></header>
        <div className="doc-no"><div><small>Nomor transfer{t.cito ? ' · CITO' : ''}</small><b>{t.number}</b></div>{qr && <div className="slip-qr" dangerouslySetInnerHTML={{ __html: qr }} />}</div>
        <dl className="sf-mf-d">
          <dt>Dari</dt><dd>{t.from_code} · {t.from_name}</dd><dt>Ke</dt><dd>{t.to_code} · {t.to_name}</dd>
          <dt>Diminta</dt><dd>{fmtDT(t.requested_at)} · {t.requested_by_name || '-'}</dd>
          <dt>Status</dt><dd>{t.status}{t.packed_at ? ` · dikemas ${fmtDT(t.packed_at)}` : ''}</dd>
          {t.note && <><dt>Catatan</dt><dd>{t.note}</dd></>}
        </dl>
        <table className="sf-mf-t"><thead><tr><th>Bin</th><th>Obat / BMHP</th><th>Batch</th><th>ED</th><th className="r">Jumlah</th><th className="r">Diterima</th></tr></thead>
          <tbody>{picks.length ? picks.map(p => <tr key={p.id}><td>{p.bin || '-'}</td><td><b>{p.name}</b>{byLine.get(p.line_id)?.cold_chain && ' ❄'}</td><td>{p.batch_no}</td><td>{fmtED(p.expiry)}</td><td className="r">{nf(p.qty)} {p.unit}</td><td className="r">{p.qty_received != null ? nf(p.qty_received) : '____'}</td></tr>)
            : lines.map(l => <tr key={l.id}><td>-</td><td><b>{l.name}</b></td><td colSpan={2}><i>belum dipetik</i></td><td className="r">{nf(l.qty_req)} {l.unit}</td><td className="r">____</td></tr>)}</tbody></table>
        <div className="sf-mf-s"><div><small>Penyiap / pengirim</small><span>{t.shipped_by_name || ''}</span></div><div><small>Penerima</small><span>{t.received_by_name || ''}</span></div></div>
        <footer className="sf-mf-f">Periksa jumlah dan ED saat serah-terima. Pindai kode QR pada kemasan di aplikasi Farmasi › Distribusi Depo untuk mengirim/menerima. Dicetak oleh {user.nama} · {fmtDT(new Date())}</footer>
      </section>
    </main>
  );
}
