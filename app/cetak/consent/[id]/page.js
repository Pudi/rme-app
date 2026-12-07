import { notFound, redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { headers } from 'next/headers';
import { currentUser } from '@/lib/auth';
import { can, getAccess } from '@/lib/access';
import { printable, MENU, DOMAIN_LABEL, DECISION_LABEL } from '@/lib/dcms';
import { WlError } from '@/lib/worklist';
import PrintNow from '../../[kind]/[id]/PrintNow';
import { rm7 } from '@/lib/mrn';

export const metadata = { title: 'Cetak Persetujuan - RME NOTOPURO' };
const fmt = t => (t ? new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const fmtD = d => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }) : '-');
const PTYPE = { PATIENT: 'Pasien', REPRESENTATIVE: 'Wakil pasien', EXPLAINER: 'Pemberi penjelasan', WITNESS: 'Saksi', INTERPRETER: 'Penerjemah' };
const CHOICE = { OPT_IN: 'Ya', OPT_OUT: 'Tidak', ACKNOWLEDGED: 'Diketahui', NOT_APPLICABLE: '-' };

/* Cetak dokumen persetujuan final dari snapshot kanonik yang di-hash — isi cetakan = isi yang ditandatangani. */
export default async function Page({ params }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) redirect('/login');
  const access = await getAccess(user, {});
  const c = (m, a = 'read') => can(access, m, a);
  if (!c(MENU.dashboard)) redirect('/dashboard');
  let x;
  try { x = await printable(user, id, c); } catch (e) { if (e instanceof WlError) return <main className="print-page"><p>{e.message}</p></main>; throw e; }
  const r = x.record; const s = x.doc;
  if (!r) notFound();
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') || 'https'}://${h.get('host')}`;
  const vurl = r.document_hash ? `${origin}/verifikasi/consent/${r.consent_id}?h=${r.document_hash.slice(0, 16)}` : '';
  const qr = vurl ? await QRCode.toString(vurl, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) : '';
  const c0 = r.content; const form = s?.form || r.form_data || {};
  const sigOf = t => x.signatures.filter(p => p.participant_type === t);
  const dec = r.domain === 'INFORM' ? r.delivery_status : r.decision_status;
  const watermark = r.lifecycle_status === 'DRAFT' ? 'DRAFT — BELUM SAH' : ['WITHDRAWN', 'REVOKED', 'SUPERSEDED', 'EXPIRED'].includes(r.lifecycle_status) ? `TIDAK BERLAKU (${r.lifecycle_status})` : r.verification_status === 'INVALID' ? 'TIDAK VALID' : '';
  return (
    <main className="print-page">
      <PrintNow />
      <article className="dc-doc">
        {watermark && <div className="dc-doc-wm" aria-hidden="true">{watermark}</div>}
        <header className="dc-doc-h">
          <img src="/brand/logo-rsud-128.png" alt="" width={46} height={46} />
          <div><b>RSUD R.T. NOTOPURO SIDOARJO</b><small>{DOMAIN_LABEL[r.domain]}</small></div>
          <div className="dc-doc-id"><small>No. dokumen</small><b>{r.consent_number}</b><small>{r.template_code} v{r.version_no}</small></div>
        </header>
        <h1>{r.template_name}</h1>
        <table className="dc-doc-pt"><tbody>
          <tr><th>Nama pasien</th><td>{s?.patient?.name || x.encounter.full_name}</td><th>No. RM</th><td>{rm7(s?.patient?.mrn || x.encounter.mrn) || '-'}</td></tr>
          <tr><th>Tanggal lahir</th><td>{fmtD(s?.patient?.birth_date || x.encounter.birth_date)}</td><th>Episode</th><td>{x.encounter.encounter_number}</td></tr>
          {r.procedure_label && <tr><th>Tindakan</th><td colSpan={3}>{r.procedure_label}</td></tr>}
        </tbody></table>
        {c0.intro && <p>{c0.intro}</p>}
        {(c0.sections || []).map((sec, i) => <section key={i}><h2>{i + 1}. {sec.title}</h2><p>{sec.body}</p></section>)}
        {(c0.fields || []).length > 0 && <table className="dc-doc-pt"><tbody>{c0.fields.map(f => <tr key={f.key}><th>{f.label}</th><td colSpan={3}>{form[f.key] || '-'}</td></tr>)}</tbody></table>}
        {s?.explanation && <section><h2>Penjelasan yang diberikan</h2>
          <p className="dc-doc-meta">Oleh {s.explanation.by} ({s.explanation.profession || '-'}) · {fmt(s.explanation.at)} · bahasa {s.explanation.language} · media {s.explanation.media}{s.explanation.interpreter ? ` · penerjemah ${s.explanation.interpreter}` : ''} · teach-back {s.explanation.teach_back || '-'}</p>
          <ul className="dc-doc-ex">{(c0.explain_items || []).map(([k, l]) => { const it = s.explanation.items?.[k] || {}; return <li key={k}>{it.done ? '☑' : '☐'} <b>{l}</b>{it.text ? `: ${it.text}` : ''}</li>; })}</ul>
          {s.explanation.questions && <p className="dc-doc-meta">Pertanyaan pasien: {s.explanation.questions}</p>}</section>}
        <section className="dc-doc-dec"><h2>Keputusan</h2>
          {c0.statement && <p><i>{c0.statement}</i></p>}
          {s?.decision?.choices ? <table className="dc-doc-pt"><tbody>{s.decision.choices.map(ch => <tr key={ch.i}><td colSpan={3}>{c0.preferences?.[ch.i]?.label || ch.purpose}{ch.recipient ? ` — penerima: ${ch.recipient}` : ''}</td><td><b>{CHOICE[ch.choice]}</b></td></tr>)}</tbody></table>
            : <p className="dc-doc-big">{DECISION_LABEL[dec] || dec}</p>}
          {s?.decision?.reason && <p>Alasan/catatan: {s.decision.reason}</p>}
          {s?.decision && <p className="dc-doc-meta">Dinyatakan secara eksplisit oleh {s.decision.by} · {fmt(s.decision.at)}</p>}
        </section>
        <section className="dc-doc-sigs">
          {[...sigOf('PATIENT'), ...sigOf('REPRESENTATIVE')].map((p, i) => <div key={`s${i}`}><small>{PTYPE[p.participant_type]}{p.relationship_code && p.relationship_code !== 'self' ? ` (${p.relationship_code.replace('_', '/')})` : ''}</small>{p.signature_image ? <img src={p.signature_image} alt="" /> : <span className="dc-doc-blank" />}<b>{p.display_name}</b><small>{fmt(p.signed_at)}</small></div>)}
          {sigOf('EXPLAINER').map((p, i) => <div key={`e${i}`}><small>Pemberi penjelasan</small><span className="dc-doc-esig">Ditandatangani elektronik<br />akun RME terautentikasi</span><b>{p.display_name}</b><small>{fmt(p.signed_at)}</small></div>)}
          {sigOf('WITNESS').map((p, i) => <div key={`w${i}`}><small>Saksi</small>{p.signature_image ? <img src={p.signature_image} alt="" /> : <span className="dc-doc-blank" />}<b>{p.display_name}</b><small>{fmt(p.signed_at)}</small></div>)}
        </section>
        {x.has_scan && <p className="dc-doc-meta">Dokumen berasal dari formulir kertas (downtime) — pindaian tersimpan di registry DCMS.</p>}
        <footer className="dc-doc-f">
          {qr && <span className="dc-doc-qr" dangerouslySetInnerHTML={{ __html: qr }} />}
          <div><b>Verifikasi keaslian</b><small>Pindai QR atau buka tautan verifikasi. Sidik digital SHA-256:</small><code>{r.document_hash || '— belum final —'}</code>
            <small>Metode: {s?.signature?.method || '-'} · final {fmt(r.finalized_at)} · dicetak {fmt(new Date())} oleh {user.nama}</small>
            <small>Tanda tangan elektronik sesuai UU 11/2008 jo. UU 1/2024 (ITE) & PP 71/2019; rekam medis elektronik sesuai Permenkes 24/2022.</small></div>
        </footer>
      </article>
    </main>
  );
}
