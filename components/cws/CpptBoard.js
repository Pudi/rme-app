'use client';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { BadgeCheck, Clock3, Copy, Eye, FilePen, Hourglass, Maximize2, Printer, ShieldCheck, X } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal } from '../ui';
import { rm7 } from '@/lib/mrn';
import { PLAN_LABEL, planTypeText } from './plan-types';
import { FORMAT_LABELS, FORMAT_TITLES } from './EhrSbarAdime';
import { PhoneCall } from 'lucide-react';

/* Papan CPPT (v0.46.4) — kartu per catatan bertanda tangan, warna bingkai = profesi penulis.
   Tab Aktif (kunjungan ini) & History (kunjungan lalu). Validasi opsional oleh dokter/PPA lain (bukan penulis):
   kartu "Menunggu validasi" ditandai jelas, yang sudah divalidasi menampilkan nama, profesi & waktu validator. */
export const PROF = {
  dokter: { label: 'Dokter', test: g => /^(DOKTER|PPDS|DPJP)/.test(g) },
  perawat: { label: 'Perawat / Bidan', test: g => /^(PERAWAT|BIDAN|NERS)/.test(g) },
  farmasi: { label: 'Farmasi', test: g => /APOTEKER|FARMASI|TTK/.test(g) },
  gizi: { label: 'Ahli Gizi', test: g => /GIZI|DIETISIEN/.test(g) },
  lain: { label: 'PPA lain', test: () => true },
};
export const profOf = n => Object.keys(PROF).find(k => PROF[k].test(String(n.author_group || '').toUpperCase()));
const TYPE = { CPPT: 'CPPT', ASSESSMENT: 'Pengkajian awal', RESUME: 'Resume', HANDOVER: 'Serah terima' };
const L = n => FORMAT_LABELS[n.note_format] || FORMAT_LABELS.SOAP;
const typeOf = n => (n.note_format === 'SBAR' ? `SBAR · ${n.extra?.mode === 'report' ? `Lapor DPJP${n.extra?.channel === 'telepon' ? ' (telepon)' : ''}` : 'Serah terima'}` : n.note_format === 'ADIME' ? 'ADIME · Asuhan gizi' : n.note_format === 'SIMKEP' ? 'SIMKEP · Asuhan keperawatan' : TYPE[n.note_type] || n.note_type);
/* Instruksi lisan/telepon (TBAK) wajib diverifikasi DPJP ≤ 24 jam */
const tbakDue = n => { if (!n.extra?.tbak || n.dpjp_verified_at || n.status !== 'signed') return null; const h = 24 - (Date.now() - new Date(n.signed_at || n.created_at)) / 36e5; return h; };
const dayKey = t => (t ? new Date(t).toLocaleDateString('sv-SE') : '');
const longDate = t => new Date(t).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const hhmm = t => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
const initials = s => String(s || '?').replace(/[^A-Za-z ]/g, ' ').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();

function Soap({ n, clamp }) {
  const lb = L(n), tt = FORMAT_TITLES[n.note_format];
  return <div className={`cp-soap${clamp ? ' clamp' : ''}${n.note_format && n.note_format !== 'SOAP' ? ` f-${n.note_format.toLowerCase()}` : ''}`}>
    {n.note_format === 'SBAR' && (n.extra?.to || n.extra?.to_ward) && <div className="cp-k k-meta"><b>{n.extra?.mode === 'report' ? 'Kepada' : 'Diterima'}</b><p>{[n.extra.to, n.extra.to_ward].filter(Boolean).join(' · ')}</p></div>}
    {['s', 'o', 'a', 'p'].map(k => n[k] ? <div key={k} className={`cp-k k-${k}`}><b title={tt?.[k]}>{lb[k]}</b><p>{n[k]}</p></div> : null)}
    {n.plan_types?.length > 0 && <div className="cp-k k-pt"><b>Jenis P</b><p className="pt-tags">{n.plan_types.map(k => <span key={k} className={`pt-tag t-${k}`}>{PLAN_LABEL[k] || k}</span>)}</p></div>}
    {n.instruction && <div className={`cp-k k-i${n.extra?.tbak ? ' tbak' : ''}`}><b>{n.extra?.tbak ? 'TBAK' : 'Advice'}</b><p>{n.instruction}{n.extra?.tbak && <small className="cp-rb">{n.extra.readback ? '✓ Dibacakan ulang & dikonfirmasi pemberi instruksi' : 'Belum dikonfirmasi read-back'}</small>}</p></div>}
    {n.amend_reason && <p className="muted small">Alasan addendum: {n.amend_reason}</p>}
  </div>;
}

export function CpptBoard({ d, id, reload, toast, can, history: histProp, onCopy, initialTab = 'aktif', embedded }) {
  const [tab, setTab] = useState(initialTab);
  const [own, setOwn] = useState(null); // riwayat dimuat sendiri bila tidak diberikan induk
  const history = histProp || own;
  useEffect(() => { if (histProp || own || tab !== 'history') return; api(`/api/cws/encounters/${id}/history`, 'GET', undefined, { background: true }).then(setOwn).catch(() => setOwn({ notes: [] })); }, [histProp, own, tab, id]);
  const [grp, setGrp] = useState('');
  const [day, setDay] = useState('');
  const [mode, setMode] = useState('list');
  const [onlyPending, setOnlyPending] = useState(false);
  const [view, setView] = useState(null); // { n, full }
  const [printing, setPrinting] = useState(null);
  const [busy, setBusy] = useState(null);
  const [amend, setAmend] = useState(null);
  const meId = d.me?.id;
  const aktif = d.notes.filter(n => n.status !== 'draft');
  const hist = (history?.notes || []).filter(n => n.encounter_id !== id);
  const src = tab === 'aktif' ? aktif : hist;
  const canValidate = n => tab === 'aktif' && can.cppt && n.status === 'signed' && !n.dpjp_verified_at && n.author_id !== meId && (!n.extra?.tbak || d.me?.kind === 'doctor');
  const pending = aktif.filter(n => n.status === 'signed' && !n.dpjp_verified_at).length;
  const days = useMemo(() => [...new Set(src.map(n => dayKey(n.signed_at || n.created_at)))], [src]);
  const list = src.filter(n => (!grp || profOf(n) === grp) && (!day || dayKey(n.signed_at || n.created_at) === day) && (!onlyPending || (n.status === 'signed' && !n.dpjp_verified_at)));
  // nomor urut kronologis per tab (#1 = catatan pertama)
  const numOf = useMemo(() => { const ord = [...src].sort((a, b) => new Date(a.signed_at || a.created_at) - new Date(b.signed_at || b.created_at)); return Object.fromEntries(ord.map((n, i) => [n.id, i + 1])); }, [src]);

  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done);
    const t1 = setTimeout(() => window.print(), 150); const t2 = setTimeout(done, 120000);
    return () => { window.removeEventListener('afterprint', done); clearTimeout(t1); clearTimeout(t2); };
  }, [printing]);

  async function validate(n) {
    if (!confirm(`Validasi CPPT #${numOf[n.id]} oleh ${n.author_name}? Validasi tercatat atas nama Anda.`)) return;
    setBusy(n.id);
    try { await api(`/api/cws/notes/${n.id}`, 'POST', { action: 'verify' }); toast('CPPT divalidasi', `CPPT #${numOf[n.id]} · ${n.author_name}`); reload(); }
    catch (e) { toast('Gagal validasi', e.message, 'danger'); } finally { setBusy(null); }
  }

  async function saveAmend() {
    try { await api(`/api/cws/notes/${amend.id}`, 'POST', { action: 'amend', ...amend }); toast('Addendum tersimpan'); setAmend(null); reload(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const Card = ({ n }) => {
    const k = profOf(n); const ok = !!n.dpjp_verified_at; const at = n.signed_at || n.created_at;
    const stale = n.status === 'amended';
    return (
      <article className={`cp-card p-${k}${ok ? ' ok' : ''}${stale ? ' stale' : ''}`}>
        <header>
          <span className="cp-no">{numOf[n.id]}</span>
          <div className="cp-t">
            <div className="cp-t1"><b>CPPT #{numOf[n.id]}</b><span className={`cp-type${n.note_format && n.note_format !== 'SOAP' ? ` t-${n.note_format.toLowerCase()}` : ''}`}>{typeOf(n)}</span>
              {tbakDue(n) != null && <span className={`cp-tag ${tbakDue(n) < 0 ? 'bad' : 'warn'}`} title="Instruksi lisan/telepon wajib diverifikasi DPJP dalam 1×24 jam"><PhoneCall size={11} /> {tbakDue(n) < 0 ? `Verifikasi DPJP lewat ${Math.ceil(-tbakDue(n))} j` : `Verifikasi DPJP sisa ${Math.ceil(tbakDue(n))} j`}</span>}
              {n.version > 1 && <span className="cp-tag warn">Addendum v{n.version}</span>}{stale && <span className="cp-tag">Digantikan</span>}
              {n.ai_assisted && <span className="cp-tag" title="Dibantu AI, ditinjau penulis">AI</span>}
              {tab === 'history' && n.encounter_number && <span className="cp-tag">{n.encounter_number}{n.clinic ? ` · ${n.clinic}` : ''}</span>}</div>
            <div className="cp-t2"><span className="cp-who">{n.author_name}</span> · {n.author_group_name || n.profession || n.author_group}</div>
          </div>
          <div className="cp-acts">
            {onCopy && <button className="cp-b copy" onClick={() => onCopy(n)} title="Salin ke SOAP"><Copy size={14} /><span>Copy</span></button>}
            <button className="cp-b view" onClick={() => setView({ n })} title="Lihat"><Eye size={14} /><span>View</span></button>
            <button className="cp-b" onClick={() => setView({ n, full: true })} title="Layar penuh"><Maximize2 size={14} /><span>Fullscreen</span></button>
            <button className="cp-b print" onClick={() => setPrinting([n])} title="Cetak"><Printer size={14} /><span>Print</span></button>
          </div>
        </header>
        <div className="cp-info">
          <div><small>Penulis</small><span className="cp-u"><i className={`cp-av p-${k}`}>{initials(n.author_name)}</i><b>{n.author_name}</b></span></div>
          <div><small>Profesi</small><b>{n.author_group_name || PROF[k].label}</b></div>
          <div><small>Tanggal buat</small><b>{longDate(at)}</b><span className="mono">{hhmm(at)}</span></div>
          <div className={`cp-val${ok ? ' ok' : ''}`}><small>Validasi</small>
            {ok ? <><b><BadgeCheck size={14} /> {n.verified_by_name}</b><span>{n.verified_by_group_name ? `${n.verified_by_group_name} · ` : ''}{fmtTime(n.dpjp_verified_at)}</span></>
              : n.status === 'signed' ? <b className="wait"><Hourglass size={13} /> Menunggu validasi</b> : <span className="muted">—</span>}</div>
        </div>
        <Soap n={n} clamp />
        {(canValidate(n) || (tab === 'aktif' && can.cppt && n.status === 'signed' && n.author_id === meId)) && <footer>
          {canValidate(n) ? <span className="muted small">Validasi bersifat opsional oleh dokter/PPA lain.</span> : <span className="muted small">Koreksi catatan Anda melalui addendum.</span>}
          {n.author_id === meId && <button className="btn sm" onClick={() => setAmend({ ...n, reason: '' })}><FilePen size={14} /> Addendum</button>}
          {canValidate(n) && <button className="btn sm cp-validate" disabled={busy === n.id} onClick={() => validate(n)}><ShieldCheck size={14} /> Validasi</button>}</footer>}
      </article>);
  };

  const groups = mode === 'group' ? Object.keys(PROF).map(k => [k, list.filter(n => profOf(n) === k)]).filter(([, l]) => l.length) : [['', list]];
  return (
    <section className={`cp${embedded ? ' embedded' : ''}`}>
      <div className="cp-head">
        <h3>CPPT</h3>
        <div className="seg cp-tabs">
          <button className={tab === 'aktif' ? 'on' : ''} onClick={() => { setTab('aktif'); setDay(''); }}>Aktif <em>{aktif.length}</em></button>
          <button className={tab === 'history' ? 'on' : ''} onClick={() => { setTab('history'); setDay(''); setOnlyPending(false); }}>History <em>{history ? hist.length : '…'}</em></button>
        </div>
        <button className="btn sm cp-printall" disabled={!list.length} onClick={() => setPrinting(list)}><Printer size={15} /> Print</button>
      </div>
      <div className="cp-filter">
        <label>Grup<select value={grp} onChange={e => setGrp(e.target.value)}><option value="">Semua</option>{Object.entries(PROF).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
        <label>Tanggal buat<select value={day} onChange={e => setDay(e.target.value)}><option value="">Semua tanggal</option>{days.map(x => <option key={x} value={x}>{longDate(x)}</option>)}</select></label>
        <div className="cp-f"><small>Tampilan</small><div className="seg"><button className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')}>Daftar</button><button className={mode === 'group' ? 'on' : ''} onClick={() => setMode('group')}>Per grup</button></div></div>
        {tab === 'aktif' && <button className={`cp-pend${onlyPending ? ' on' : ''}`} onClick={() => setOnlyPending(v => !v)} aria-pressed={onlyPending}><Clock3 size={14} /> Menunggu validasi <em>{pending}</em></button>}
      </div>
      {groups.map(([k, l]) => <div key={k || 'all'} className="cp-group">
        {k && <h4 className={`cp-gh p-${k}`}><i />{PROF[k].label} <small>{l.length}</small></h4>}
        <div className="cp-list">{l.map(n => <Card key={n.id} n={n} />)}</div>
      </div>)}
      {!list.length && <p className="cp-empty">{tab === 'history' && !history ? 'Memuat riwayat…' : src.length ? 'Tidak ada CPPT yang cocok dengan filter.' : tab === 'aktif' ? 'Belum ada CPPT bertanda tangan pada kunjungan ini.' : 'Belum ada CPPT di kunjungan sebelumnya.'}</p>}

      {view && <Modal title={`CPPT #${numOf[view.n.id]} · ${view.n.author_name}`} wide onClose={() => setView(null)} footer={<>
        {onCopy && <button className="btn" onClick={() => { onCopy(view.n); setView(null); }}><Copy size={15} /> Salin ke SOAP</button>}
        <button className="btn" onClick={() => setPrinting([view.n])}><Printer size={15} /> Print</button>
        {canValidate(view.n) && <button className="btn primary" onClick={() => { validate(view.n); setView(null); }}><ShieldCheck size={15} /> Validasi</button>}
        <button className="btn" onClick={() => setView(null)}><X size={15} /> Tutup</button></>}>
        <div className={view.full ? 'cp-full' : ''}>
          <p className="muted small">{view.n.author_group_name || view.n.profession} · {typeOf(view.n)} · {fmtTime(view.n.signed_at || view.n.created_at)}
            {view.n.dpjp_verified_at ? ` · Divalidasi ${view.n.verified_by_name} (${fmtTime(view.n.dpjp_verified_at)})` : ' · Belum divalidasi'}</p>
          <Soap n={view.n} />
        </div>
      </Modal>}
      {amend && <Modal title={`Addendum CPPT #${numOf[amend.id]}`} wide onClose={() => setAmend(null)} footer={<><button className="btn" onClick={() => setAmend(null)}>Batal</button><button className="btn primary" disabled={!amend.reason?.trim()} onClick={saveAmend}>Simpan addendum</button></>}>
        <div className="soap-form">{['s', 'o', 'a', 'p'].map(k => <label key={k}><b>{L(amend)[k]}{FORMAT_TITLES[amend.note_format] ? ` · ${FORMAT_TITLES[amend.note_format][k]}` : ''}</b><textarea rows={3} value={amend[k]} onChange={e => setAmend(x => ({ ...x, [k]: e.target.value }))} /></label>)}
          <label className="span2">Alasan addendum (wajib)<input value={amend.reason} onChange={e => setAmend(x => ({ ...x, reason: e.target.value }))} /></label></div>
      </Modal>}
      {view?.full && <style>{'.modal.xl{max-width:min(1400px,100vw - 16px)!important;height:calc(100vh - 16px);max-height:none!important}'}</style>}
      {printing && createPortal(<section className="cp-print">
        <h1>Catatan Perkembangan Pasien Terintegrasi (CPPT)</h1>
        <p>{d.patient.name} • No. RM {rm7(d.patient.mrn) || '-'} • {d.encounter.clinic || ''} • dicetak {fmtTime(new Date())} • dokumen rahasia</p>
        <table><thead><tr><th>#</th><th>Tanggal/Jam</th><th>PPA</th><th>Catatan (SIMKEP / SOAP / SBAR / ADIME)</th><th>Validasi</th></tr></thead><tbody>
          {printing.map(n => <tr key={n.id}><td>{numOf[n.id]}</td><td>{fmtTime(n.signed_at || n.created_at)}</td><td>{n.author_name}<br />{n.author_group_name || n.profession}</td>
            <td>{n.note_format && n.note_format !== 'SOAP' && <div><b>{typeOf(n)}</b></div>}{['s', 'o', 'a', 'p'].map(k => n[k] ? <div key={k}><b>{L(n)[k]}:</b> {n[k]}</div> : null)}{n.plan_types?.length > 0 && <div><b>Jenis P:</b> {planTypeText(n.plan_types)}</div>}{n.instruction && <div><b>{n.extra?.tbak ? 'Instruksi lisan (TBAK)' : 'Advice'}:</b> {n.instruction}{n.extra?.readback ? ' — read-back dikonfirmasi' : ''}</div>}</td>
            <td>{n.dpjp_verified_at ? <>{n.verified_by_name}<br />{fmtTime(n.dpjp_verified_at)}</> : '-'}</td></tr>)}</tbody></table>
      </section>, document.body)}
    </section>);
}
export default CpptBoard;
