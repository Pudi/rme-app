'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, CalendarRange, RefreshCw, ChevronRight, ArrowLeft, Shuffle, Dice5, Lock, FileCheck2, RotateCcw, Ban, Users, ShieldCheck, Sigma, History, CheckCheck, Search, Replace, Layers, Info, PlayCircle, BadgeCheck, Hash } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast, Modal } from '@/components/ui';
import { Skel, Empty, Ring, fmtD, fmtDT } from '../common';
import { TYPE, TypeTag, SessionBadge, ScoreBar, fmtPct, pctOf } from './common';
import Evaluate from './Evaluate';

const SEG = [['', 'Semua'], ['IGD', 'IGD'], ['RJ', 'Rawat Jalan'], ['RI', 'Rawat Inap']];
const ACTION_LABEL = {
  SESSION_CREATE: 'Sesi dibuat', POPULATION_REFRESH: 'Populasi diperbarui', SAMPLING_RUN: 'Sampling dijalankan', SAMPLE_LOCK: 'Daftar sampel dikunci', SAMPLE_REPLACE: 'Sampel diganti dari cadangan',
  RESULT_VALIDATE: 'Indikator divalidasi', RESULT_OVERRIDE: 'Hasil mesin dikoreksi', BULK_CONFIRM: 'Konfirmasi massal (aturan deterministik)', AUTO_RERUN: 'Evaluasi otomatis diulang',
  FINALIZE: 'Hasil difinalisasi', REOPEN: 'Dibuka kembali', CANCEL: 'Sesi dibatalkan', SAMPLE_VIEW: 'Berkas dibuka',
};

export default function Sessions({ nav, go }) {
  if (nav.smp) return <Evaluate id={nav.smp} go={go} back={() => go({ smp: null })} />;
  if (nav.s) return <SessionView id={nav.s} go={go} />;
  return <SessionList go={go} nav={nav} />;
}

function SessionList({ go, nav }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [period, setPeriod] = useState(nav.period || '');
  const [type, setType] = useState('');
  const [qq, setQ] = useState('');
  const [modal, setModal] = useState(null);
  const load = useCallback(async () => {
    try {
      const x = await api(`/api/mpp/sak?${new URLSearchParams({ view: 'sessions', period_id: period, type })}`);
      setD(x);
      if (!period && x.periods[0]) setPeriod(String(x.periods[0].id));
    } catch (e) { toast('Gagal memuat sesi', e.message, 'danger'); }
  }, [period, type, toast]);
  useEffect(() => { load(); }, [load]);
  const list = useMemo(() => (d?.sessions || []).filter(s => !qq || s.unit_name.toLowerCase().includes(qq.toLowerCase())), [d, qq]);
  const counts = useMemo(() => (d?.sessions || []).reduce((m, s) => ((m[s.status] = (m[s.status] || 0) + 1), m), {}), [d]);
  if (!d) return <Skel n={5} h={80} />;
  const me = d.me;
  const cur = d.periods.find(p => String(p.id) === String(period));
  return (
    <div className="sa-sess">
      <div className="sa-toolbar card">
        <label className="sa-period"><span>Periode</span>
          <select className="field" value={period} onChange={e => setPeriod(e.target.value)} aria-label="Periode">
            {!d.periods.length && <option value="">Belum ada periode</option>}
            {d.periods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
        <div className="seg sa-seg" role="tablist" aria-label="Jenis layanan">{SEG.map(([v, l]) => <button key={v} role="tab" aria-selected={type === v} className={type === v ? 'on' : ''} onClick={() => setType(v)}>{l}</button>)}</div>
        <label className="field kp-search sa-search"><Search size={16} aria-hidden="true" /><input type="search" value={qq} onChange={e => setQ(e.target.value)} placeholder="Cari unit…" aria-label="Cari unit" /></label>
        {me.audit && <div className="sa-tool-r">
          <button className="btn" onClick={() => setModal('period')}><CalendarRange size={15} /> <span className="hide-sm">Periode baru</span></button>
          <button className="btn primary" onClick={() => setModal('session')} disabled={!d.periods.length}><Plus size={15} /> Buat sesi</button>
        </div>}
      </div>
      {cur && <div className="sa-strip">
        <span><CalendarRange size={15} aria-hidden="true" /> <b>{cur.name}</b> · {fmtD(cur.start_date)} – {fmtD(cur.end_date)}</span>
        {['DRAFT', 'SAMPLED', 'IN_REVIEW', 'FINAL'].map(k => <span key={k} className="sa-strip-k"><SessionBadge s={k} /> <b>{counts[k] || 0}</b></span>)}
      </div>}
      {!d.periods.length ? (
        <section className="card"><Empty icon={CalendarRange} title="Belum ada periode evaluasi">{me.audit ? 'Buat periode (bulanan/triwulan) terlebih dahulu.' : 'Auditor SAK belum membuat periode evaluasi.'}
          {me.audit && <span className="sa-empty-act"><button className="btn primary" onClick={() => setModal('period')}><CalendarRange size={15} /> Buat periode</button></span>}</Empty></section>
      ) : list.length ? (
        <div className="sa-cards">
          {list.map((s, i) => {
            const prog = pctOf(s.progress?.done, s.progress?.total); const sc = pctOf(s.progress?.num, s.progress?.den);
            return (
              <button key={s.id} className="card sa-scard" style={{ '--i': Math.min(i, 14) }} onClick={() => go({ s: s.id })}>
                <span className="sa-scard-h"><TypeTag t={s.service_type} /><SessionBadge s={s.status} /></span>
                <b className="sa-scard-t">{s.unit_name}</b>
                <span className="sa-scard-n"><span><b>{s.population_n ?? 0}</b><small>populasi</small></span><span><b>{s.sample_n ?? '—'}</b><small>sampel</small></span><span><b>{s.progress?.review || 0}</b><small>perlu review</small></span></span>
                <span className="sa-prog lg" aria-label={`Progres validasi ${fmtPct(prog)}`}><i style={{ '--w': `${prog || 0}%` }} /></span>
                <span className="sa-scard-f"><small>Validasi {fmtPct(prog)}</small><ScoreBar pct={sc} /></span>
              </button>
            );
          })}
        </div>
      ) : <section className="card"><Empty icon={Layers} title={qq ? 'Tidak ada unit yang cocok' : 'Belum ada sesi pada periode ini'}>{me.audit && !qq ? 'Klik "Buat sesi" — Anda dapat memilih semua unit sekaligus; populasi dihitung otomatis.' : null}</Empty></section>}
      {modal === 'period' && <PeriodModal onClose={() => setModal(null)} onDone={id => { setModal(null); setPeriod(String(id)); load(); }} />}
      {modal === 'session' && <CreateModal periods={d.periods} period={period} units={d.units} existing={d.sessions} onClose={() => setModal(null)} onDone={() => { setModal(null); load(); }} />}
    </div>
  );
}

function PeriodModal({ onClose, onDone }) {
  const toast = useToast();
  const y = new Date().getFullYear(); const m = new Date().getMonth();
  const q = Math.floor(m / 3);
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const presets = [
    [`Triwulan ${['I', 'II', 'III', 'IV'][q]} ${y}`, iso(new Date(y, q * 3, 1)), iso(new Date(y, q * 3 + 3, 0))],
    [`${new Date(y, m, 1).toLocaleDateString('id-ID', { month: 'long' })} ${y}`, iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))],
    [`${new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}`, iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))],
  ];
  const [f, setF] = useState({ name: presets[0][0], start_date: presets[0][1], end_date: presets[0][2] });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api('/api/mpp/sak', 'POST', { action: 'period_create', ...f }); toast('Periode dibuat', f.name, 'ok'); onDone(r.id); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Periode evaluasi baru" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={busy}>Simpan periode</button></>}>
      <div className="sa-presets">{presets.map(([n, s, e]) => <button key={n} className={`sa-chip${f.name === n ? ' on' : ''}`} onClick={() => setF({ name: n, start_date: s, end_date: e })}>{n}</button>)}</div>
      <div className="sa-form">
        <label>Nama periode<input className="field" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} maxLength={80} /></label>
        <div className="sa-2"><label>Mulai<input className="field" type="date" value={f.start_date} onChange={e => setF({ ...f, start_date: e.target.value })} /></label>
          <label>Akhir<input className="field" type="date" value={f.end_date} onChange={e => setF({ ...f, end_date: e.target.value })} /></label></div>
      </div>
    </Modal>
  );
}

function CreateModal({ periods, period, units, existing, onClose, onDone }) {
  const toast = useToast();
  const [pid, setPid] = useState(period || String(periods[0]?.id || ''));
  const taken = new Set(existing.filter(s => String(s.period_id) === String(pid)).map(s => s.unit_key));
  const avail = units.filter(u => u.enabled && !taken.has(u.key));
  const [sel, setSel] = useState(() => new Set(avail.map(u => u.key)));
  const [type, setType] = useState('');
  const [busy, setBusy] = useState(false);
  const shown = avail.filter(u => !type || u.type === type);
  const toggle = k => setSel(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const save = async () => {
    setBusy(true);
    try {
      const r = await api('/api/mpp/sak', 'POST', { action: 'session_create', period_id: pid, unit_keys: [...sel].filter(k => avail.some(u => u.key === k)) });
      toast('Sesi dibuat', `${r.made.length} sesi · populasi dihitung otomatis${r.skipped.length ? ` · ${r.skipped.length} dilewati (sudah ada)` : ''}`, 'ok'); onDone();
    } catch (e) { toast('Gagal membuat sesi', e.message, 'danger'); } finally { setBusy(false); }
  };
  return (
    <Modal wide title="Buat sesi evaluasi" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={busy || !sel.size}><PlayCircle size={15} /> Buat {sel.size} sesi</button></>}>
      <p className="muted small sa-lead">Satu sesi = satu unit × periode, memakai versi instrumen SAK yang berlaku. Populasi episode eligible dihitung otomatis dari Pendaftaran & Bed Management sesuai kriteria (IGD: kunjungan; Rawat Jalan: kunjungan poli; Rawat Inap: segmen rawat yang berakhir dalam periode).</p>
      <div className="sa-form"><label>Periode<select className="field" value={pid} onChange={e => setPid(e.target.value)}>{periods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div>
      <div className="sa-pick-h">
        <div className="seg sa-seg">{SEG.map(([v, l]) => <button key={v} className={type === v ? 'on' : ''} onClick={() => setType(v)}>{l}</button>)}</div>
        <span className="sa-pick-a"><button className="btn sm" onClick={() => setSel(new Set([...sel, ...shown.map(u => u.key)]))}>Pilih semua</button><button className="btn sm" onClick={() => setSel(new Set([...sel].filter(k => !shown.some(u => u.key === k))))}>Kosongkan</button></span>
      </div>
      {shown.length ? <div className="sa-picks">
        {shown.map(u => (
          <label key={u.key} className={`sa-pickc${sel.has(u.key) ? ' on' : ''}`}>
            <input type="checkbox" checked={sel.has(u.key)} onChange={() => toggle(u.key)} />
            <span><b>{u.name}</b><small><TypeTag t={u.type} />{u.sheet && <em>Instrumen: {u.sheet}</em>}</small></span>
          </label>
        ))}
      </div> : <p className="muted small">Semua unit aktif sudah memiliki sesi pada periode ini.</p>}
    </Modal>
  );
}

function SessionView({ id, go }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState('');
  const [method, setMethod] = useState('SRS');
  const [modal, setModal] = useState(null);
  const [filter, setFilter] = useState('all');
  const load = useCallback(async () => {
    try { setD(await api(`/api/mpp/sak?view=session&id=${id}`)); } catch (e) { toast('Gagal memuat sesi', e.message, 'danger'); go({ s: null }); }
  }, [id, toast, go]);
  useEffect(() => { load(); }, [load]);
  const act = async (action, extra = {}, msg) => {
    setBusy(action);
    try { const r = await api('/api/mpp/sak', 'POST', { action, id, ...extra }); if (msg) toast(msg[0], typeof msg[1] === 'function' ? msg[1](r) : msg[1], 'ok'); await load(); return r; }
    catch (e) { toast('Gagal', e.message, 'danger'); return null; } finally { setBusy(''); }
  };
  if (!d) return <Skel n={4} h={120} />;
  const s = d.session; const me = d.me;
  const active = d.samples.filter(x => x.status === 'ACTIVE'); const reserve = d.samples.filter(x => x.status === 'RESERVE'); const replaced = d.samples.filter(x => x.status === 'REPLACED');
  const total = active.reduce((t, x) => t + x.total, 0); const done = active.reduce((t, x) => t + x.done, 0);
  const num = active.reduce((t, x) => t + x.num, 0); const den = active.reduce((t, x) => t + x.den, 0);
  const prog = pctOf(done, total); const score = pctOf(num, den);
  const pending = total - done;
  const autoN = active.reduce((t, x) => t + x.auto_ya + x.auto_tidak, 0);
  const shown = active.filter(x => filter === 'all' || (filter === 'todo' ? x.done < x.total : filter === 'review' ? x.review > 0 : x.done === x.total));
  const preview = s.preview;
  const strata = Object.entries(s.strata || {});
  const isFinal = s.status === 'FINAL';
  return (
    <div className="sa-sv">
      <div className="sa-back"><button className="btn sm" onClick={() => go({ s: null })}><ArrowLeft size={15} /> Daftar sesi</button></div>
      <section className="card sa-svh">
        <div className="sa-svh-t">
          <span className="sa-svh-meta"><TypeTag t={s.service_type} /><SessionBadge s={s.status} /><span className="sa-pill">Instrumen v{d.instrument.version_no}</span></span>
          <h2>{s.unit_name}</h2>
          <p className="sa-svh-sub">{s.period_name} · {fmtD(s.start_date)} – {fmtD(s.end_date)}</p>
        </div>
        <div className="sa-svh-ring"><Ring pct={score || 0} size={92} stroke={9} tone="brand" label={`Skor ${fmtPct(score)}`}><b>{score == null ? '—' : `${Math.round(score)}%`}</b><small>{isFinal ? 'final' : 'sementara'}</small></Ring></div>
        <div className="sa-svh-stats">
          <span><b>{s.population_n ?? 0}</b><small>Populasi N</small></span>
          <span><b>{s.sample_n ?? '—'}</b><small>Sampel n</small></span>
          <span><b>{fmtPct(prog)}</b><small>Tervalidasi</small></span>
          <span><b>{num}/{den}</b><small>Ya / dinilai</small></span>
        </div>
        <div className="sa-svh-act">
          {me.audit && !isFinal && s.sampled_at && autoN > 0 && <button className="btn" onClick={() => act('bulk', { session_id: id }, ['Konfirmasi massal', r => `${r.confirmed} indikator otomatis dikonfirmasi`])} disabled={!!busy} title="Hanya indikator mode Otomatis dengan hasil deterministik"><CheckCheck size={15} /> Konfirmasi otomatis</button>}
          {me.audit && !isFinal && s.sampled_at && <button className="btn primary" disabled={!!busy || pending > 0} onClick={() => setModal('finalize')} title={pending ? `${pending} indikator belum divalidasi` : 'Kunci hasil & buat snapshot'}><Lock size={15} /> Finalisasi</button>}
          {me.approve && isFinal && <button className="btn" onClick={() => setModal('reopen')}><RotateCcw size={15} /> Buka kembali</button>}
          {me.audit && !isFinal && <button className="btn sa-danger-t" onClick={() => setModal('cancel')} aria-label="Batalkan sesi"><Ban size={15} /></button>}
        </div>
      </section>

      {!s.sampled_at ? (
        <section className="card mp-card sa-setup">
          <header className="mp-card-h"><h3><Dice5 size={17} aria-hidden="true" /> Setup sampling dinamis</h3><small className="muted">Populasi diambil {fmtDT(s.population_at)}</small></header>
          <div className="sa-setup-g">
            <div className="sa-formula">
              <span className="sa-fbig"><b>{preview.N}</b><small>Populasi eligible (N)</small></span>
              <ChevronRight size={20} aria-hidden="true" className="muted" />
              <span className="sa-fbig accent"><b>{preview.n}</b><small>Sampel (n){preview.census ? ' · sensus' : ''}</small></span>
              <code className="sa-code">n₀ = Z²·p(1−p)/e² = {preview.n0}<br />n = n₀ / (1 + (n₀−1)/N) → dibulatkan ke atas</code>
              <p className="muted small">Z {s.sampling_cfg.z} ({Math.round(s.sampling_cfg.confidence * 100)}%), p {s.sampling_cfg.p}, margin of error ±{Math.round(s.sampling_cfg.e * 100)}% · cadangan {Math.round(s.sampling_cfg.reserve_pct * 100)}%.
                {!s.sampling_cfg.approved && <> <b className="t-warn">Parameter usulan — belum disahkan.</b></>}</p>
            </div>
            <div className="sa-strata">
              <b><Layers size={15} aria-hidden="true" /> Strata populasi</b>
              {strata.length ? strata.map(([k, v]) => <span key={k} className="sa-stratum"><span>{k}</span><i style={{ '--w': `${(v / preview.N) * 100}%` }} /><b>{v}</b></span>) : <p className="muted small">—</p>}
              <p className="muted small">Kriteria: {s.criteria?.label || s.criteria?.date_basis} {s.criteria?.version && <>· {s.criteria.version}</>}</p>
            </div>
          </div>
          {me.audit && <div className="sa-setup-a">
            {preview.N > 0 ? <>
              <div className="seg sa-seg" role="radiogroup" aria-label="Metode sampling">
                <button role="radio" aria-checked={method === 'SRS'} className={method === 'SRS' ? 'on' : ''} onClick={() => setMethod('SRS')}><Shuffle size={14} /> Acak sederhana</button>
                <button role="radio" aria-checked={method === 'STRATIFIED'} className={method === 'STRATIFIED' ? 'on' : ''} onClick={() => setMethod('STRATIFIED')} disabled={strata.length < 2}><Layers size={14} /> Acak berstrata</button>
              </div>
              <button className="btn" onClick={() => act('population_refresh', {}, ['Populasi diperbarui', r => `N = ${r.N}`])} disabled={!!busy}><RefreshCw size={15} className={busy === 'population_refresh' ? 'spin' : ''} /> Hitung ulang populasi</button>
              <button className="btn primary" onClick={() => act('sampling', { method }, ['Sampling selesai', r => `${r.n} sampel (${r.method}) + ${r.reserve} cadangan · evaluasi otomatis berjalan`])} disabled={!!busy}><Dice5 size={15} /> {busy === 'sampling' ? 'Memilih & mengevaluasi…' : 'Jalankan sampling'}</button>
            </> : <p className="sa-note warn"><Info size={15} /> Tidak ada populasi episode eligible pada unit dan periode ini — sampling tidak dapat dilakukan (UAT-02). Periksa kriteria atau hitung ulang populasi.
              <button className="btn sm" onClick={() => act('population_refresh', {}, ['Populasi diperbarui', r => `N = ${r.N}`])} disabled={!!busy}><RefreshCw size={14} /> Hitung ulang</button></p>}
          </div>}
        </section>
      ) : (
        <div className="mp-grid">
          <section className="card mp-card mp-span2">
            <header className="mp-card-h"><h3><FileCheck2 size={17} aria-hidden="true" /> Berkas sampel ({active.length})</h3>
              <div className="seg sa-seg sm">{[['all', 'Semua'], ['todo', 'Belum selesai'], ['review', 'Perlu review'], ['done', 'Selesai']].map(([k, l]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>)}</div>
            </header>
            {!d.identity && <p className="sa-note"><ShieldCheck size={15} /> Identitas pasien disamarkan sesuai peran Anda (BR-016).</p>}
            <div className="sa-samples">
              {shown.map(x => {
                const p = pctOf(x.done, x.total); const sc = pctOf(x.num, x.den);
                return (
                  <button key={x.id} className={`sa-smp${x.done === x.total ? ' done' : ''}`} onClick={() => go({ smp: x.id })}>
                    <span className="sa-smp-no">#{x.order_no}</span>
                    <span className="sa-smp-t"><b>{x.full_name}</b><small>{x.mrn} · {x.encounter_number}{x.stratum ? ` · ${x.stratum}` : ''}</small></span>
                    <span className="sa-smp-m">
                      {x.review > 0 && <span className="sa-m m-rev">{x.review} review</span>}
                      {x.nodata > 0 && <span className="sa-m m-nodata">{x.nodata} no data</span>}
                    </span>
                    <span className="sa-smp-p"><span className="sa-prog" aria-label={`Progres ${fmtPct(p)}`}><i style={{ '--w': `${p || 0}%` }} /></span><small>{x.done}/{x.total}{sc != null ? ` · ${Math.round(sc)}%` : ''}</small></span>
                    <ChevronRight size={16} aria-hidden="true" className="muted" />
                  </button>
                );
              })}
              {!shown.length && <p className="muted small">Tidak ada berkas pada filter ini.</p>}
            </div>
          </section>
          <section className="card mp-card">
            <header className="mp-card-h"><h3><Sigma size={17} aria-hidden="true" /> Skor domain</h3></header>
            <ul className="sa-domains">{d.domains.map(x => <li key={x.code}><span className="sa-dcode">{x.code}</span><span className="sa-dname">{x.name}<small>{x.num}/{x.den} · {x.done}/{x.total} tervalidasi</small></span><ScoreBar pct={pctOf(x.num, x.den)} /></li>)}</ul>
            <p className="muted small sa-formula-t">Skor = Σ YA ÷ Σ(indikator applicable × sampel) × 100. Perlu Review & Tidak Ada Data belum dihitung sebagai 0.</p>
            <div className="sa-sampling-info">
              <b><Hash size={14} aria-hidden="true" /> Jejak sampling</b>
              <span>Metode <b>{s.method === 'SRS' ? 'Acak sederhana' : s.method === 'STRATIFIED' ? `Berstrata (${s.strata_key})` : 'Sensus'}</b> · n₀ {s.n0}</span>
              <span>Seed <code>{s.seed?.slice(0, 12)}…</code> · {s.algorithm_version}</span>
              <span>Cadangan tersisa <b>{reserve.length}</b>{replaced.length ? ` · ${replaced.length} diganti` : ''}</span>
              {(me.audit || me.approve) && <VerifyBtn id={id} />}
            </div>
          </section>
        </div>
      )}

      {replaced.length > 0 && <section className="card mp-card">
        <header className="mp-card-h"><h3><Replace size={17} aria-hidden="true" /> Riwayat penggantian sampel</h3></header>
        <ul className="sa-log">{replaced.map(x => <li key={x.id}><b>#{x.order_no} {x.encounter_number}</b><span>{x.replace_reason}</span></li>)}</ul>
      </section>}

      <section className="card mp-card">
        <header className="mp-card-h"><h3><History size={17} aria-hidden="true" /> Jejak audit sesi</h3><small className="muted">append-only</small></header>
        <ul className="sa-log">{d.log.filter(l => l.action !== 'SAMPLE_VIEW').slice(0, 20).map((l, i) => <li key={i}><time>{fmtDT(l.created_at)}</time><b>{ACTION_LABEL[l.action] || l.action}</b><span>{l.actor}{l.reason ? ` — ${l.reason}` : ''}</span></li>)}</ul>
      </section>

      {modal === 'finalize' && <Modal title="Finalisasi hasil evaluasi" onClose={() => setModal(null)} footer={<><button className="btn" onClick={() => setModal(null)}>Batal</button><button className="btn primary" disabled={!!busy} onClick={async () => { const r = await act('finalize', {}, ['Hasil final', x => `Skor ${fmtPct(x.pct)} · temuan dibentuk otomatis`]); if (r) setModal(null); }}><Lock size={15} /> Kunci & finalisasi</button></>}>
        <p>Hasil {s.unit_name} akan <b>dikunci</b> dan snapshot (versi instrumen, daftar sampel, hasil indikator, rumus, agregat) disimpan. Perubahan selanjutnya hanya melalui pembukaan kembali oleh approver.</p>
        <p className="sa-note"><BadgeCheck size={15} /> Skor akhir: <b>{fmtPct(score)}</b> ({num} Ya dari {den} indikator applicable). Indikator dengan jawaban Tidak otomatis menjadi temuan.</p>
      </Modal>}
      {modal === 'reopen' && <ReasonModal title="Buka kembali hasil final" label="Alasan pembukaan kembali (dicatat di jejak audit)" min={10} onClose={() => setModal(null)} onSave={r => act('reopen', { reason: r }, ['Sesi dibuka kembali', 'Hasil dapat dikoreksi'])} />}
      {modal === 'cancel' && <ReasonModal title="Batalkan sesi" label="Alasan pembatalan" min={5} danger onClose={() => setModal(null)} onSave={async r => { const x = await act('cancel', { reason: r }, ['Sesi dibatalkan', s.unit_name]); if (x) go({ s: null }); }} />}
    </div>
  );
}

function VerifyBtn({ id }) {
  const toast = useToast();
  const [r, setR] = useState(null);
  const run = async () => { try { setR(await api(`/api/mpp/sak?view=verify&id=${id}`)); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return r ? <span className={`sa-verify ${r.match ? 'ok' : 'bad'}`}>{r.match ? <><BadgeCheck size={14} /> Reproduksi cocok — daftar sampel identik</> : 'Reproduksi TIDAK cocok — periksa jejak audit'}</span>
    : <button className="btn sm" onClick={run}><Users size={14} /> Uji reproduksi sampling</button>;
}

export function ReasonModal({ title, label, min = 5, onClose, onSave, danger }) {
  const [v, setV] = useState(''); const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className={`btn ${danger ? 'danger' : 'primary'}`} disabled={busy || v.trim().length < min} onClick={async () => { setBusy(true); const r = await onSave(v.trim()); setBusy(false); if (r !== null) onClose(); }}>Simpan</button></>}>
      <label className="sa-form">{label}<textarea className="field" rows={3} value={v} onChange={e => setV(e.target.value)} maxLength={1000} autoFocus /></label>
      <small className="muted">Minimal {min} karakter.</small>
    </Modal>
  );
}
