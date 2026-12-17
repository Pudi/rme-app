'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Ban, BellRing, CheckCircle2, ClipboardCheck, Clock, Eye, FileX2, FlaskConical, HandHelping, MessageSquareText, PencilLine, Pill, Printer, RefreshCw, Scissors, Search, Settings2, ShieldCheck, Stethoscope, Undo2, X, Zap } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';
import { qzConnect, detectPrinters } from '@/lib/print-router';
import { LABEL_SIZES, sizeOf, labelHtml, labelCss, labelDocument } from '@/lib/etiket';
import { PatientAvatar, ageFull, rm7 } from '../rme/common';
import { REVIEW_CHECKS, drugAllergy, reviewChanges, reviewBlockers } from '@/lib/rx-review';
import { PrepSummary, RacikTag } from './rx-parts';
import { isRacik } from '@/lib/rx-racik';
import { SignaPanel, DispensePlan, signaOf } from '../farmasi/RxStock';

/* Farmasi — alur TRES (v0.86):
   T  Terima & telaah resep (apoteker): administratif, farmasetik, klinis (Permenkes 72/2016); boleh mengubah obat dengan alasan → notifikasi & tanggapan dokter
   R  Racik / penyiapan obat (asisten apoteker)
   E  Etiket: cetak aturan pakai ke printer thermal (dialog browser atau langsung lewat QZ Tray)
   S  Serah obat + PIO (apoteker) */
const STAGES = [
  { k: 'ordered', L: 'T', l: 'Telaah', role: 'Apoteker', perm: 'telaah', I: ClipboardCheck, sub: s => (s ? `${s.cito} CITO · ${s.late} > 30 mnt` : '') },
  { k: 'racik', L: 'R', l: 'Racik', role: 'Asisten Apoteker', perm: 'racik', I: FlaskConical, sub: s => (s?.sitostatika ? `+${s.sitostatika} di Sitostatika` : 'siapkan & racik obat') },
  { k: 'etiket', L: 'E', l: 'Etiket', role: 'Asisten Apoteker', perm: 'etiket', I: Printer, sub: () => 'cetak aturan pakai' },
  { k: 'serah', L: 'S', l: 'Serah', role: 'Apoteker', perm: 'serah', I: HandHelping, sub: () => 'PIO & penyerahan' },
];
const OUT = [
  { k: 'dispensed', l: 'Selesai', I: CheckCircle2, sub: s => (s ? `${s.dispensed_today} hari ini` : '') },
  { k: 'cancelled', l: 'Batal / kembali', I: FileX2, sub: s => (s ? `${s.returned} dikembalikan farmasi` : '') },
];
const ALL = [...STAGES, ...OUT];
const CHECKS = [
  ['administratif', 'Administratif', 'Identitas pasien, dokter penulis, tanggal resep, ruangan/poli lengkap'],
  ['farmasetik', 'Farmasetik', 'Nama obat, bentuk & kekuatan sediaan, jumlah, aturan pakai, stabilitas'],
  ['klinis', 'Klinis', 'Indikasi, dosis, duplikasi, interaksi, alergi, kontraindikasi'],
];
const REASONS = ['Dosis tidak sesuai', 'Duplikasi terapi', 'Interaksi obat', 'Riwayat alergi pasien', 'Obat tidak tersedia', 'Data resep tidak lengkap'];
/* Alasan cepat → kategori intervensi farmasi (IMMS) */
const R_CAT = { 'Dosis tidak sesuai': 'dosis', 'Duplikasi terapi': 'duplikasi', 'Interaksi obat': 'interaksi', 'Riwayat alergi pasien': 'alergi', 'Obat tidak tersedia': 'ketersediaan', 'Data resep tidak lengkap': 'administratif' };
const catOf = note => R_CAT[REASONS.find(t => note.includes(t))] || 'lainnya';
const CATS = [['ketersediaan', 'Ketersediaan / stok'], ['dosis', 'Dosis'], ['duplikasi', 'Duplikasi'], ['interaksi', 'Interaksi'], ['alergi', 'Alergi'], ['rute', 'Rute'], ['indikasi', 'Indikasi'], ['administratif', 'Administratif'], ['lainnya', 'Lainnya']];
const CHANGE_REASONS = ['Stok kosong — diganti sediaan setara', 'Penyesuaian dosis', 'Penyesuaian jumlah sesuai formularium', 'Duplikasi terapi', 'Kontraindikasi / alergi'];
const DONE_MSG = { verify: 'Resep tervalidasi, lanjut ke Racik.', reject: 'Resep dikembalikan ke dokter.', compound: 'Obat selesai disiapkan, lanjut cetak etiket.', label: 'Etiket tercetak, siap diserahkan.', dispense: 'Obat diserahkan.' };
const FB = { pending: ['Menunggu tanggapan dokter', 'warn'], accepted: ['Disetujui dokter', 'ok'], modified: ['Dokter: dimodifikasi', 'info'], rejected: ['Ditolak dokter', 'bad'] };

const ward = p => p.kind !== 'pulang' && (p.encounter_class === 'IMP' || p.encounter_class === 'EMER');
const sexOf = g => (g === 'male' ? 'L' : g === 'female' ? 'P' : '');
const unitOf = p => (p.encounter_class === 'EMER' ? 'IGD' : p.encounter_class === 'AMB' ? `RJ ${p.clinic || ''}`.trim() : 'Rawat Inap');
const hm = s => (s ? new Date(s).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '');
const waitTxt = m => (m < 60 ? `${m} mnt` : `${Math.floor(m / 60)} j ${m % 60} mnt`);
const reasonOf = p => (p.cancel_reason || '').replace(/^Ditolak farmasi:\s*/, '');
const live = p => p.items.filter(i => !i.excluded);
const docFb = p => (p.pharmacy_changed && p.intervention ? p.intervention.response : null);
const docOpen = p => p.intervention?.status === 'open'; // intervensi ditutup apoteker = sudah dikoordinasikan ulang
/* Peringatan alergi: nama obat memuat zat alergen pasien (pencocokan sederhana, tetap wajib telaah klinis) */
const allergyHit = (item, allergies) => allergies.find(a => { const w = (a.substance || '').toLowerCase().split(/[\s,/]+/).find(x => x.length >= 4); return w && item.name.toLowerCase().includes(w); });

/* Pengaturan etiket per perangkat (browser ini) */
const ET_KEY = 'rme-etiket';
const readEt = () => { try { return { mode: 'browser', printer: '', size: '58x40', ...JSON.parse(localStorage.getItem(ET_KEY) || '{}') }; } catch { return { mode: 'browser', printer: '', size: '58x40' }; } };
const saveEt = v => { try { localStorage.setItem(ET_KEY, JSON.stringify(v)); } catch { /* mode privat */ } };

export default function Pharmacy({ canWrite, embedded }) {
  const toast = useToast();
  const perm = { telaah: useCan('svc.resep.telaah').write, racik: useCan('svc.resep.racik').write, etiket: useCan('svc.resep.etiket').write, serah: useCan('svc.resep.serah').write };
  const [stage, setStage] = useState('ordered');
  const [origin, setOrigin] = useState('');
  const [depoF, setDepoF] = useState(''); // filter depo tujuan (aturan depo SIM-Farmasi): '' semua | 'mine' | 'none' | id depo
  const [depos, setDepos] = useState([]);
  const [term, setTerm] = useState('');
  const [rows, setRows] = useState(null);
  const [sum, setSum] = useState(null);
  const [at, setAt] = useState(null);
  const [m, setM] = useState(null); // { k: 'review'|'compound'|'label'|'dispense'|'view', p, ... }
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/api/inv?view=locations', 'GET', undefined, { background: true }).then(r => setDepos((r.rows || []).filter(l => l.kind === 'DEPO' && l.dispense))).catch(() => {}); }, []);
  const load = useCallback(() => Promise.all([
    api(`/api/cws/farmasi?status=${stage}&origin=${origin}&q=${encodeURIComponent(term)}${depoF ? `&depo=${depoF}` : ''}`, 'GET', undefined, { background: true }).then(setRows),
    api('/api/cws/farmasi?summary=1', 'GET', undefined, { background: true }).then(setSum),
  ]).then(() => setAt(new Date())).catch(e => toast('Gagal memuat', e.message, 'danger')), [stage, origin, term, depoF, toast]);
  useEffect(() => { const t0 = setTimeout(load, term ? 300 : 0); const t = setInterval(fallbackPoll(load), 30000); return () => { clearTimeout(t0); clearInterval(t); }; }, [load, term]);
  useRealtime(['pharmacy'], () => load(), { wait: 800 });
  const pick = k => { if (k !== stage) { setRows(null); setStage(k); setOrigin(''); } };
  const act = async (p, action, extra = {}, keep) => {
    setBusy(true);
    try { await api(`/api/cws/farmasi/${p.id}`, 'POST', { action, ...extra }); toast('Berhasil', `${p.number}: ${DONE_MSG[action]}`); if (!keep) setM(null); load(); return true; }
    catch (e) { toast('Gagal', e.message, 'danger'); return false; } finally { setBusy(false); }
  };
  const cur = ALL.find(t => t.k === stage);
  const mine = STAGES.filter(s => perm[s.perm]);
  const open = (k, p) => setM({ k, p });

  return (
    <div className="wl fx tr">
      <div className={`rg-head ${embedded ? 'fx-emb' : ''}`}><div>{!embedded && <h2><Pill size={22} /> Farmasi — Resep</h2>}
        <p className="muted">Alur <b>TRES</b>: Telaah → Racik → Etiket → Serah. CITO dan resep terlama di urutan teratas.{mine.length > 0 && <> Tugas Anda: {mine.map(s => <span key={s.k} className="tr-me">{s.L} · {s.l}</span>)}</>}</p></div>
        <button className="btn" onClick={load} title="Perbarui"><RefreshCw size={15} /> <span className="fx-hide-sm">Perbarui</span>{at && <small className="muted fx-hide-sm">{at.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</small>}</button></div>

      <nav className="tr-board" role="tablist" aria-label="Tahap TRES">
        <ol className="tr-flow">{STAGES.map((s, i) => <li key={s.k}>
          <button role="tab" aria-selected={stage === s.k} className={`tr-st ${stage === s.k ? 'on' : ''} ${perm[s.perm] ? 'mine' : ''} ${sum?.[s.k] ? 'has' : ''}`} onClick={() => pick(s.k)}>
            <span className="tr-l">{s.L}</span><span className="tr-t"><b>{s.l}</b><small>{s.role}</small></span><em className="tr-n">{sum ? sum[s.k] : '–'}</em>
            <small className="tr-sub">{s.sub(sum)}</small></button>
          {i < STAGES.length - 1 && <ArrowRight className="tr-arr" size={16} aria-hidden="true" />}</li>)}</ol>
        <div className="tr-out">{OUT.map(s => <button key={s.k} role="tab" aria-selected={stage === s.k} className={`tr-o ${s.k} ${stage === s.k ? 'on' : ''}`} onClick={() => pick(s.k)}>
          <s.I size={15} /><span><b>{sum ? sum[s.k] : '–'}</b> {s.l}</span><small>{s.sub(sum)}</small></button>)}</div>
      </nav>

      {sum?.awaiting_doctor > 0 && <p className="nc-callout warn tr-wait"><BellRing size={15} /> {sum.awaiting_doctor} resep berisi perubahan farmasi masih menunggu tanggapan dokter. Tanggapan dokter muncul di kartu resep.</p>}

      <div className="fx-tools">
        <div className="field kp-search"><Search size={16} aria-hidden="true" /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari nama pasien, No. RM, atau No. resep…" aria-label="Cari resep" /></div>
        {depos.length > 0 && <select className="fx-depo" value={depoF} onChange={e => setDepoF(e.target.value)} aria-label="Filter depo tujuan"><option value="">Semua depo</option><option value="mine">Depo saya</option>{depos.map(d => <option key={d.id} value={d.id}>{d.code} · {d.name}</option>)}<option value="none">Belum ada depo</option></select>}
        {stage === 'cancelled' && <div className="seg">{[['', 'Semua'], ['farmasi', 'Dikembalikan farmasi'], ['dokter', 'Dibatalkan dokter']].map(([k, l]) => <button key={k} className={origin === k ? 'on' : ''} onClick={() => setOrigin(k)}>{l}</button>)}</div>}
        {stage === 'etiket' && perm.etiket && <button className="btn" onClick={() => setM({ k: 'etset' })}><Settings2 size={15} /> Printer etiket</button>}
      </div>

      <div className="fx-list">
        {rows?.map(p => <RxCard key={p.id} p={p} perm={perm} canWrite={canWrite} open={open} />)}
        {rows && !rows.length && <div className="fx-empty"><cur.I size={30} /><b>Tidak ada resep di tahap {cur.l}</b><span className="muted">{term ? 'Coba kata kunci lain.' : ['dispensed', 'cancelled'].includes(stage) ? 'Data 3 hari terakhir ditampilkan di sini.' : 'Antrean baru muncul otomatis.'}</span></div>}
        {!rows && [0, 1, 2].map(i => <div key={i} className="fx-card fx-skel" />)}
      </div>

      {m?.k === 'review' && <ReviewModal p={m.p} busy={busy} close={() => setM(null)} onVerify={b => act(m.p, 'verify', b)} onReject={(note, category) => act(m.p, 'reject', { note, category })} />}
      {m?.k === 'compound' && <CompoundModal p={m.p} busy={busy} close={() => setM(null)} onOk={b => act(m.p, 'compound', b)} />}
      {(m?.k === 'label' || m?.k === 'etset') && <LabelModal p={m.p} busy={busy} close={() => setM(null)} toast={toast} settingsOnly={m.k === 'etset'} onPrinted={mode => act(m.p, 'label', { mode })} />}
      {m?.k === 'dispense' && <DispenseModal p={m.p} busy={busy} close={() => setM(null)} onOk={b => act(m.p, 'dispense', b)} onReject={() => setM({ k: 'return', p: m.p })} />}
      {m?.k === 'return' && <ReturnModal p={m.p} busy={busy} close={() => setM(null)} onOk={(note, category) => act(m.p, 'reject', { note, category })} />}
      {m?.k === 'view' && <Modal wide title={`Detail ${m.p.number}`} onClose={() => setM(null)}
        footer={perm.telaah && ['racik', 'etiket', 'serah'].includes(m.p.stage) ? <><button className="btn danger" onClick={() => setM({ k: 'return', p: m.p })}><Undo2 size={15} /> Kembalikan ke dokter</button><button className="btn" onClick={() => setM(null)}>Tutup</button></> : undefined}>
        <div className="fx-detail"><Patient p={m.p} /><RxBody p={m.p} full /></div></Modal>}
    </div>
  );
}

function Patient({ p }) {
  const sx = sexOf(p.gender_code), age = ageFull(p.birth_date);
  return (
    <div className="fx-pt"><PatientAvatar sex={sx} size={18} />
      <div className="fx-pt-id"><b>{p.full_name}</b>
        <small><span className="fx-rm">{p.mrn ? rm7(p.mrn) : 'Identitas sementara'}</span>{sx && <span>{sx === 'L' ? 'Laki-laki' : 'Perempuan'}</span>}{age && <span>{age}</span>}</small></div></div>);
}

function Allergy({ p }) {
  if (p.allergies?.length) return <p className="fx-alg bad"><AlertTriangle size={14} /> Alergi: {p.allergies.map(a => a.substance + (a.severity === 'berat' ? ' (berat)' : '')).join(', ')}</p>;
  if (p.nka) return <p className="fx-alg ok"><CheckCircle2 size={14} /> Tidak ada alergi</p>;
  return <p className="fx-alg none"><AlertTriangle size={14} /> Alergi belum dikaji</p>;
}

/* Umpan balik dokter atas perubahan farmasi */
function DocFeedback({ p, full }) {
  const r = docFb(p); if (!r) return null;
  const [l, t] = FB[r] || FB.pending; const iv = p.intervention;
  if (!full) return <span className={`fx-chip ${t}`}><MessageSquareText size={12} /> {l}</span>;
  return <div className={`tr-fb ${t}`}><MessageSquareText size={15} /><div><b>{l}</b>{iv.responder && <small> · {iv.responder} {hm(iv.responded_at)}</small>}
    {iv.response_note && <p>“{iv.response_note}”</p>}{r === 'pending' && <p className="muted">Dokter penulis resep sudah diberi notifikasi dan dapat menanggapi dari EHR (Obat & Farmasi Klinik).</p>}</div></div>;
}

function Items({ p, warn }) {
  return (<>
    <PrepSummary prep={p.prep} open />
    {p.ddd_override_reason && <p className="fx-ddd-r"><AlertTriangle size={14} /> <span><b>Alasan klinis dokter atas alert dosis:</b> {p.ddd_override_reason}</span></p>}
    <ol className="fx-items">{p.items.map(i => { const hit = warn && !i.excluded && allergyHit(i, p.allergies || []); return (
      <li key={i.id} className={`${hit ? 'hit' : ''} ${i.excluded ? 'tr-ex' : ''}`}>
        <div className="fx-it-n">{i.high_alert && <span className="ha" title="High alert">HA</span>}{i.narcotic && <span className="ha nk" title="Narkotika/psikotropika">N</span>}<RacikTag i={i} full /><b>{i.name}</b>{i.route && <small className="muted"> · {i.route}</small>}
          {i.orig && <span className="tr-chg" title={i.change_reason || ''}>{i.excluded ? 'Tidak diberikan' : 'Diubah farmasi'}</span>}</div>
        <div className="fx-it-q"><b>{Number(i.qty)}</b> {i.unit}</div>
        <div className="fx-it-s">{i.signa || <span className="muted">aturan pakai belum diisi</span>}{i.note && <small className="muted"> · {i.note}</small>}</div>
        <SignaLine i={i} />
        {i.orig && <div className="tr-orig">Semula: <s>{i.orig.name} · {Number(i.orig.qty)} {i.orig.unit} · {i.orig.signa}</s>{i.change_reason && <> — <i>{i.change_reason}</i></>}</div>}
        {hit && <div className="fx-it-w"><AlertTriangle size={13} /> Kemungkinan alergi: {hit.substance}</div>}
        {(i.atc_code || i.ddd_ratio != null) && <div className="fx-it-d">{i.atc_code && <code>ATC {i.atc_code}</code>}{i.ddd_ratio != null && <span>{String(Math.round(Number(i.ddd_ratio) * 100) / 100).replace('.', ',')}× DDD/hari</span>}{i.ddd_value != null && <span>{String(Math.round(Number(i.ddd_value) * 10) / 10).replace('.', ',')} DDD total</span>}</div>}
        {i.ddd_alerts?.map(a => <div key={a.code + a.title} className={`fx-it-w ${a.level === 'danger' ? '' : 'warn'}`}><AlertTriangle size={13} /> {a.title} <small>(dikonfirmasi dokter)</small></div>)}
      </li>); })}</ol></>);
}

/* Terjemahan aturan pakai untuk etiket (mesin signa v0.106.0) — dibaca apoteker saat telaah */
function SignaLine({ i }) {
  if (!i.signa || i.excluded) return null;
  const ts = signaOf(i);
  if (!ts.text) return null;
  return <div className={`sf-sg-line${ts.needsApproval ? ' need' : ''}`} title="Teks yang akan tercetak di etiket"><span className="sf-sg-k">Etiket:</span> {ts.text}{ts.needsApproval && <em> · perlu persetujuan apoteker sebelum cetak</em>}{ts.final && <em> · disetujui apoteker</em>}</div>;
}

/* Jejak TRES: Order → Telaah → Racik → Etiket → Serah (atau Dikembalikan / Dibatalkan) */
function Trail({ p }) {
  const steps = [{ k: 'o', l: 'Order', who: p.prescriber_name, at: p.created_at, done: true }];
  if (p.status === 'cancelled') steps.push({ k: 'x', l: p.cancel_origin === 'farmasi' ? 'Dikembalikan' : 'Dibatalkan dokter', who: p.cancel_origin === 'farmasi' ? p.verified_by_name : '', at: p.verified_at, done: true, bad: true });
  else {
    steps.push({ k: 't', l: 'Telaah', who: p.verified_by_name, at: p.verified_at, done: !!p.verified_at });
    if (p.chemo_session_id) steps.push({ k: 'c', l: 'Sitostatika', done: !!p.dispensed_at });
    else {
      steps.push({ k: 'r', l: 'Racik', who: p.compounded_by_name, at: p.compounded_at, done: !!p.compounded_at });
      steps.push({ k: 'e', l: `Etiket${p.label_count > 1 ? ` ×${p.label_count}` : ''}`, who: p.labeled_by_name, at: p.labeled_at, done: !!p.labeled_at });
    }
    steps.push({ k: 's', l: 'Serah', who: p.dispensed_by_name, at: p.dispensed_at, done: !!p.dispensed_at });
  }
  const now = steps.findIndex(s => !s.done);
  return <ol className="fx-trail tr-trail">{steps.map((s, i) => <li key={s.k} className={`${s.done ? 'done' : ''} ${s.bad ? 'bad' : ''} ${i === now ? 'now' : ''}`}><i /><span><b>{s.l}</b>{s.done && <small>{[s.who, hm(s.at)].filter(Boolean).join(' · ')}</small>}</span></li>)}</ol>;
}

function RxBody({ p, full, warn }) {
  return (<>
    <div className="fx-meta">
      <span className="fx-chip"><Stethoscope size={12} /> {unitOf(p)}</span>
      {p.depo && <span className="fx-chip info" title={p.depo.via === 'rule' ? `Aturan depo: ${p.depo.rule}` : 'Depo cadangan per jenis kunjungan'}>Depo {p.depo.code}</span>}
      {p.kind === 'pulang' && <span className="fx-chip info">Obat pulang</span>}{p.kind === 'plan' && <span className="fx-chip info">Plan</span>}
      <span className="fx-chip">dr. penulis: {p.prescriber_name || '-'}</span>
    </div>
    <p className="fx-dx"><span>Diagnosis</span>{p.diagnoses || <i className="muted">belum ada diagnosis</i>}</p>
    <Allergy p={p} />
    <Items p={p} warn={warn ?? p.status === 'ordered'} />
    {p.note && <p className="fx-note"><span>Catatan dokter</span>{p.note}</p>}
    {p.verify_note && p.status !== 'cancelled' && <p className="fx-note"><span>Catatan telaah farmasi</span>{p.verify_note}</p>}
    {p.compound_note && <p className="fx-note"><span>Catatan racik</span>{p.compound_note}</p>}
    {full && <DocFeedback p={p} full />}
    {p.status === 'cancelled' && <p className="fx-note bad"><span>{p.cancel_origin === 'farmasi' ? 'Alasan dikembalikan' : 'Alasan pembatalan'}</span>{reasonOf(p) || '-'}</p>}
    {full && <Trail p={p} />}
  </>);
}

/* Aksi utama sesuai tahap & hak peran */
function NextAction({ p, perm, open }) {
  const B = ({ k, I, l, ok, who }) => (ok ? <button className="btn sm primary" onClick={() => open(k, p)}><I size={14} /> {l}</button> : <small className="tr-who">Menunggu {who}</small>);
  if (p.stage === 'ordered') return <B k="review" I={ClipboardCheck} l="Telaah" ok={perm.telaah} who="apoteker" />;
  if (p.stage === 'sitostatika') return <a className="btn sm" href="/farmasi#sitostatika">Racik di Sitostatika</a>;
  if (p.stage === 'racik') return <B k="compound" I={FlaskConical} l="Racik" ok={perm.racik} who="asisten apoteker" />;
  if (p.stage === 'etiket') return <B k="label" I={Printer} l="Cetak etiket" ok={perm.etiket} who="asisten apoteker" />;
  if (p.stage === 'serah') return <>{perm.etiket && <button className="btn sm" onClick={() => open('label', p)} title="Cetak ulang etiket"><Printer size={14} /> <span className="fx-hide-sm">Etiket</span></button>}
    <B k="dispense" I={HandHelping} l="Serahkan" ok={perm.serah} who="apoteker" /></>;
  return null;
}

function RxCard({ p, perm, open }) {
  const active = ['ordered', 'racik', 'etiket', 'serah'].includes(p.stage);
  const mins = p.stage === 'ordered' ? p.wait_min : p.stage_min;
  const waitCls = active ? (mins >= 60 ? 'bad' : mins >= 30 ? 'warn' : '') : '';
  const ha = p.items.some(i => i.high_alert || i.narcotic);
  return (
    <article className={`fx-card s-${p.status} tr-s-${p.stage} ${p.cito && active ? 'cito' : ''}`}>
      <header className="fx-head"><Patient p={p} />
        <div className="fx-no"><code>{p.number}</code>
          <span className="fx-flags">{p.chemo_session_id && <span className="fx-chip bad">Kemoterapi</span>}{p.cito && <span className="fx-chip bad"><Zap size={12} /> CITO</span>}{p.orms && <span className="fx-chip info" title={p.orms.procedure || ''}><Scissors size={12} /> Operasi {p.orms.at ? `${new Date(p.orms.at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}${p.orms.room ? ` · ${p.orms.room}` : ''}` : p.orms.number}</span>}{ha && <span className="fx-chip warn">High alert</span>}
            <DocFeedback p={p} />
            {active ? <span className={`fx-chip wait ${waitCls}`} title={p.stage === 'ordered' ? 'Lama menunggu telaah' : 'Lama di tahap ini'}><Clock size={12} /> {waitTxt(mins)}</span> : <small className="muted">{hm(p.created_at)}</small>}</span></div>
      </header>
      <RxBody p={p} />
      <footer className="fx-foot"><Trail p={p} />
        <div className="fx-act"><button className="btn sm" onClick={() => open('view', p)} title="Lihat detail"><Eye size={14} /> Detail</button><NextAction p={p} perm={perm} open={open} /></div>
      </footer>
    </article>);
}

/* ---------- T: Telaah & validasi (boleh mengubah obat dengan alasan) ---------- */
function DrugPick({ value, onPick }) {
  const [t, setT] = useState(''); const [res, setRes] = useState([]);
  useEffect(() => { if (t.trim().length < 2) { setRes([]); return; } const h = setTimeout(() => api(`/api/cws/drugs?q=${encodeURIComponent(t)}`, 'GET', undefined, { background: true }).then(setRes).catch(() => setRes([])), 250); return () => clearTimeout(h); }, [t]);
  if (value) return <div className="tr-dsel"><Pill size={14} /><b>{value.name}</b><small className="muted">{[value.strength, value.unit].filter(Boolean).join(' · ')}</small><button className="icon-btn" aria-label="Batalkan obat pengganti" onClick={() => onPick(null)}><X size={14} /></button></div>;
  return <div className="tr-dpick"><div className="field kp-search"><Search size={14} aria-hidden="true" /><input value={t} onChange={e => setT(e.target.value)} placeholder="Cari obat pengganti di formularium…" aria-label="Cari obat pengganti" /></div>
    {res.length > 0 && <ul className="tr-dres">{res.slice(0, 8).map(d => <li key={d.id}><button type="button" onClick={() => { onPick(d); setT(''); }}><b>{d.name}</b><small>{[d.form, d.strength, d.unit].filter(Boolean).join(' · ')}{d.high_alert ? ' · HA' : ''}</small></button></li>)}</ul>}</div>;
}

function ReviewModal({ p, busy, close, onVerify, onReject }) {
  const toast = useToast();
  const [checks, setChecks] = useState({});
  const [note, setNote] = useState('');
  const [edit, setEdit] = useState({}); // item_id → { drug, qty, signa, excluded, reason, allergy_ack }
  const [openId, setOpenId] = useState(null);
  const [cat, setCat] = useState('ketersediaan');
  const [tried, setTried] = useState(false); // tampilkan kesalahan per kolom setelah tombol Validasi ditekan
  const alg = p.allergies || [];
  const n = REVIEW_CHECKS.filter(k => checks[k]).length, all = n === REVIEW_CHECKS.length;
  const hits = useMemo(() => p.items.filter(i => drugAllergy(i, p.allergies || [])), [p]);
  const setE = (id, k, v) => setEdit(e => ({ ...e, [id]: { ...e[id], [k]: v } }));
  const { changes, issues } = reviewChanges(p.items, edit, alg);
  const blockers = reviewBlockers({ items: p.items, checks, changes, issues });
  const missing = issues.filter(x => x.field === 'reason').length;
  const allOut = blockers.some(b => b.field === 'excluded');
  const issueOf = (id, f) => issues.find(x => x.item_id === id && x.field === f);
  const addReason = t => setNote(v => (v.includes(t) ? v : (v ? `${v.trim()}; ` : '') + t));
  /* v0.91.1: tombol Validasi tidak lagi mati tanpa penjelasan — bila belum lengkap, tunjukkan & fokuskan kolom yang kurang */
  const validate = () => {
    if (!blockers.length) { onVerify({ checks, note, changes, category: cat }); return; }
    setTried(true);
    const b = blockers[0];
    toast('Belum dapat divalidasi', b.msg, 'warn');
    if (b.item_id) setOpenId(b.item_id);
    setTimeout(() => { // tunggu editor obat terbuka, lalu arahkan ke kolom yang perlu diisi
      const el = document.getElementById(b.item_id ? `tr-${b.field}-${b.item_id}` : `tr-${b.field}`);
      if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus?.({ preventScroll: true }); }
    }, 60);
  };
  return (
    <Modal wide title={`T · Telaah resep ${p.number}`} onClose={close} footer={<>
      {blockers.length > 0 && <small id="tr-why" className="tr-why" role="status"><AlertTriangle size={13} /> {blockers[0].msg}{blockers.length > 1 && ` (+${blockers.length - 1} lagi)`}</small>}
      <button className="btn danger" disabled={busy || !note.trim()} title={note.trim() ? '' : 'Tuliskan alasan terlebih dahulu'} onClick={() => onReject(note, catOf(note))}><Undo2 size={15} /> Kembalikan ke dokter</button>
      <button className={`btn primary ${blockers.length ? 'tr-pend' : ''}`} disabled={busy} aria-describedby={blockers.length ? "tr-why" : undefined} onClick={validate}><ShieldCheck size={15} /> {changes.length ? `Validasi + ${changes.length} perubahan` : 'Validasi'}{!all && ` (${n}/3)`}</button></>}>
      <div className="fx-rev">
        <section className="fx-rev-rx"><Patient p={p} />
          {p.cito && <p className="nc-callout danger"><Zap size={15} /> Resep CITO — prioritaskan.</p>}
          {p.items.some(i => i.high_alert || i.narcotic) && <p className="nc-callout warn"><AlertTriangle size={15} /> Mengandung obat high alert/narkotika — lakukan double check.</p>}
          {hits.length > 0 && <p className="nc-callout danger"><AlertTriangle size={15} /> {hits.length} obat kemungkinan bersinggungan dengan alergi pasien.</p>}
          <div className="fx-meta"><span className="fx-chip"><Stethoscope size={12} /> {unitOf(p)}</span><span className="fx-chip">dr. penulis: {p.prescriber_name || '-'}</span></div>
          <p className="fx-dx"><span>Diagnosis</span>{p.diagnoses || <i className="muted">belum ada diagnosis</i>}</p>
          <Allergy p={p} />
          {p.ddd_override_reason && <p className="fx-ddd-r"><AlertTriangle size={14} /> <span><b>Alasan klinis dokter atas alert dosis:</b> {p.ddd_override_reason}</span></p>}
          <ol className="fx-items tr-edit">{p.items.map(i => {
            const e = edit[i.id] || {}; const c = changes.find(x => x.item_id === i.id); const on = openId === i.id;
            const swapped = !!(e.drug && e.drug.id !== i.drug_id);
            const hit = swapped ? null : drugAllergy(i, alg); const newHit = swapped ? drugAllergy(e.drug, alg) : null;
            const errReason = issueOf(i.id, 'reason'), errQty = issueOf(i.id, 'qty'), errAlg = issueOf(i.id, 'allergy');
            const bad = !!(errReason || errQty || errAlg);
            return (
            <li key={i.id} className={`${hit || newHit ? 'hit' : ''} ${c ? 'tr-chgd' : ''} ${(e.excluded ?? i.excluded) ? 'tr-ex' : ''} ${bad && tried ? 'tr-bad' : ''}`}>
              <div className="fx-it-n">{i.high_alert && <span className="ha">HA</span>}{i.narcotic && <span className="ha nk">N</span>}<RacikTag i={i} /><b>{e.drug?.name || i.name}</b>{i.route && <small className="muted"> · {i.route}</small>}{c && <span className="tr-chg">Diubah</span>}{bad && <span className="tr-need">Perlu dilengkapi</span>}</div>
              <div className="fx-it-q"><b>{e.qty || Number(i.qty)}</b> {e.drug?.unit || i.unit}</div>
              <div className="fx-it-s">{e.signa || i.signa}{i.note && <small className="muted"> · {i.note}</small>}</div>
              {c && <div className="tr-orig">Semula: <s>{i.name} · {Number(i.qty)} {i.unit} · {i.signa}</s></div>}
              {hit && <div className="fx-it-w"><AlertTriangle size={13} /> {hit.title}</div>}
              {newHit && <div className={`fx-it-w ${newHit.level === 'danger' ? '' : 'warn'}`}><AlertTriangle size={13} /> Obat pengganti: {newHit.title}</div>}
              {!swapped && i.ddd_alerts?.map(a => <div key={a.code + a.title} className={`fx-it-w ${a.level === 'danger' ? '' : 'warn'}`}><AlertTriangle size={13} /> {a.title} <small>(dikonfirmasi dokter)</small></div>)}
              {swapped && i.ddd_alerts?.length > 0 && <div className="tr-orig">Alert dosis yang dikonfirmasi dokter berlaku untuk obat semula — nilai ulang dosis obat pengganti.</div>}
              {!on && bad && <div className="tr-err">{(errReason || errQty || errAlg).msg}</div>}
              <div className="tr-it-act"><button type="button" className={`btn sm ${on ? 'on' : ''}`} aria-expanded={on} onClick={() => setOpenId(on ? null : i.id)}><PencilLine size={13} /> {on ? 'Selesai ubah' : 'Ubah'}</button>
                {(c || edit[i.id]) && <button type="button" className="btn sm" onClick={() => { setEdit(x => { const y = { ...x }; delete y[i.id]; return y; }); setOpenId(null); }}><Undo2 size={13} /> Kembalikan semula</button>}</div>
              {on && <div className="tr-ed">
                <DrugPick value={e.drug || null} onPick={d => setEdit(x => ({ ...x, [i.id]: { ...x[i.id], drug: d, allergy_ack: null } }))} />
                {newHit?.level === 'danger' && <label id={`tr-allergy-${i.id}`} tabIndex={-1} className={`fx-ck ${e.allergy_ack === e.drug?.id ? 'on' : ''} ${errAlg && tried ? 'tr-bad' : ''}`}><input type="checkbox" checked={e.allergy_ack === e.drug?.id} onChange={ev => setE(i.id, 'allergy_ack', ev.target.checked ? e.drug.id : null)} />
                  <span><b>Saya sudah menilai risiko alergi obat pengganti</b><small>{newHit.detail}</small></span></label>}
                <div className="tr-ed-g">
                  <label className="fx-lbl">Jumlah<input id={`tr-qty-${i.id}`} inputMode="decimal" aria-invalid={!!errQty} className={errQty ? 'tr-inv' : ''} value={e.qty ?? String(Number(i.qty))} onChange={ev => setE(i.id, 'qty', ev.target.value)} />
                    {errQty && <small className="tr-err">{errQty.msg}</small>}</label>
                  <label className="fx-lbl">Aturan pakai (signa)<input value={e.signa ?? i.signa ?? ''} onChange={ev => setE(i.id, 'signa', ev.target.value)} /></label></div>
                <label className={`fx-ck ${(e.excluded ?? i.excluded) ? 'on' : ''}`}><input type="checkbox" checked={!!(e.excluded ?? i.excluded)} onChange={ev => setE(i.id, 'excluded', ev.target.checked)} /><span><b>Tidak diberikan</b><small>Mis. stok kosong tanpa pengganti atau kontraindikasi</small></span></label>
                <label className="fx-lbl">Alasan perubahan <em className="req">*</em><input id={`tr-reason-${i.id}`} aria-invalid={!!errReason} className={errReason && (tried || c) ? 'tr-inv' : ''} value={e.reason || ''} placeholder="Wajib — dikirim ke dokter penulis resep" onChange={ev => setE(i.id, 'reason', ev.target.value)} />
                  {errReason && <small className="tr-err">Wajib diisi (min. 5 karakter) — pilih alasan cepat di bawah atau ketik sendiri.</small>}</label>
                <div className="fx-reasons">{CHANGE_REASONS.map(t => <button key={t} type="button" className={`fx-chip btnish ${e.reason === t ? 'on' : ''}`} onClick={() => setE(i.id, 'reason', t)}>{t}</button>)}</div>
              </div>}
            </li>); })}</ol>
          {p.note && <p className="fx-note"><span>Catatan dokter</span>{p.note}</p>}
        </section>
        <section className="fx-rev-ck">
          <div className="fx-ck-h"><b>Telaah resep</b><small className="muted">Permenkes 72/2016</small>
            <button className="btn sm" onClick={() => setChecks(all ? {} : Object.fromEntries(CHECKS.map(([k]) => [k, true])))}>{all ? 'Batalkan semua' : 'Centang semua'}</button></div>
          <div className="fx-prog"><i style={{ width: `${(n / 3) * 100}%` }} /></div>
          <div id="tr-checks" tabIndex={-1} className={tried && !all ? 'tr-bad-box' : ''}>
          {CHECKS.map(([k, l, d]) => <label key={k} className={`fx-ck ${checks[k] ? 'on' : ''}`}><input type="checkbox" checked={!!checks[k]} onChange={e => setChecks(c => ({ ...c, [k]: e.target.checked }))} />
            <span><b>{l}</b><small>{d}</small></span>{checks[k] && <CheckCircle2 size={18} />}</label>)}</div>
          {changes.length > 0 && <div className="tr-sum"><b><BellRing size={14} /> {changes.length} perubahan akan dikirim ke dokter penulis resep</b>
            <small>Dokter menerima notifikasi dan menanggapi (setuju / modifikasi / tolak) dari EHR. Tanggapan tampil di kartu resep sebelum penyerahan.</small>
            {missing > 0 && <small className="bad-txt">{missing} perubahan belum diberi alasan (min. 5 karakter). Alasan diisi pada kolom “Alasan perubahan” di setiap obat.</small>}
            {allOut && <small id="tr-excluded" tabIndex={-1} className="bad-txt">Semua obat ditandai tidak diberikan — gunakan “Kembalikan ke dokter”.</small>}
            <label className="fx-lbl">Kategori intervensi<select value={cat} onChange={e => setCat(e.target.value)}>{CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></div>}
          <label className="fx-lbl">{changes.length ? 'Pesan untuk dokter' : 'Catatan / konfirmasi ke dokter'}<textarea rows={3} value={note} placeholder={changes.length ? 'Opsional — mis. sudah dikonfirmasi via telepon' : 'Opsional saat validasi; wajib bila resep dikembalikan'} onChange={e => setNote(e.target.value)} /></label>
          <div className="fx-reasons"><small className="muted">Alasan cepat bila dikembalikan:</small>{REASONS.map(t => <button key={t} type="button" className={`fx-chip btnish ${note.includes(t) ? 'on' : ''}`} onClick={() => addReason(t)}>{t}</button>)}</div>
        </section>
      </div>
    </Modal>);
}

/* ---------- R: Racik / penyiapan (asisten apoteker) ---------- */
function CompoundModal({ p, busy, close, onOk }) {
  const items = live(p);
  const [done, setDone] = useState({}); const [dbl, setDbl] = useState(false); const [note, setNote] = useState('');
  const n = items.filter(i => done[i.id]).length, ok = n === items.length && dbl;
  return (
    <Modal wide title={`R · Racik / siapkan obat ${p.number}`} onClose={close} footer={<button className="btn primary" disabled={busy || !ok} onClick={() => onOk({ items: Object.keys(done).filter(k => done[k]), checks: { double: true }, note })}><FlaskConical size={15} /> Selesai racik → Etiket{!ok && ` (${n}/${items.length})`}</button>}>
      <Patient p={p} />
      <DocFeedback p={p} full />
      <PrepSummary prep={p.prep} open />
      {p.items.some(i => i.high_alert || i.narcotic) && <p className="nc-callout warn"><AlertTriangle size={15} /> Ada obat high alert/narkotika — siapkan terpisah & minta cek ganda.</p>}
      <div className="fx-prog"><i style={{ width: `${items.length ? (n / items.length) * 100 : 0}%` }} /></div>
      <div className="tr-ck-list">{items.map(i => <label key={i.id} className={`fx-ck ${done[i.id] ? 'on' : ''}`}><input type="checkbox" checked={!!done[i.id]} onChange={e => setDone(d => ({ ...d, [i.id]: e.target.checked }))} />
        <span><b>{i.high_alert && <span className="ha">HA</span>} {isRacik(i) && <RacikTag i={i} />} {i.name} — {Number(i.qty)} {i.unit}</b><small>{i.signa}{i.note ? ` · ${i.note}` : ''}{i.orig ? ' · diubah farmasi' : ''}</small></span>{done[i.id] && <CheckCircle2 size={18} />}</label>)}</div>
      {p.items.some(i => i.excluded) && <p className="muted tr-small">{p.items.filter(i => i.excluded).length} obat tidak diberikan (keputusan telaah apoteker).</p>}
      <label className={`fx-ck ${dbl ? 'on' : ''}`}><input type="checkbox" checked={dbl} onChange={e => setDbl(e.target.checked)} /><span><b>Cek ulang</b><small>Nama obat, kekuatan sediaan, jumlah & tanggal kedaluwarsa sudah sesuai</small></span>{dbl && <CheckCircle2 size={18} />}</label>
      <label className="fx-lbl">Catatan racik<input value={note} placeholder="Opsional, mis. puyer 10 bungkus, sirup kering direkonstitusi" onChange={e => setNote(e.target.value)} /></label>
    </Modal>);
}

/* ---------- E: Etiket — printer direct thermal ---------- */
function LabelModal({ p, busy, close, toast, settingsOnly, onPrinted }) {
  const [et, setEt] = useState(null);
  const [printers, setPrinters] = useState(null);
  const [pick, setPick] = useState(() => Object.fromEntries((p ? live(p) : []).map(i => [i.id, true])));
  const [working, setWorking] = useState(false);
  const [finals, setFinals] = useState({}); // teks etiket yang baru disetujui apoteker di dialog ini
  const [batches, setBatches] = useState({}); // batch FEFO per item (hanya bila mode stok aktif) agar tercetak di etiket QZ
  useEffect(() => { setEt(readEt()); }, []);
  useEffect(() => {
    if (!p || settingsOnly) return undefined;
    let on = true;
    api(`/api/inv?view=dispense&rx=${p.id}`, 'GET', undefined, { background: true }).then(r => { if (on && r.items) setBatches(Object.fromEntries(r.items.filter(x => x.plan?.length).map(x => [x.id, x.plan.map(b => ({ batch_no: b.batch_no, expiry: b.expiry }))]))); }).catch(() => {});
    return () => { on = false; };
  }, [p, settingsOnly]);
  const items = p ? live(p).map(i => ({ ...i, signa_final: finals[i.id] ?? i.signa_final, batches: batches[i.id] || i.batches })) : [];
  const needApproval = items.filter(i => pick[i.id] && signaOf(i).needsApproval).length;
  const upd = v => setEt(x => { const n = { ...x, ...v }; saveEt(n); return n; });
  const z = sizeOf(et?.size);
  const ids = Object.keys(pick).filter(k => pick[k]);
  const findPrinters = async () => { setWorking(true); try { const l = await detectPrinters(); setPrinters(l); if (!et.printer) { const hit = l.find(x => /(etiket|label|thermal|zebra|tsc|xprinter|godex|gainscha)/i.test(x)); if (hit) upd({ printer: hit }); } } catch (e) { toast('QZ Tray', e.message, 'warn'); } finally { setWorking(false); } };
  const print = async () => {
    if (!ids.length || needApproval) return;
    setWorking(true);
    try {
      if (et.mode === 'qz') {
        if (!et.printer) throw new Error('Pilih printer etiket terlebih dahulu.');
        const qz = await qzConnect();
        const cfg = qz.configs.create(et.printer, { size: { width: z.w, height: z.h }, units: 'mm', margins: 0, colorType: 'blackwhite', scaleContent: true });
        await qz.print(cfg, [{ type: 'pixel', format: 'html', flavor: 'plain', data: labelDocument({ ...p, items }, { w: z.w, h: z.h, items: ids }) }]);
        toast('Etiket terkirim', `${ids.length} etiket → ${et.printer}`);
      } else {
        const q = new URLSearchParams({ size: z.id, items: ids.join(','), ...(et.printer ? { printer: et.printer } : {}) });
        window.open(`/cetak/etiket/${p.id}?${q}`, '_blank', 'noopener');
      }
      await onPrinted(et.mode);
    } catch (e) { toast('Gagal mencetak etiket', e.message, 'danger'); } finally { setWorking(false); }
  };
  if (!et) return null;
  const Settings = <div className="tr-et-set">
    <div className="seg" role="radiogroup" aria-label="Metode cetak">{[['browser', 'Dialog cetak browser'], ['qz', 'Langsung (QZ Tray)']].map(([k, l]) => <button key={k} role="radio" aria-checked={et.mode === k} className={et.mode === k ? 'on' : ''} onClick={() => upd({ mode: k })}>{l}</button>)}</div>
    <div className="tr-ed-g">
      <label className="fx-lbl">Ukuran etiket<select value={z.id} onChange={e => upd({ size: e.target.value })}>{LABEL_SIZES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
      <label className="fx-lbl">Printer etiket{printers?.length ? <select value={et.printer} onChange={e => upd({ printer: e.target.value })}><option value="">— pilih —</option>{printers.map(n => <option key={n}>{n}</option>)}</select>
        : <input value={et.printer} placeholder="Nama printer, mis. ETIKET FARMASI" onChange={e => upd({ printer: e.target.value })} />}</label></div>
    {et.mode === 'qz' ? <p className="muted tr-small">Cetak tanpa dialog ke printer direct thermal (QZ Tray harus berjalan di PC ini). <button type="button" className="link" disabled={working} onClick={findPrinters}>Deteksi printer</button></p>
      : <p className="muted tr-small">Dialog cetak terbuka di tab baru — pilih printer etiket{et.printer ? ` “${et.printer}”` : ''} dan ukuran kertas {z.label}. Pengaturan disimpan di perangkat ini.</p>}
  </div>;
  if (settingsOnly) return <Modal title="Pengaturan printer etiket" onClose={close}>{Settings}</Modal>;
  return (
    <Modal wide title={`E · Cetak etiket ${p.number}`} onClose={close} footer={<button className="btn primary" disabled={busy || working || !ids.length || needApproval > 0} onClick={print} title={needApproval ? 'Setujui teks etiket yang ditandai terlebih dahulu' : undefined}><Printer size={15} /> Cetak {ids.length} etiket{p.label_count ? ' (ulang)' : ''}</button>}>
      <div className="tr-et">
        <section className="tr-et-l"><Patient p={p} />
          <div className="tr-ck-list">{live(p).map(i => <label key={i.id} className={`fx-ck ${pick[i.id] ? 'on' : ''}`}><input type="checkbox" checked={!!pick[i.id]} onChange={e => setPick(x => ({ ...x, [i.id]: e.target.checked }))} />
            <span><b>{i.name}</b><small>{Number(i.qty)} {i.unit} · {i.signa}</small></span></label>)}</div>
          <SignaPanel items={items} finals={finals} canEdit onFinal={(id, text) => setFinals(f => ({ ...f, [id]: text }))} />
          {Settings}</section>
        <section className="tr-et-r" aria-label="Pratinjau etiket"><small className="muted">Pratinjau ({z.w} × {z.h} mm)</small>
          <style>{labelCss(z.w, z.h)}</style>
          <div className="tr-et-prev" dangerouslySetInnerHTML={{ __html: labelHtml({ ...p, items }, { w: z.w, h: z.h, items: ids }) }} /></section>
      </div>
    </Modal>);
}

/* ---------- S: Serah + PIO (apoteker) ---------- */
function DispenseModal({ p, busy, close, onOk, onReject }) {
  const items = live(p);
  const [checks, setChecks] = useState({}); const [note, setNote] = useState('');
  const [recipient, setRecipient] = useState('pasien'); const [teach, setTeach] = useState('berhasil');
  const [served, setServed] = useState(() => Object.fromEntries(items.map(i => [i.id, String(Number(i.qty))])));
  const [depo, setDepo] = useState(''); // '' = depo bawaan menurut jenis kunjungan (SIM-Farmasi)
  const [pv, setPv] = useState(null);
  const fb = docFb(p);
  const blocked = fb === 'rejected' && docOpen(p);
  const needAck = fb === 'pending' && docOpen(p);
  const stockBlock = pv?.mode === 'strict' && !pv.ok;
  const ok = checks.id && checks.pio && (!needAck || checks.ack) && !blocked && !stockBlock;
  const setC = (k, v) => setChecks(c => ({ ...c, [k]: v }));
  const toRoom = ward(p);
  const submit = () => onOk({ checks: { pio: true, id: true }, ack_pending: needAck ? !!checks.ack : undefined, note, recipient, teach_back: teach, depo_id: (depo || pv?.depo?.id) || undefined,
    served: Object.fromEntries(Object.entries(served).map(([k, v]) => [k, Number(String(v).replace(',', '.'))])) });
  return (
    <Modal wide title={`S · Serahkan obat ${p.number}`} onClose={close} footer={<>{blocked && <button className="btn danger" onClick={onReject}><Undo2 size={15} /> Kembalikan ke dokter</button>}
      <button className="btn primary" disabled={busy || !ok} onClick={submit}><HandHelping size={15} /> {toRoom ? 'Serahkan ke ruangan' : 'Serahkan obat'}</button></>}>
      <Patient p={p} />
      <DocFeedback p={p} full />
      {blocked && <p className="nc-callout danger"><Ban size={15} /> Dokter menolak perubahan farmasi. Koordinasikan ulang atau kembalikan resep — obat tidak dapat diserahkan.</p>}
      {toRoom && <p className="nc-callout info"><HandHelping size={15} /> Obat {unitOf(p)}: setelah diserahkan, perawat ruangan mengonfirmasi jumlah yang diterima (serah-terima) sebelum obat diberikan.</p>}
      <DispensePlan rxId={p.id} depoId={depo} onDepo={setDepo} onPreview={setPv} />
      <ol className="fx-items im-serve">{items.map(i => <li key={i.id}>
        <div className="fx-it-n">{i.high_alert && <span className="ha">HA</span>}{i.narcotic && <span className="ha nk">N</span>}<b>{i.name}</b><small className="muted"> · {i.signa || '-'}</small></div>
        <label className="im-serve-q"><small>Order {Number(i.qty)} {i.unit} · dilayani</small><input inputMode="decimal" value={served[i.id] ?? ''} onChange={e => setServed(s => ({ ...s, [i.id]: e.target.value }))} aria-label={`Jumlah dilayani ${i.name}`} /></label>
      </li>)}</ol>
      {needAck && <label className={`fx-ck ${checks.ack ? 'on' : ''}`}><input type="checkbox" checked={!!checks.ack} onChange={e => setC('ack', e.target.checked)} /><span><b>Perubahan sudah dikomunikasikan ke dokter</b><small>Dokter belum menanggapi di sistem — konfirmasi lisan/telepon sudah dilakukan</small></span>{checks.ack && <CheckCircle2 size={18} />}</label>}
      <label className={`fx-ck ${checks.id ? 'on' : ''}`}><input type="checkbox" checked={!!checks.id} onChange={e => setC('id', e.target.checked)} /><span><b>Identitas dicek ulang</b><small>Minimal 2 identitas: nama lengkap dan tanggal lahir / No. RM, cocok dengan etiket</small></span>{checks.id && <CheckCircle2 size={18} />}</label>
      <label className={`fx-ck ${checks.pio ? 'on' : ''}`}><input type="checkbox" checked={!!checks.pio} onChange={e => setC('pio', e.target.checked)} /><span><b>Edukasi / PIO diberikan</b><small>Cara & waktu pakai, dosis, efek samping, penyimpanan — tercatat di Obat & Farmasi Klinik</small></span>{checks.pio && <CheckCircle2 size={18} />}</label>
      {checks.pio && <div className="im-form">
        <label className="fx-lbl">PIO kepada<select value={recipient} onChange={e => setRecipient(e.target.value)}><option value="pasien">Pasien</option><option value="keluarga">Keluarga</option><option value="pendamping">Pendamping / perawat</option></select></label>
        <label className="fx-lbl">Hasil teach-back<select value={teach} onChange={e => setTeach(e.target.value)}><option value="berhasil">Berhasil</option><option value="sebagian">Sebagian</option><option value="gagal">Belum paham</option><option value="tidak_dilakukan">Tidak dilakukan</option></select></label></div>}
      <label className="fx-lbl">Catatan penyerahan<input value={note} placeholder="Opsional, mis. diterima keluarga (anak)" onChange={e => setNote(e.target.value)} /></label>
    </Modal>);
}

function ReturnModal({ p, busy, close, onOk }) {
  const [note, setNote] = useState('');
  const add = t => setNote(v => (v.includes(t) ? v : (v ? `${v.trim()}; ` : '') + t));
  return (
    <Modal title={`Kembalikan resep ${p.number}`} onClose={close} footer={<button className="btn danger" disabled={busy || !note.trim()} onClick={() => onOk(note, catOf(note))}><Undo2 size={15} /> Kembalikan ke dokter</button>}>
      <p className="muted">Resep dibatalkan dari antrean farmasi dan dokter penulis resep menerima notifikasi beserta alasannya.</p>
      <label className="fx-lbl">Alasan / konfirmasi ke dokter<textarea rows={3} value={note} onChange={e => setNote(e.target.value)} /></label>
      <div className="fx-reasons">{REASONS.map(t => <button key={t} type="button" className={`fx-chip btnish ${note.includes(t) ? 'on' : ''}`} onClick={() => add(t)}>{t}</button>)}</div>
    </Modal>);
}
