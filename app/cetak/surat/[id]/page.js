import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { headers } from 'next/headers';
import { currentUser } from '@/lib/auth';
import { can, getAccess } from '@/lib/access';
import { printable, MENU } from '@/lib/hdm';
import { WlError } from '@/lib/worklist';
import PrintNow from '../../[kind]/[id]/PrintNow';

export const metadata = { title: 'Cetak Surat - RME NOTOPURO' };
const fmt = t => (t ? new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');

/* Cetak surat HDM dari snapshot kanonik yang di-hash — isi cetakan = isi yang ditandatangani. Draft dicetak berwatermark. */
export default async function Page({ params }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) redirect('/login');
  const access = await getAccess(user, {});
  const c = (m, a = 'read') => can(access, m, a);
  if (!c(MENU.docs)) redirect('/dashboard');
  let x;
  try { x = await printable(user, id, c); } catch (e) { if (e instanceof WlError) return <main className="print-page"><p>{e.message}</p></main>; throw e; }
  const { d, render: p, snapshot: s } = x;
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') || 'https'}://${h.get('host')}`;
  const vurl = d.verify_token ? `${origin}/verifikasi/surat/${d.verify_token}` : '';
  const qr = vurl ? await QRCode.toString(vurl, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) : '';
  const en = p.locale === 'en-US';
  const wm = d.status === 'ISSUED' ? '' : d.status === 'REVOKED' ? 'DICABUT — TIDAK BERLAKU' : d.status === 'SUPERSEDED' ? 'DIGANTIKAN — TIDAK BERLAKU' : 'DRAFT — BELUM SAH';
  const day = s?.issued_at ? new Date(s.issued_at).toLocaleDateString(en ? 'en-GB' : 'id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'long', year: 'numeric' }) : '……………………';
  return (
    <main className="print-page">
      <PrintNow />
      <article className="hd-print">
        {wm && <div className="dc-doc-wm" aria-hidden="true">{wm}</div>}
        <header className="hd-print-k">
          <img src="/brand/logo-rsud-128.png" alt="" width={64} height={64} />
          <div><small>PEMERINTAH KABUPATEN SIDOARJO</small><b>RUMAH SAKIT UMUM DAERAH R.T. NOTOPURO</b><small>Jl. Mojopahit No. 667 Sidoarjo · Telp. (031) 8961649</small></div>
        </header>
        <h1>{p.title}</h1>
        <p className="hd-print-no">{en ? 'No.' : 'Nomor'} : {d.doc_number || '……………………'}</p>
        {p.opening && <p>{p.opening}</p>}
        {p.rows.length > 0 && <table><tbody>{p.rows.map(r => <tr key={r.key}><th>{r.label}</th><td>: {r.value || '……………………'}</td></tr>)}</tbody></table>}
        {p.body.map((t, i) => <p key={i}>{t}</p>)}
        {p.closing && <p>{p.closing}</p>}
        <section className="hd-print-s">
          {p.signer?.kind === 'PATIENT' && <div><small>{p.signer.role}</small><span className="hd-print-blank" /><b>( {s?.form?.pembuat || '……………………'} )</b></div>}
          <div><small>{s?.place || 'Sidoarjo'}, {day}</small><small>{p.signer?.kind === 'PATIENT' ? 'Petugas penerima' : p.signer?.role}</small>
            {s ? <span className="hd-print-esig">Ditandatangani secara elektronik</span> : <span className="hd-print-blank" />}
            <b>{s?.signer?.name || '……………………'}</b>{s?.signer?.nip_masked && <small>NIP {s.signer.nip_masked}</small>}</div>
        </section>
        <footer className="dc-doc-f">
          {qr && <span className="dc-doc-qr" dangerouslySetInnerHTML={{ __html: qr }} />}
          <div><b>Verifikasi keaslian</b><small>Pindai QR untuk memastikan surat asli & masih berlaku. Sidik digital SHA-256:</small><code>{x.hash || '— belum terbit —'}</code>
            <small>{p.form_code ? `${p.form_code} · ` : ''}dicetak {fmt(new Date())} oleh {user.nama}</small>
            <small>Tanda tangan elektronik sesuai UU 11/2008 jo. UU 1/2024 (ITE) & PP 71/2019; rekam medis elektronik sesuai Permenkes 24/2022.</small></div>
        </footer>
      </article>
    </main>
  );
}
