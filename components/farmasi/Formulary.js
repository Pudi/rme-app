'use client';
import { useState } from 'react';
import { BookMarked, FilePlus2, PenLine, ThumbsDown, ThumbsUp } from 'lucide-react';
import { Modal } from '../ui';
import { tallManParts } from '@/lib/inv-calc';
import { Empty, Field, ItemFlags, Seg, Skel, Tag, dmyHm, nf, rp, useInv, useInvCtx, usePost } from './Common';

/* Formularium RS (UC-01): usulan KSM → skrining sekretariat → penilaian KFT (suara) → keputusan dengan tanda tangan elektronik Ketua + Sekretaris →
   obat masuk master Formularium (belum terverifikasi). Lampu Fornas: hijau = sesuai Fornas & e-Katalog, kuning = restriksi/protokol, merah = non-Fornas. */
const ST = { SUBMITTED: ['Diajukan', 'info'], SCREENING: ['Skrining', 'warn'], REVIEW: ['Penilaian KFT', 'warn'], APPROVED: ['Disetujui', 'ok'], REJECTED: ['Ditolak', 'bad'], WITHDRAWN: ['Ditarik', ''] };
const LAMP = { HIJAU: 'ok', KUNING: 'warn', MERAH: 'bad' };

export default function Formulary() {
  const { perm } = useInvCtx();
  const [sub, setSub] = useState(perm.kft.read ? 'usulan' : 'usulan');
  return <div className="sf-pane"><Seg value={sub} onChange={setSub} label="Formularium" items={[['usulan', 'Usulan obat baru'], ['daftar', 'Daftar & atribut formularium']]} />
    {sub === 'usulan' ? <Proposals /> : <Items />}</div>;
}

function Proposals() {
  const { perm } = useInvCtx();
  const [st, setSt] = useState('');
  const { d, load, loading } = useInv('fm_list', { status: st });
  const [open, setOpen] = useState(null);
  const [mk, setMk] = useState(false);
  return <>
    <div className="sf-tools"><Seg value={st} onChange={setSt} label="Status usulan" items={[['', 'Semua'], ['SUBMITTED', 'Diajukan'], ['SCREENING', 'Skrining'], ['REVIEW', 'Penilaian'], ['APPROVED', 'Disetujui'], ['REJECTED', 'Ditolak']]} />
      {(perm.propose.write || perm.kft.write) && <button className="btn primary" onClick={() => setMk(true)}><FilePlus2 size={15} /> Ajukan usulan obat</button>}</div>
    {loading && !d ? <Skel n={3} /> : !d?.rows.length ? <Empty I={BookMarked} title="Belum ada usulan">KSM / dokter dapat mengusulkan obat baru ke Komite Farmasi & Terapi (KFT).</Empty> :
      <div className="sf-list">{d.rows.map(p => <button key={p.id} className="sf-row sf-row-r" onClick={() => setOpen(p.id)}>
        <span className="sf-rn"><b>{p.generic_name} {p.strength}</b><small>{p.number} · {p.form} · {p.ksm || 'KSM –'} · {p.proposer_name} {dmyHm(p.created_at)}</small></span>
        <span className="sf-rq"><Tag tone={ST[p.status][1]}>{ST[p.status][0]}</Tag></span><span className="sf-re"><Tag tone={LAMP[p.fornas_key]}>{p.fornas_key.toLowerCase()}</Tag></span>
        <span className="sf-rs"><small><ThumbsUp size={12} /> {p.yes} <ThumbsDown size={12} /> {p.no}</small></span></button>)}</div>}
    {open && <ProposalModal id={open} onClose={() => setOpen(null)} onChanged={() => load(true)} />}
    {mk && <ProposeModal onClose={() => setMk(false)} onDone={id => { setMk(false); load(true); setOpen(id); }} />}
  </>;
}

function ProposeModal({ onClose, onDone }) {
  const [f, setF] = useState({ generic_name: '', form: '', strength: '', unit: '', route: 'oral', atc_code: '', ksm: '', indication: '', pathway: '', est_patients: '', evidence: '', econ_note: '', est_annual_cost: '', fornas: false, restriction: '' });
  const [post, busy] = usePost();
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  return <Modal wide title="Usulan obat baru ke KFT" onClose={onClose} footer={<button className="btn primary" disabled={busy || f.generic_name.trim().length < 3 || f.indication.trim().length < 10} onClick={async () => { const r = await post('fm_submit', f, x => `Usulan ${x.number} diajukan.`); if (r) onDone(r.id); }}>Ajukan</button>}>
    <div className="sf-form"><Field label="Nama generik *"><input value={f.generic_name} onChange={e => set('generic_name', e.target.value)} /></Field><Field label="Bentuk sediaan"><input value={f.form} placeholder="tablet, injeksi…" onChange={e => set('form', e.target.value)} /></Field>
      <Field label="Kekuatan"><input value={f.strength} placeholder="500 mg" onChange={e => set('strength', e.target.value)} /></Field><Field label="Satuan"><input value={f.unit} placeholder="tablet" onChange={e => set('unit', e.target.value)} /></Field>
      <Field label="Rute"><input value={f.route} onChange={e => set('route', e.target.value)} /></Field><Field label="Kode ATC"><input value={f.atc_code} onChange={e => set('atc_code', e.target.value)} /></Field>
      <Field label="KSM pengusul"><input value={f.ksm} onChange={e => set('ksm', e.target.value)} /></Field><Field label="Estimasi pasien / tahun"><input inputMode="numeric" value={f.est_patients} onChange={e => set('est_patients', e.target.value)} /></Field>
      <Field label="Estimasi biaya / tahun (Rp)"><input inputMode="decimal" value={f.est_annual_cost} onChange={e => set('est_annual_cost', e.target.value)} /></Field><Field label="Panduan / clinical pathway terkait"><input value={f.pathway} onChange={e => set('pathway', e.target.value)} /></Field>
      <label className="fx-ck"><input type="checkbox" checked={f.fornas} onChange={e => set('fornas', e.target.checked)} /><span><b>Tercantum di Fornas</b></span></label><Field label="Restriksi Fornas (bila ada)"><input value={f.restriction} onChange={e => set('restriction', e.target.value)} /></Field></div>
    <Field label="Indikasi & alasan klinis *"><textarea rows={3} value={f.indication} onChange={e => set('indication', e.target.value)} /></Field>
    <Field label="Bukti ilmiah (uji klinis, pedoman, HTA)"><textarea rows={2} value={f.evidence} onChange={e => set('evidence', e.target.value)} /></Field>
    <Field label="Catatan ekonomi (perbandingan dengan obat setara)"><textarea rows={2} value={f.econ_note} onChange={e => set('econ_note', e.target.value)} /></Field></Modal>;
}

function ProposalModal({ id, onClose, onChanged }) {
  const { perm } = useInvCtx();
  const { d, load } = useInv('fm', { id });
  const [post, busy] = usePost();
  const [note, setNote] = useState('');
  const [role, setRole] = useState('KETUA');
  if (!d) return <Modal title="Usulan" onClose={onClose}><Skel n={3} /></Modal>;
  const { proposal: p, reviews, quorum, similar, status } = d;
  const act = async (a, b, ok) => { const r = await post(a, { id: p.id, ...b }, ok); if (r) { load(true); onChanged(); setNote(''); } };
  const mySig = s => s && <small className="sf-sig">✔ {s.name} ({s.role}) {dmyHm(s.at)} · <code>{s.hash?.slice(0, 12)}</code></small>;
  return <Modal wide title={<span className="sf-mt">{p.generic_name} {p.strength} <Tag tone={ST[p.status][1]}>{ST[p.status][0]}</Tag><small>{p.number} · {p.form} · {p.route} · {p.ksm || 'KSM –'}</small></span>} onClose={onClose}
    footer={<>{p.status === 'SUBMITTED' && perm.kft.write && <button className="btn primary" disabled={busy} onClick={() => act('fm_advance', { to: 'SCREENING' }, 'Masuk skrining.')}>Mulai skrining</button>}
      {p.status === 'SCREENING' && perm.kft.write && <button className="btn primary" disabled={busy} onClick={() => act('fm_advance', { to: 'REVIEW' }, 'Dibuka untuk penilaian KFT.')}>Lengkap — buka penilaian</button>}
      {['SUBMITTED', 'SCREENING', 'REVIEW'].includes(p.status) && (perm.kft.write || perm.propose.write) && <button className="btn" disabled={busy || note.trim().length < 5} onClick={() => act('fm_advance', { to: 'WITHDRAWN', note }, 'Usulan ditarik.')}>Tarik usulan</button>}</>}>
    <div className="sf-fl"><Tag tone={LAMP[p.fornas_key]}>Fornas {p.fornas_key.toLowerCase()}</Tag><small className="muted">{status.label}</small>{d.tall_man && <Tag tone="info" title="Saran penulisan Tall Man">{tallManParts(d.tall_man).map((x, i) => <span key={i} className={x.up ? 'sf-up' : ''}>{x.t}</span>)}</Tag>}</div>
    {similar.length > 0 && <p className="sf-co nc-callout warn">Sudah ada di master obat: {similar.map(s => `${s.name} ${s.strength} (${s.code}${s.is_active ? '' : ', nonaktif'})`).join('; ')}. Pastikan bukan duplikasi.</p>}
    <dl className="sf-dl"><dt>Indikasi</dt><dd>{p.indication}</dd>{p.pathway && <><dt>Pedoman</dt><dd>{p.pathway}</dd></>}{p.evidence && <><dt>Bukti ilmiah</dt><dd>{p.evidence}</dd></>}{p.econ_note && <><dt>Ekonomi</dt><dd>{p.econ_note}</dd></>}
      <dt>Skala</dt><dd>{nf(p.est_patients, 0)} pasien/th{p.est_annual_cost != null ? ` · ${rp(p.est_annual_cost)}/th` : ''}</dd>{p.restriction && <><dt>Restriksi</dt><dd>{p.restriction}</dd></>}</dl>
    <h4 className="sf-h">Penilaian KFT <small className="muted">kuorum {quorum} suara setuju</small></h4>
    {reviews.length ? <ul className="sf-votes">{reviews.map(r => <li key={r.id}><Tag tone={r.vote === 'SETUJU' ? 'ok' : r.vote === 'TOLAK' ? 'bad' : ''}>{r.vote.toLowerCase()}</Tag> <b>{r.reviewer_name}</b> <small className="muted">{dmyHm(r.at)}</small>{r.comment && <p>{r.comment}</p>}</li>)}</ul> : <p className="muted">Belum ada suara.</p>}
    {p.status === 'REVIEW' && perm.kft.write && <div className="sf-vote"><Field label="Komentar (wajib bila menolak/catatan)"><input value={note} onChange={e => setNote(e.target.value)} /></Field>
      <div className="row"><button className="btn" disabled={busy} onClick={() => act('fm_vote', { vote: 'SETUJU', comment: note }, 'Suara dicatat.')}><ThumbsUp size={14} /> Setuju</button><button className="btn" disabled={busy || note.trim().length < 5} onClick={() => act('fm_vote', { vote: 'TOLAK', comment: note }, 'Suara dicatat.')}><ThumbsDown size={14} /> Tolak</button><button className="btn" disabled={busy || note.trim().length < 5} onClick={() => act('fm_vote', { vote: 'CATATAN', comment: note }, 'Catatan dicatat.')}>Beri catatan</button></div></div>}
    {p.status === 'REVIEW' && perm.decide.write && <div className="sf-sign"><h4 className="sf-h"><PenLine size={15} /> Keputusan &amp; tanda tangan elektronik</h4>
      <p className="muted small">Persetujuan memerlukan tanda tangan Ketua dan Sekretaris KFT (dua orang berbeda). Tanda tangan = hash SHA-256 atas data usulan, keputusan, penanda tangan, dan waktu.</p>
      <div className="sf-form"><Field label="Peran penanda tangan"><select value={role} onChange={e => setRole(e.target.value)}><option value="KETUA">Ketua KFT</option><option value="SEKRETARIS">Sekretaris KFT</option></select></Field><Field label="Catatan keputusan"><input value={note} onChange={e => setNote(e.target.value)} /></Field></div>
      <div className="row"><button className="btn primary" disabled={busy || (role === 'KETUA' ? !!p.chair_sig : !!p.secretary_sig)} onClick={() => act('fm_decide', { decision: 'APPROVE', role, note }, r => (r.status === 'APPROVED' ? `Disetujui — obat ${r.drug_code} masuk Master Formularium.` : `Tanda tangan ${role.toLowerCase()} tercatat; menunggu ${r.waiting?.toLowerCase()}.`))}>Setujui &amp; tanda tangani</button>
        <button className="btn danger" disabled={busy || note.trim().length < 10} onClick={() => act('fm_decide', { decision: 'REJECT', role, note }, 'Usulan ditolak.')}>Tolak</button></div></div>}
    {(p.chair_sig || p.secretary_sig) && <div className="sf-sigs">{mySig(p.chair_sig)}{mySig(p.secretary_sig)}</div>}
    {p.decision_note && <p className="muted">Keputusan: {p.decision_note}</p>}
    {p.drug_id && <p className="sf-co nc-callout ok"><BookMarked size={15} /> Obat sudah masuk Master Formularium (belum terverifikasi — verifikasi di Master Data › Formularium).</p>}
  </Modal>;
}

function Items() {
  const { perm } = useInvCtx();
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState('');
  const [edit, setEdit] = useState(null);
  const { d, load, loading } = useInv('fm_items', { q: term, filter });
  return <>
    <div className="sf-tools"><div className="field kp-search"><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari obat…" aria-label="Cari obat" style={{ paddingLeft: 14 }} /></div>
      <Seg value={filter} onChange={setFilter} label="Filter" items={[['', 'Semua'], ['noattr', 'Belum ada atribut'], ['lasa', 'LASA'], ['high', 'High alert'], ['cold', 'Rantai dingin'], ['nonfornas', 'Non-Fornas'], ['unverified', 'Belum diverifikasi']]} /></div>
    {loading && !d ? <Skel n={4} /> : !d?.rows.length ? <Empty I={BookMarked} title="Tidak ada obat">Ubah filter pencarian.</Empty> :
      <div className="sf-list">{d.rows.map(r => <button key={r.item_id} className="sf-row sf-row-r" onClick={() => setEdit(r)}>
        <span className="sf-rn"><b>{r.tall_man ? tallManParts(r.tall_man).map((x, i) => <span key={i} className={x.up ? 'sf-up' : ''}>{x.t}</span>) : r.name}</b><small>{r.code} · {r.form} {r.strength}{r.atc_code ? ` · ATC ${r.atc_code}` : ''}</small>
          {r.tall_man_suggest && !r.tall_man && <small className="muted">saran Tall Man: {r.tall_man_suggest}</small>}</span>
        <span className="sf-rq"><Tag tone={r.fornas_state.tone}>{r.fornas_state.key.toLowerCase()}</Tag></span><span className="sf-re"><ItemFlags r={r} /></span><span className="sf-rs">{!r.has_attr && <Tag>atribut kosong</Tag>}{!r.verified && <Tag tone="warn">belum verifikasi</Tag>}</span></button>)}</div>}
    {edit && <AttrEdit r={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(true); }} canWrite={perm.kft.write || perm.stok.write} />}
  </>;
}
function AttrEdit({ r, onClose, onDone, canWrite }) {
  const [f, setF] = useState({ ven: r.ven, lasa: r.lasa, tall_man: r.tall_man || r.tall_man_suggest || '', cold_chain: r.cold_chain, restriction: r.restriction, ekatalog_code: r.ekatalog_code });
  const [post, busy] = usePost();
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  return <Modal title={`Atribut farmasi · ${r.name}`} onClose={onClose} footer={canWrite ? <button className="btn primary" disabled={busy} onClick={async () => { if (await post('attr_save', { item_id: r.item_id, ...f }, 'Atribut disimpan.')) onDone(); }}>Simpan</button> : undefined}>
    <p className="muted">Lampu Fornas: <b>{r.fornas_state.label}</b>. Ubah status Fornas/verifikasi di Master Data › Formularium.</p>
    <div className="sf-form"><Field label="VEN"><select disabled={!canWrite} value={f.ven} onChange={e => set('ven', e.target.value)}><option value="V">V — Vital</option><option value="E">E — Esensial</option><option value="N">N — Non-esensial</option></select></Field>
      <Field label="Tall Man lettering" hint="Huruf kapital pada bagian yang membedakan (mis. hydrOXYzine)"><input disabled={!canWrite} value={f.tall_man} onChange={e => set('tall_man', e.target.value)} /></Field>
      <Field label="Restriksi / protokol"><input disabled={!canWrite} value={f.restriction} onChange={e => set('restriction', e.target.value)} /></Field><Field label="Kode e-Katalog"><input disabled={!canWrite} value={f.ekatalog_code} onChange={e => set('ekatalog_code', e.target.value)} /></Field>
      <label className="fx-ck"><input type="checkbox" disabled={!canWrite} checked={f.lasa} onChange={e => set('lasa', e.target.checked)} /><span><b>LASA</b></span></label><label className="fx-ck"><input type="checkbox" disabled={!canWrite} checked={f.cold_chain} onChange={e => set('cold_chain', e.target.checked)} /><span><b>Rantai dingin 2–8 °C</b></span></label></div></Modal>;
}
