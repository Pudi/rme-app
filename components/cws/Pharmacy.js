'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Clock, Eye, FileX2, HandHelping, Pill, RefreshCw, Search, ShieldCheck, Stethoscope, Undo2, Zap } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';
import { PatientAvatar, ageFull, rm7 } from '../rme/common';

/* Farmasi: telaah resep (administratif, farmasetik, klinis — Permenkes 72/2016) → verifikasi/kembalikan → penyerahan + PIO */
const TABS = [
  { k: 'ordered', l: 'Menunggu telaah', t: 't-warn', I: ClipboardCheck, sub: s => s ? `${s.cito} CITO · ${s.late} > 30 mnt` : '' },
  { k: 'verified', l: 'Siap diserahkan', t: 't-all', I: ShieldCheck, sub: () => 'sudah diverifikasi' },
  { k: 'dispensed', l: 'Diserahkan', t: 't-ok', I: HandHelping, sub: s => s ? `${s.dispensed_today} hari ini · 3 hari terakhir` : '' },
  { k: 'cancelled', l: 'Batal / dikembalikan', t: 't-bad', I: FileX2, sub: s => s ? `${s.returned} dikembalikan farmasi` : '' },
];
const CHECKS = [
  ['administratif', 'Administratif', 'Identitas pasien, dokter penulis, tanggal resep, ruangan/poli lengkap'],
  ['farmasetik', 'Farmasetik', 'Nama obat, bentuk & kekuatan sediaan, jumlah, aturan pakai, stabilitas'],
  ['klinis', 'Klinis', 'Indikasi, dosis, duplikasi, interaksi, alergi, kontraindikasi'],
];
const REASONS = ['Dosis tidak sesuai', 'Duplikasi terapi', 'Interaksi obat', 'Riwayat alergi pasien', 'Obat tidak tersedia', 'Data resep tidak lengkap'];
/* v0.75 IMMS: alasan cepat → kategori intervensi farmasi */
const R_CAT = { 'Dosis tidak sesuai': 'dosis', 'Duplikasi terapi': 'duplikasi', 'Interaksi obat': 'interaksi', 'Riwayat alergi pasien': 'alergi', 'Obat tidak tersedia': 'ketersediaan', 'Data resep tidak lengkap': 'administratif' };
const catOf = note => R_CAT[REASONS.find(t => note.includes(t))] || 'lainnya';
const ward = p => p.kind !== 'pulang' && (p.encounter_class === 'IMP' || p.encounter_class === 'EMER');
const DONE_MSG = { verify: 'Resep diverifikasi dan siap diserahkan.', reject: 'Resep dikembalikan ke dokter.', dispense: 'Obat diserahkan kepada pasien.' };

const sexOf = g => (g === 'male' ? 'L' : g === 'female' ? 'P' : '');
const unitOf = p => (p.encounter_class === 'EMER' ? 'IGD' : p.encounter_class === 'AMB' ? `RJ ${p.clinic || ''}`.trim() : 'Rawat Inap');
const hm = s => (s ? new Date(s).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '');
const waitTxt = m => (m < 60 ? `${m} mnt` : `${Math.floor(m / 60)} j ${m % 60} mnt`);
const reasonOf = p => (p.cancel_reason || '').replace(/^Ditolak farmasi:\s*/, '');
/* Peringatan alergi: nama obat memuat zat alergen pasien (pencocokan sederhana, tetap wajib telaah klinis) */
const allergyHit = (item, allergies) => allergies.find(a => { const w = (a.substance || '').toLowerCase().split(/[\s,/]+/).find(x => x.length >= 4); return w && item.name.toLowerCase().includes(w); });

export default function Pharmacy({ canWrite, embedded }) {
  const toast = useToast();
  const [status, setStatus] = useState('ordered');
  const [origin, setOrigin] = useState('');
  const [term, setTerm] = useState('');
  const [rows, setRows] = useState(null);
  const [sum, setSum] = useState(null);
  const [at, setAt] = useState(null);
  const [rev, setRev] = useState(null);
  const [disp, setDisp] = useState(null);
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => Promise.all([
    api(`/api/cws/farmasi?status=${status}&origin=${origin}&q=${encodeURIComponent(term)}`, 'GET', undefined, { background: true }).then(setRows),
    api('/api/cws/farmasi?summary=1', 'GET', undefined, { background: true }).then(setSum),
  ]).then(() => setAt(new Date())).catch(e => toast('Gagal memuat', e.message, 'danger')), [status, origin, term, toast]);
  useEffect(() => { const t0 = setTimeout(load, term ? 300 : 0); const t = setInterval(fallbackPoll(load), 30000); return () => { clearTimeout(t0); clearInterval(t); }; }, [load, term]);
  useRealtime(['pharmacy'], () => load(), { wait: 800 });
  const pick = k => { if (k !== status) { setRows(null); setStatus(k); setOrigin(''); } };
  const act = async (p, action, extra = {}) => {
    setBusy(true);
    try { await api(`/api/cws/farmasi/${p.id}`, 'POST', { action, ...extra }); toast('Berhasil', `${p.number}: ${DONE_MSG[action]}`); setRev(null); setDisp(null); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  };
  const tab = TABS.find(t => t.k === status);

  return (
    <div className="wl fx">
      <div className={`rg-head ${embedded ? 'fx-emb' : ''}`}><div>{!embedded && <h2><Pill size={22} /> Farmasi — Verifikasi Resep</h2>}<p className="muted">Resep elektronik dari EHR. CITO dan resep terlama di urutan teratas.</p></div>
        <button className="btn" onClick={load} title="Perbarui"><RefreshCw size={15} /> <span className="fx-hide-sm">Perbarui</span>{at && <small className="muted fx-hide-sm">{at.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</small>}</button></div>

      <div className="um-kpi fx-kpi" role="tablist">{TABS.map((t, i) => <button key={t.k} role="tab" aria-selected={status === t.k} className={`um-k ${t.t} ${status === t.k ? 'on' : ''}`} style={{ '--i': i }} onClick={() => pick(t.k)}>
        <span className="um-k-ico"><t.I size={18} /></span><b>{sum ? sum[t.k] : '–'}</b><span>{t.l}</span><small>{t.sub(sum)}</small></button>)}</div>

      <div className="fx-tools">
        <div className="field kp-search"><Search size={16} aria-hidden="true" /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari nama pasien, No. RM, atau No. resep…" aria-label="Cari resep" /></div>
        {status === 'cancelled' && <div className="seg">{[['', 'Semua'], ['farmasi', 'Dikembalikan farmasi'], ['dokter', 'Dibatalkan dokter']].map(([k, l]) => <button key={k} className={origin === k ? 'on' : ''} onClick={() => setOrigin(k)}>{l}</button>)}</div>}
      </div>

      <div className="fx-list">
        {rows?.map(p => <RxCard key={p.id} p={p} canWrite={canWrite} onReview={() => setRev({ p, checks: {}, note: '' })} onDispense={() => setDisp({ p, checks: {}, note: '', recipient: 'pasien', teach_back: 'berhasil', served: Object.fromEntries(p.items.map(i => [i.id, String(Number(i.qty))])) })} onView={() => setView(p)} />)}
        {rows && !rows.length && <div className="fx-empty"><tab.I size={30} /><b>Tidak ada resep {tab.l.toLowerCase()}</b><span className="muted">{term ? 'Coba kata kunci lain.' : status === 'ordered' ? 'Semua resep sudah ditelaah. Antrean baru muncul otomatis.' : 'Data 3 hari terakhir ditampilkan di sini.'}</span></div>}
        {!rows && [0, 1, 2].map(i => <div key={i} className="fx-card fx-skel" />)}
      </div>

      {rev && <ReviewModal rev={rev} setRev={setRev} busy={busy} onVerify={() => act(rev.p, 'verify', { checks: rev.checks, note: rev.note })} onReject={() => act(rev.p, 'reject', { note: rev.note, category: catOf(rev.note) })} />}
      {disp && <DispenseModal d={disp} setD={setDisp} busy={busy} onOk={() => act(disp.p, 'dispense', { checks: { pio: true, id: true }, note: disp.note, recipient: disp.recipient, teach_back: disp.teach_back, served: Object.fromEntries(Object.entries(disp.served).map(([k, v]) => [k, Number(String(v).replace(',', '.'))])) })} />}
      {view && <Modal wide title={`Detail ${view.number}`} onClose={() => setView(null)}><div className="fx-detail"><Patient p={view} /><RxBody p={view} full /></div></Modal>}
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

function Items({ p, warn }) {
  return (<>
    {p.ddd_override_reason && <p className="fx-ddd-r"><AlertTriangle size={14} /> <span><b>Alasan klinis dokter atas alert dosis:</b> {p.ddd_override_reason}</span></p>}
    <ol className="fx-items">{p.items.map(i => { const hit = warn && allergyHit(i, p.allergies || []); return (
      <li key={i.id} className={hit ? 'hit' : ''}>
        <div className="fx-it-n">{i.high_alert && <span className="ha" title="High alert">HA</span>}{i.narcotic && <span className="ha nk" title="Narkotika/psikotropika">N</span>}<b>{i.name}</b>{i.route && <small className="muted"> · {i.route}</small>}</div>
        <div className="fx-it-q"><b>{Number(i.qty)}</b> {i.unit}</div>
        <div className="fx-it-s">{i.signa || <span className="muted">aturan pakai belum diisi</span>}{i.note && <small className="muted"> · {i.note}</small>}</div>
        {hit && <div className="fx-it-w"><AlertTriangle size={13} /> Kemungkinan alergi: {hit.substance}</div>}
        {(i.atc_code || i.ddd_ratio != null) && <div className="fx-it-d">{i.atc_code && <code>ATC {i.atc_code}</code>}{i.ddd_ratio != null && <span>{String(Math.round(Number(i.ddd_ratio) * 100) / 100).replace('.', ',')}× DDD/hari</span>}{i.ddd_value != null && <span>{String(Math.round(Number(i.ddd_value) * 10) / 10).replace('.', ',')} DDD total</span>}</div>}
        {i.ddd_alerts?.map(a => <div key={a.code + a.title} className={`fx-it-w ${a.level === 'danger' ? '' : 'warn'}`}><AlertTriangle size={13} /> {a.title} <small>(dikonfirmasi dokter)</small></div>)}
      </li>); })}</ol></>);
}

/* Jejak status: Order → Telaah → Diserahkan / Dikembalikan / Dibatalkan */
function Trail({ p }) {
  const steps = [{ k: 'order', l: 'Order', who: p.prescriber_name, at: p.created_at, done: true }];
  if (p.status === 'cancelled') steps.push({ k: 'x', l: p.cancel_origin === 'farmasi' ? 'Dikembalikan' : 'Dibatalkan dokter', who: p.cancel_origin === 'farmasi' ? p.verified_by_name : '', at: p.verified_at, done: true, bad: true });
  else {
    steps.push({ k: 'verify', l: 'Telaah', who: p.verified_by_name, at: p.verified_at, done: !!p.verified_at });
    steps.push({ k: 'disp', l: 'Diserahkan', who: p.dispensed_by_name, at: p.dispensed_at, done: !!p.dispensed_at });
  }
  return <ol className="fx-trail">{steps.map(s => <li key={s.k} className={`${s.done ? 'done' : ''} ${s.bad ? 'bad' : ''}`}><i /><span><b>{s.l}</b>{s.done && <small>{[s.who, hm(s.at)].filter(Boolean).join(' · ')}</small>}</span></li>)}</ol>;
}

function RxBody({ p, full, warn }) {
  return (<>
    <div className="fx-meta">
      <span className="fx-chip"><Stethoscope size={12} /> {unitOf(p)}</span>
      {p.kind === 'pulang' && <span className="fx-chip info">Obat pulang</span>}{p.kind === 'plan' && <span className="fx-chip info">Plan</span>}
      <span className="fx-chip">dr. penulis: {p.prescriber_name || '-'}</span>
    </div>
    <p className="fx-dx"><span>Diagnosis</span>{p.diagnoses || <i className="muted">belum ada diagnosis</i>}</p>
    <Allergy p={p} />
    <Items p={p} warn={warn ?? p.status === 'ordered'} />
    {p.note && <p className="fx-note"><span>Catatan dokter</span>{p.note}</p>}
    {p.verify_note && p.status !== 'cancelled' && <p className="fx-note"><span>Catatan telaah farmasi</span>{p.verify_note}</p>}
    {p.status === 'cancelled' && <p className="fx-note bad"><span>{p.cancel_origin === 'farmasi' ? 'Alasan dikembalikan' : 'Alasan pembatalan'}</span>{reasonOf(p) || '-'}</p>}
    {full && <Trail p={p} />}
  </>);
}

function RxCard({ p, canWrite, onReview, onDispense, onView }) {
  const waitCls = p.status === 'ordered' ? (p.wait_min >= 60 ? 'bad' : p.wait_min >= 30 ? 'warn' : '') : '';
  const ha = p.items.some(i => i.high_alert || i.narcotic);
  return (
    <article className={`fx-card s-${p.status} ${p.cito && p.status === 'ordered' ? 'cito' : ''}`}>
      <header className="fx-head"><Patient p={p} />
        <div className="fx-no"><code>{p.number}</code>
          <span className="fx-flags">{p.chemo_session_id && <span className="fx-chip bad">Kemoterapi</span>}{p.cito && <span className="fx-chip bad"><Zap size={12} /> CITO</span>}{ha && <span className="fx-chip warn">High alert</span>}
            {p.status === 'ordered' ? <span className={`fx-chip wait ${waitCls}`}><Clock size={12} /> {waitTxt(p.wait_min)}</span> : <small className="muted">{hm(p.created_at)}</small>}</span></div>
      </header>
      <RxBody p={p} />
      <footer className="fx-foot"><Trail p={p} />
        <div className="fx-act"><button className="btn sm" onClick={onView} title="Lihat detail"><Eye size={14} /> Detail</button>
          {canWrite && p.status === 'ordered' && <button className="btn sm primary" onClick={onReview}><ClipboardCheck size={14} /> Telaah</button>}
          {canWrite && p.status === 'verified' && (p.chemo_session_id ? <a className="btn sm" href="/farmasi#sitostatika">Racik di Sitostatika</a> : <button className="btn sm primary" onClick={onDispense}><HandHelping size={14} /> Serahkan</button>)}</div>
      </footer>
    </article>);
}

function ReviewModal({ rev, setRev, busy, onVerify, onReject }) {
  const { p, checks, note } = rev;
  const n = CHECKS.filter(([k]) => checks[k]).length, all = n === CHECKS.length;
  const hits = useMemo(() => p.items.filter(i => allergyHit(i, p.allergies || [])), [p]);
  const setC = (k, v) => setRev(r => ({ ...r, checks: { ...r.checks, [k]: v } }));
  const addReason = t => setRev(r => ({ ...r, note: r.note.includes(t) ? r.note : (r.note ? `${r.note.trim()}; ` : '') + t }));
  return (
    <Modal wide title={`Telaah resep ${p.number}`} onClose={() => setRev(null)} footer={<>
      <button className="btn danger" disabled={busy || !note.trim()} title={note.trim() ? '' : 'Tuliskan alasan terlebih dahulu'} onClick={onReject}><Undo2 size={15} /> Kembalikan ke dokter</button>
      <button className="btn primary" disabled={busy || !all} onClick={onVerify}><ShieldCheck size={15} /> Verifikasi{!all && ` (${n}/3)`}</button></>}>
      <div className="fx-rev">
        <section className="fx-rev-rx"><Patient p={p} />
          {p.cito && <p className="nc-callout danger"><Zap size={15} /> Resep CITO — prioritaskan.</p>}
          {p.items.some(i => i.high_alert || i.narcotic) && <p className="nc-callout warn"><AlertTriangle size={15} /> Mengandung obat high alert/narkotika — lakukan double check.</p>}
          {hits.length > 0 && <p className="nc-callout danger"><AlertTriangle size={15} /> {hits.length} obat kemungkinan bersinggungan dengan alergi pasien.</p>}
          <RxBody p={p} warn /></section>
        <section className="fx-rev-ck">
          <div className="fx-ck-h"><b>Telaah resep</b><small className="muted">Permenkes 72/2016</small>
            <button className="btn sm" onClick={() => CHECKS.forEach(([k]) => setC(k, !all))}>{all ? 'Batalkan semua' : 'Centang semua'}</button></div>
          <div className="fx-prog"><i style={{ width: `${(n / 3) * 100}%` }} /></div>
          {CHECKS.map(([k, l, d]) => <label key={k} className={`fx-ck ${checks[k] ? 'on' : ''}`}><input type="checkbox" checked={!!checks[k]} onChange={e => setC(k, e.target.checked)} />
            <span><b>{l}</b><small>{d}</small></span>{checks[k] && <CheckCircle2 size={18} />}</label>)}
          <label className="fx-lbl">Catatan / konfirmasi ke dokter<textarea rows={3} value={note} placeholder="Opsional saat verifikasi; wajib bila resep dikembalikan" onChange={e => setRev(r => ({ ...r, note: e.target.value }))} /></label>
          <div className="fx-reasons"><small className="muted">Alasan cepat bila dikembalikan:</small>{REASONS.map(t => <button key={t} type="button" className={`fx-chip btnish ${note.includes(t) ? 'on' : ''}`} onClick={() => addReason(t)}>{t}</button>)}</div>
        </section>
      </div>
    </Modal>);
}

function DispenseModal({ d, setD, busy, onOk }) {
  const { p, checks, note } = d;
  const ok = checks.id && checks.pio;
  const setC = (k, v) => setD(x => ({ ...x, checks: { ...x.checks, [k]: v } }));
  const setQ = (id, v) => setD(x => ({ ...x, served: { ...x.served, [id]: v } }));
  const toRoom = ward(p);
  return (
    <Modal wide title={`Serahkan obat ${p.number}`} onClose={() => setD(null)} footer={<button className="btn primary" disabled={busy || !ok} onClick={onOk}><HandHelping size={15} /> {toRoom ? 'Serahkan ke ruangan' : 'Serahkan obat'}</button>}>
      <Patient p={p} />
      {toRoom && <p className="nc-callout info"><HandHelping size={15} /> Obat {unitOf(p)}: setelah diserahkan, perawat ruangan mengonfirmasi jumlah yang diterima (serah-terima) sebelum obat diberikan.</p>}
      <ol className="fx-items im-serve">{p.items.map(i => <li key={i.id}>
        <div className="fx-it-n">{i.high_alert && <span className="ha">HA</span>}{i.narcotic && <span className="ha nk">N</span>}<b>{i.name}</b><small className="muted"> · {i.signa || '-'}</small></div>
        <label className="im-serve-q"><small>Order {Number(i.qty)} {i.unit} · dilayani</small><input inputMode="decimal" value={d.served[i.id] ?? ''} onChange={e => setQ(i.id, e.target.value)} aria-label={`Jumlah dilayani ${i.name}`} /></label>
      </li>)}</ol>
      <label className={`fx-ck ${checks.id ? 'on' : ''}`}><input type="checkbox" checked={!!checks.id} onChange={e => setC('id', e.target.checked)} /><span><b>Identitas dicek ulang</b><small>Minimal 2 identitas: nama lengkap dan tanggal lahir / No. RM</small></span>{checks.id && <CheckCircle2 size={18} />}</label>
      <label className={`fx-ck ${checks.pio ? 'on' : ''}`}><input type="checkbox" checked={!!checks.pio} onChange={e => setC('pio', e.target.checked)} /><span><b>Edukasi / PIO diberikan</b><small>Cara & waktu pakai, dosis, efek samping, penyimpanan — tercatat di Obat & Farmasi Klinik</small></span>{checks.pio && <CheckCircle2 size={18} />}</label>
      {checks.pio && <div className="im-form">
        <label className="fx-lbl">PIO kepada<select value={d.recipient} onChange={e => setD(x => ({ ...x, recipient: e.target.value }))}><option value="pasien">Pasien</option><option value="keluarga">Keluarga</option><option value="pendamping">Pendamping / perawat</option></select></label>
        <label className="fx-lbl">Hasil teach-back<select value={d.teach_back} onChange={e => setD(x => ({ ...x, teach_back: e.target.value }))}><option value="berhasil">Berhasil</option><option value="sebagian">Sebagian</option><option value="gagal">Belum paham</option><option value="tidak_dilakukan">Tidak dilakukan</option></select></label></div>}
      <label className="fx-lbl">Catatan penyerahan<input value={note} placeholder="Opsional, mis. diterima keluarga (anak)" onChange={e => setD(x => ({ ...x, note: e.target.value }))} /></label>
    </Modal>);
}
