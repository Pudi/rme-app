'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Bot, CalendarCheck, Check, CheckCircle2, ChevronDown, ClipboardList, FileSignature, FileText, GraduationCap, History, Info, ListChecks, LogOut, Plus, Printer, RefreshCw, Send, ShieldCheck, Stethoscope, Truck, Undo2, UserCheck } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { evalLogic } from '@/lib/ppi-logic';
import { Discharge } from '../cws/EhrStatus';
import { DPS_DOMAINS, READY_DOMAINS, SECTIONS, REQUIRED_SECTIONS, EDU_TOPICS, STAGES, CX_RANK, CX_LABEL, READY_LABEL, DECISION_LABEL } from '@/lib/dps-const';

/* Tab EHR "Pemulangan" (tombol Status Pasien untuk episode rawat inap) — Blueprint Final DPS RSUD RTN v1.0.
   Satu alur sejak hari pertama rawat: skrining → asesmen → rencana → edukasi → kesiapan → resume → keluar & tindak lanjut.
   Data milik modul lain tidak diketik ulang: hambatan & EDD (MPP), rekonsiliasi & konseling (Farmasi), resep pulang, SKDP, status pasien. */
const fmtDT = v => (v ? new Date(v).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');
const fmtD = v => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '–');
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const lbl = v => String(v ?? '').replace(/_/g, ' ');
const ICON = { skrining: ListChecks, asesmen: Stethoscope, rencana: ClipboardList, edukasi: GraduationCap, kesiapan: UserCheck, resume: FileSignature, keluar: LogOut };
const CX_TONE = { STANDARD: 'ok', ENHANCED: 'warn', COMPLEX: 'danger' };
const READY_TONE = { NOT_READY: 'danger', PREPARATION: 'warn', READY_FOR_DPJP_REVIEW: 'ok' };
const Pill = ({ tone = '', children }) => <span className={`dps-pill ${tone}`}>{children}</span>;
const ST = { DRAFT: 'draf', ACTIVE: 'aktif', ON_HOLD: 'ditunda', COMPLETED: 'selesai', CANCELLED: 'batal', OPEN: 'terbuka', IN_PROGRESS: 'ditangani', RESOLVED: 'selesai',
  PLANNED: 'direncanakan', SCHEDULED: 'terjadwal', DONE: 'terlaksana', NO_SHOW: 'tidak hadir', PAHAM: 'paham', PERLU_ULANG: 'perlu ulang', TIDAK_MAMPU: 'tidak mampu' };
const st = v => ST[v] || lbl(v).toLowerCase();

/* Fakta manual skrining (konvensi 'ya' untuk pilihan ganda, sesuai evalLogic) */
const MANUAL = [
  ['adl', 'Kemampuan aktivitas harian (ADL)', [['mandiri', 'Mandiri'], ['sebagian', 'Bantuan sebagian'], ['total', 'Ketergantungan total']]],
  ['caregiver', 'Caregiver di rumah', [['ada', 'Ada & mampu'], ['belum_kompeten', 'Ada, perlu dilatih'], ['tidak', 'Tidak ada']]],
  ['transport', 'Transportasi pulang', [['pribadi', 'Kendaraan pribadi/umum'], ['kursi_roda', 'Kursi roda'], ['brankar', 'Brankar'], ['ambulans', 'Ambulans']]],
];
const FLAGS = [['home_o2', 'Oksigen di rumah'], ['trach', 'Trakeostomi'], ['suction', 'Suction'], ['ngt', 'NGT'], ['catheter', 'Kateter urin'], ['stoma', 'Stoma'], ['wound', 'Perawatan luka'],
  ['continuing', 'Pelayanan lanjutan (HD/kemo/rehab/home care)'], ['cognitive', 'Gangguan kognitif / sulit memahami'], ['high_alert_med', 'Obat high-alert pulang'], ['insulin', 'Insulin pulang'], ['musculoskeletal', 'Gangguan muskuloskeletal/mobilitas']];
const AUTO_LBL = { age_group: 'Kelompok usia', ews: 'EWS terakhir', fall_high: 'Risiko jatuh tinggi', nutrition_risk: 'Risiko gizi', cognitive: 'Penurunan kesadaran', musculoskeletal: 'Muskuloskeletal', continuing: 'Pelayanan lanjutan', high_alert_med: 'Obat high-alert', insulin: 'Insulin' };

export default function EhrDischarge(ctx) {
  const { id, toast, go } = ctx;
  const [w, setW] = useState(null);
  const [err, setErr] = useState(null);
  const [step, setStep] = useState(null);
  const load = useCallback(() => api(`/api/dps/encounters/${id}`, 'GET', undefined, { background: true }).then(x => { setW(x); setErr(null); }).catch(setErr), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (w && !step) setStep(w.stage.current); }, [w, step]);
  const run = useCallback(async (body, ok) => {
    try { const r = await api(`/api/dps/encounters/${id}`, 'POST', body); if (ok) toast(ok, typeof r?.message === 'string' ? r.message : ''); await load(); ctx.reload?.(true); return r || true; }
    catch (e) { toast('Gagal', e.message, 'danger'); return null; }
  }, [id, load, toast, ctx]);
  if (err) return <div className="card dps-empty"><AlertTriangle size={18} /> {err.message}</div>;
  if (!w) return <div className="card dps-empty">Memuat rencana pemulangan…</div>;
  const ep = w.episode, scr = w.screenings.find(s => s.status === 'FINAL');
  const P = { w, run, toast, go, id, reload: load, ctx };
  return (
    <div className="dps-ehr">
      <section className="card dps-head">
        <div className="dps-head-top">
          <div className="dps-head-t">
            <small>Discharge Planning · AKP 5–6</small>
            <h3>{ep.active ? 'Rencana pemulangan' : 'Episode rawat inap selesai'}</h3>
            <span>{ep.locations.at(-1)?.ward} · LOS {ep.los_days} hari · DPJP {ep.dpjp || '—'}</span>
          </div>
          <div className="dps-head-chips">
            {scr ? <Pill tone={CX_TONE[scr.complexity]}>{CX_LABEL[scr.complexity]}</Pill> : <Pill tone={ep.screening_overdue ? 'danger' : 'warn'}>{ep.screening_overdue ? 'Skrining terlambat' : 'Belum skrining'}</Pill>}
            <Pill tone={w.plan?.edd ? 'info' : ''}><CalendarCheck size={13} /> EDD {w.plan?.edd ? fmtD(w.plan.edd) : '—'}</Pill>
            {w.auto_ready.open_barriers > 0 && <Pill tone="warn">{w.auto_ready.open_barriers} hambatan</Pill>}
            {w.summary && <Pill tone={['FINAL', 'AMENDED'].includes(w.summary.status) ? 'ok' : 'warn'}>Resume {w.summary.status === 'AMENDED' ? 'addendum' : w.summary.status.toLowerCase()}</Pill>}
          </div>
        </div>
        <nav className="dps-steps" aria-label="Tahap pemulangan">
          {STAGES.map(([k, l], i) => { const I = ICON[k]; const done = w.stage.done[k]; return (
            <button key={k} type="button" className={`${step === k ? 'on' : ''} ${done ? 'done' : ''} ${w.stage.current === k ? 'cur' : ''}`} onClick={() => setStep(k)} aria-current={step === k ? 'step' : undefined}>
              <i>{done ? <Check size={14} /> : i + 1}</i><span><I size={14} aria-hidden="true" /> {l}</span>
            </button>); })}
        </nav>
        <p className="dps-step-cap">Tahap {STAGES.findIndex(x => x[0] === step) + 1}/7 · <b>{STAGES.find(x => x[0] === step)?.[1]}</b>{w.stage.done[step] ? ' · selesai' : ''}</p>
        {w.reassess.length > 0 && <p className="dps-alert warn"><RefreshCw size={15} /> Perlu skrining ulang: {w.reassess.join(' · ')}</p>}
      </section>
      {step === 'skrining' && <Screening {...P} />}
      {step === 'asesmen' && <Assessment {...P} />}
      {step === 'rencana' && <Plan {...P} />}
      {step === 'edukasi' && <Education {...P} />}
      {step === 'kesiapan' && <Readiness {...P} />}
      {step === 'resume' && <SummaryStep {...P} />}
      {step === 'keluar' && <Exit {...P} />}
      <details className="card dps-log"><summary><History size={15} /> Jejak audit pemulangan ({w.logs.length})</summary>
        <ul>{w.logs.map((l, i) => <li key={i}><b>{lbl(l.action)}</b> {l.entity} · {l.actor || 'sistem'} · {fmtDT(l.at)}{l.reason && <em> — {l.reason}</em>}</li>)}</ul>
      </details>
    </div>
  );
}

/* ---------------- 01 Skrining ---------------- */
function Screening({ w, run }) {
  const W = w.can.plan && w.episode.active;
  const last = w.screenings.find(s => s.status === 'FINAL');
  const [f, setF] = useState(() => {
    const src = last?.facts || {};
    return Object.fromEntries([...MANUAL.map(m => [m[0], src[m[0]] || '']), ...FLAGS.map(([k]) => [k, src[k] === 'ya' && !w.auto.facts[k] ? 'ya' : ''])]);
  });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const facts = useMemo(() => ({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), ...w.auto.facts }), [f, w.auto.facts]);
  const hits = w.rules.filter(r => evalLogic(r.logic, facts));
  const cx = hits.reduce((m, r) => (CX_RANK[r.complexity] > CX_RANK[m] ? r.complexity : m), 'STANDARD');
  const ss = [...new Set(hits.map(r => r.ss_code).filter(Boolean))];
  const save = async () => { setBusy(true); const r = await run({ action: 'screen', facts: f, reason }, 'Skrining tersimpan'); setBusy(false); if (r) setReason(''); };
  const markErr = async s => { const why = prompt('Alasan koreksi (entered-in-error):'); if (why) run({ action: 'screen_error', id: s.id, reason: why }, 'Skrining dikoreksi'); };
  return (
    <div className="dps-grid2">
      <section className="card dps-sec">
        <h4><ListChecks size={16} /> Skrining kebutuhan pulang <small>≤ {w.settings.screening_hours || 24} jam sejak masuk</small></h4>
        <div className="dps-auto">
          <b>Data otomatis dari rekam medis</b>
          {Object.keys(w.auto.facts).length ? <ul>{Object.entries(w.auto.facts).map(([k, v]) => <li key={k}><span>{AUTO_LBL[k] || lbl(k)}</span><strong>{v === 'ya' ? 'Ya' : lbl(v)}</strong><small>{w.auto.sources[k]?.label}{w.auto.sources[k]?.at ? ` · ${fmtDT(w.auto.sources[k].at)}` : ''}</small></li>)}</ul>
            : <p className="muted small">Belum ada data pemicu dari EWS, pengkajian, diagnosis, atau resep.</p>}
        </div>
        {MANUAL.map(([k, l, opts]) => <div key={k} className="dps-f"><span>{l}</span>
          <div className="dps-chips">{opts.map(([v, t]) => <button key={v} type="button" disabled={!W} className={f[k] === v ? 'on' : ''} onClick={() => setF(x => ({ ...x, [k]: x[k] === v ? '' : v }))}>{t}</button>)}</div></div>)}
        <div className="dps-f"><span>Kebutuhan khusus saat pulang</span>
          <div className="dps-chips">{FLAGS.map(([k, t]) => { const auto = w.auto.facts[k] === 'ya'; return <button key={k} type="button" disabled={!W || auto} className={f[k] === 'ya' || auto ? 'on' : ''} title={auto ? 'Terdeteksi otomatis' : undefined}
            onClick={() => setF(x => ({ ...x, [k]: x[k] === 'ya' ? '' : 'ya' }))}>{auto && <Check size={12} />} {t}</button>; })}</div></div>
        {W && <><label className="dps-f"><span>Alasan / catatan skrining {last ? '(skrining ulang)' : ''}</span><input className="field" value={reason} onChange={e => setReason(e.target.value)} placeholder={last ? 'Mis. kondisi berubah, diagnosis baru' : 'Skrining awal'} /></label>
          <div className="row end"><button className="btn primary" disabled={busy} onClick={save}><Check size={15} /> {last ? 'Simpan skrining ulang' : 'Simpan skrining'}</button></div></>}
      </section>
      <section className="card dps-sec">
        <h4><Info size={16} /> Hasil aturan <small>pratinjau langsung</small></h4>
        <div className="dps-result"><Pill tone={CX_TONE[cx]}>{CX_LABEL[cx]}</Pill><small className="muted">kategori internal, tidak dikirim ke SATUSEHAT</small></div>
        {hits.length ? <ul className="dps-trig">{hits.map(r => <li key={r.code}><b>{r.name}</b><small>{r.action}</small><span className="muted">Aturan {r.code} v{r.version} · domain: {(r.domains || []).join(', ')}</span></li>)}</ul>
          : <p className="muted small">Tidak ada pemicu — perencanaan pulang standar (edukasi dasar, obat, kontrol).</p>}
        <p className="small"><b>Kriteria SATUSEHAT (OC000055):</b> {(ss.length ? ss : ['OV000073']).map(c => <code key={c} className="dps-code">{c} · {w.ss_criteria[c]?.[1]}</code>)}</p>
        {w.screenings.length > 0 && <><h5>Riwayat skrining</h5>
          <ul className="dps-hist">{w.screenings.map(s => <li key={s.id} className={s.status === 'ERROR' ? 'err' : ''}><Pill tone={s.status === 'ERROR' ? '' : CX_TONE[s.complexity]}>{s.status === 'ERROR' ? 'Dikoreksi' : CX_LABEL[s.complexity]}</Pill>
            <span>{fmtDT(s.performed_at)} · {s.performed_by_name}{s.reason ? ` · ${s.reason}` : ''}{s.error_reason ? ` · ${s.error_reason}` : ''}</span>
            {W && s.status === 'FINAL' && <button className="link" onClick={() => markErr(s)}>Koreksi</button>}</li>)}</ul></>}
      </section>
    </div>
  );
}

/* ---------------- 02 Asesmen komprehensif ---------------- */
function Assessment({ w, run }) {
  const W = w.can.plan && w.episode.active;
  const last = w.screenings.find(s => s.status === 'FINAL');
  const need = new Set((last?.triggers || []).flatMap(t => t.domains || []));
  const [open, setOpen] = useState(() => DPS_DOMAINS.find(d => need.has(d[0]) && !w.assessments.some(a => a.domain === d[0]))?.[0] || null);
  return (
    <section className="card dps-sec">
      <h4><Stethoscope size={16} /> Asesmen komprehensif per domain <small>{need.size ? `${[...need].filter(d => w.assessments.some(a => a.domain === d)).length}/${need.size} domain wajib` : 'sesuai kebutuhan'}</small></h4>
      {!last && <p className="dps-alert warn"><AlertTriangle size={15} /> Lakukan skrining lebih dulu agar domain yang wajib diasesmen terlihat.</p>}
      <div className="dps-acc">
        {DPS_DOMAINS.map(([k, l, ppa, fields]) => { const cur = w.assessments.find(a => a.domain === k); return (
          <div key={k} className={`dps-acc-i ${open === k ? 'open' : ''}`}>
            <button type="button" className="dps-acc-h" onClick={() => setOpen(o => (o === k ? null : k))} aria-expanded={open === k}>
              <b>{l}</b><small>{ppa}</small>
              {need.has(k) && !cur && <Pill tone="warn">Wajib</Pill>}{cur && <Pill tone="ok"><Check size={12} /> v{cur.version}</Pill>}<ChevronDown size={16} />
            </button>
            {open === k && <DomainForm key={cur?.id || k} k={k} fields={fields} cur={cur} W={W} run={run} />}
          </div>); })}
      </div>
    </section>
  );
}
function DomainForm({ k, fields, cur, W, run }) {
  const [p, setP] = useState(cur?.payload || {});
  const [sum, setSum] = useState(cur?.summary || '');
  const [busy, setBusy] = useState(false);
  const set = (f, v) => setP(x => ({ ...x, [f]: v }));
  return (
    <div className="dps-acc-b">
      {fields.map(([f, l, opts]) => <div key={f} className="dps-f"><span>{l}</span>
        {opts === 'text' ? <textarea className="field" rows={2} disabled={!W} value={p[f] || ''} onChange={e => set(f, e.target.value)} />
          : <div className="dps-chips">{opts.map(o => { const multi = f === 'needed' || f === 'services'; const on = multi ? (p[f] || []).includes(o) : p[f] === o;
            return <button key={o} type="button" disabled={!W} className={on ? 'on' : ''} onClick={() => set(f, multi ? (on ? (p[f] || []).filter(x => x !== o) : [...(p[f] || []), o]) : on ? '' : o)}>{lbl(o)}</button>; })}</div>}
      </div>)}
      <label className="dps-f"><span>Ringkasan temuan & rencana</span><textarea className="field" rows={2} disabled={!W} value={sum} onChange={e => setSum(e.target.value)} placeholder="Ditarik ke resume pulang (mis. status fungsional, diet)" /></label>
      <div className="row end">{cur && <small className="muted">Terakhir: {cur.assessed_by_name} · {fmtDT(cur.assessed_at)}</small>}
        {W && <button className="btn primary sm" disabled={busy} onClick={async () => { setBusy(true); await run({ action: 'assess', domain: k, payload: p, summary: sum }, 'Asesmen tersimpan'); setBusy(false); }}><Check size={14} /> Simpan</button>}</div>
    </div>
  );
}

/* ---------------- 03 Rencana: EDD, care plan, hambatan ---------------- */
function Plan({ w, run }) {
  const W = w.can.plan && w.episode.active;
  const [edd, setEdd] = useState(w.plan?.edd ? String(w.plan.edd).slice(0, 10) : '');
  const [why, setWhy] = useState('');
  const [care, setCare] = useState(null);
  const [bar, setBar] = useState(null);
  const changed = edd && edd !== (w.plan?.edd ? String(w.plan.edd).slice(0, 10) : '');
  const resolve = async (b, status) => { const res = prompt(status === 'RESOLVED' ? 'Hasil penyelesaian hambatan:' : 'Alasan pembatalan:'); if (res) run({ action: 'barrier_update', id: b.barrier_id, status, resolution: res }, 'Hambatan diperbarui'); };
  return (
    <div className="dps-stack">
      <section className="card dps-sec">
        <h4><CalendarCheck size={16} /> Estimasi tanggal pulang (EDD) <small>tersinkron dengan Case Workspace MPP</small></h4>
        <div className="dps-edd">
          <label className="dps-f"><span>EDD</span><input type="date" className="field" disabled={!W} value={edd} min={today()} onChange={e => setEdd(e.target.value)} /></label>
          {w.plan?.edd && changed && <label className="dps-f grow"><span>Alasan perubahan EDD</span><input className="field" value={why} onChange={e => setWhy(e.target.value)} placeholder="Mis. menunggu hasil kultur" /></label>}
          {W && <button className="btn primary" disabled={!changed} onClick={async () => { if (await run({ action: 'edd', edd, reason: why }, 'EDD tersimpan')) setWhy(''); }}>Simpan EDD</button>}
        </div>
        {(w.plan?.edd_history || []).length > 1 && <p className="small muted">Riwayat: {w.plan.edd_history.map(h => `${fmtD(h.edd)}${h.reason ? ` (${h.reason})` : ''}`).join(' → ')}</p>}
      </section>
      <section className="card dps-sec">
        <h4><ClipboardList size={16} /> Care plan di rumah <small>masalah · tujuan · intervensi · penanggung jawab</small>{W && <button className="btn sm" onClick={() => setCare({})}><Plus size={14} /> Tambah</button>}</h4>
        {w.care.length ? <div className="dps-cards">{w.care.map(c => <article key={c.id} className={`dps-care ${c.status.toLowerCase()}`}>
          <header><b>{c.need}</b><Pill tone={c.status === 'COMPLETED' ? 'ok' : c.status === 'ON_HOLD' ? 'warn' : 'info'}>{st(c.status)}</Pill></header>
          <p><span>Tujuan</span>{c.goal}</p><p><span>Intervensi</span>{c.intervention}{c.frequency && ` · ${c.frequency}`}</p>
          <p className="muted small">PJ: {lbl(c.responsible).toLowerCase()}{c.equipment && ` · alat: ${c.equipment}`}{c.followup && ` · tindak lanjut: ${c.followup}`}</p>
          {W && <footer><button className="link" onClick={() => setCare(c)}>Ubah</button>{c.status !== 'COMPLETED' && <button className="link" onClick={() => run({ action: 'care_update', id: c.id, status: 'COMPLETED' }, 'Ditandai selesai')}>Selesai</button>}
            <button className="link danger" onClick={() => confirm('Batalkan item care plan ini?') && run({ action: 'care_update', id: c.id, status: 'CANCELLED' }, 'Item dibatalkan')}>Batalkan</button></footer>}
        </article>)}</div> : <p className="muted small">Belum ada care plan. Tambahkan sesuai pemicu skrining & hasil asesmen.</p>}
      </section>
      <section className="card dps-sec">
        <h4><AlertTriangle size={16} /> Hambatan pulang <small>terlihat juga oleh MPP</small>{W && <button className="btn sm" onClick={() => setBar({ severity: 'SEDANG' })}><Plus size={14} /> Catat hambatan</button>}</h4>
        {w.barriers.length ? <ul className="dps-bar">{w.barriers.map(b => <li key={b.barrier_id} className={b.status.toLowerCase()}>
          <div><b>{b.category_label || b.category}</b> <Pill tone={['TINGGI', 'KRITIS'].includes(b.severity) ? 'danger' : b.severity === 'SEDANG' ? 'warn' : ''}>{b.severity.toLowerCase()}</Pill> <Pill tone={b.status === 'RESOLVED' ? 'ok' : 'warn'}>{st(b.status)}</Pill>
            <p>{b.description}</p><small className="muted">{b.created_by_name} · {fmtDT(b.created_at)}{b.due_at && ` · target ${fmtD(b.due_at)}`}{b.resolution && ` · ${b.resolution}`}</small></div>
          {W && ['OPEN', 'IN_PROGRESS'].includes(b.status) && <div className="dps-bar-a">{b.status === 'OPEN' && <button className="btn sm" onClick={() => run({ action: 'barrier_update', id: b.barrier_id, status: 'IN_PROGRESS' }, 'Sedang ditangani')}>Tangani</button>}
            <button className="btn sm primary" onClick={() => resolve(b, 'RESOLVED')}>Selesai</button></div>}
        </li>)}</ul> : <p className="muted small">Tidak ada hambatan tercatat.</p>}
      </section>
      {care && <CareModal init={care} onClose={() => setCare(null)} run={run} />}
      {bar && <BarrierModal init={bar} cats={w.barrier_categories} onClose={() => setBar(null)} run={run} />}
    </div>
  );
}
function CareModal({ init, onClose, run }) {
  const [f, setF] = useState({ need: '', goal: '', intervention: '', frequency: '', responsible: 'CAREGIVER', equipment: '', education: '', followup: '', ...init });
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  const save = async () => { if (await run({ action: init.id ? 'care_update' : 'care_add', ...f, id: init.id }, 'Care plan tersimpan')) onClose(); };
  return (
    <Modal title={init.id ? 'Ubah care plan' : 'Tambah care plan rumah'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="dps-form">
        <label className="dps-f"><span>Kebutuhan / masalah *</span><input className="field" value={f.need} onChange={set('need')} placeholder="Mis. Risiko hipoglikemia di rumah" /></label>
        <label className="dps-f"><span>Tujuan *</span><input className="field" value={f.goal} onChange={set('goal')} placeholder="Mis. Gula darah 80–180 mg/dL" /></label>
        <label className="dps-f"><span>Intervensi *</span><textarea className="field" rows={2} value={f.intervention} onChange={set('intervention')} /></label>
        <div className="dps-form2">
          <label className="dps-f"><span>Frekuensi</span><input className="field" value={f.frequency} onChange={set('frequency')} placeholder="Mis. 2× sehari" /></label>
          <label className="dps-f"><span>Penanggung jawab</span><select className="field" value={f.responsible} onChange={set('responsible')}>{['PASIEN', 'CAREGIVER', 'NAKES', 'HOMECARE', 'FKTP'].map(x => <option key={x} value={x}>{lbl(x).toLowerCase()}</option>)}</select></label>
          <label className="dps-f"><span>Alat / supply</span><input className="field" value={f.equipment} onChange={set('equipment')} /></label>
          <label className="dps-f"><span>Tindak lanjut</span><input className="field" value={f.followup} onChange={set('followup')} /></label>
        </div>
      </div>
    </Modal>
  );
}
function BarrierModal({ init, cats, onClose, run }) {
  const [f, setF] = useState({ category: '', description: '', severity: 'SEDANG', due_at: '', ...init });
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  const save = async () => { if (await run({ action: 'barrier_add', ...f }, 'Hambatan dicatat')) onClose(); };
  return (
    <Modal title="Catat hambatan pulang" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="dps-form">
        <label className="dps-f"><span>Kategori *</span><select className="field" value={f.category} onChange={set('category')}><option value="">Pilih…</option>
          {cats.filter(c => c.is_discharge).map(c => <option key={c.code} value={c.code}>{c.label}</option>)}<option disabled>──────</option>{cats.filter(c => !c.is_discharge).map(c => <option key={c.code} value={c.code}>{c.label}</option>)}</select></label>
        <label className="dps-f"><span>Uraian *</span><textarea className="field" rows={3} value={f.description} onChange={set('description')} /></label>
        <div className="dps-form2">
          <label className="dps-f"><span>Tingkat</span><select className="field" value={f.severity} onChange={set('severity')}>{['RENDAH', 'SEDANG', 'TINGGI', 'KRITIS'].map(x => <option key={x}>{x}</option>)}</select></label>
          <label className="dps-f"><span>Target selesai</span><input type="date" className="field" value={f.due_at} min={today()} onChange={set('due_at')} /></label>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- 04 Edukasi + teach-back ---------------- */
function Education({ w, run, go }) {
  const W = w.can.plan;
  const [f, setF] = useState({ topic: '', recipient: 'KELUARGA', method: 'LISAN', result: '', teach_back: true, detail: '', mitigation: '' });
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const T = Object.fromEntries(EDU_TOPICS);
  const pulang = (w.counseling || []).filter(c => c.trigger === 'pulang');
  const save = async () => { if (await run({ action: 'edu_add', ...f }, 'Edukasi tercatat')) setF(x => ({ ...x, topic: '', result: '', detail: '', mitigation: '' })); };
  return (
    <div className="dps-grid2">
      <section className="card dps-sec">
        <h4><GraduationCap size={16} /> Catat edukasi <small>diberikan ≠ dipahami — wajib verifikasi</small></h4>
        {W ? <>
          <div className="dps-f"><span>Materi *</span><div className="dps-chips">{EDU_TOPICS.map(([k, l]) => <button key={k} type="button" className={f.topic === k ? 'on' : ''} onClick={() => set('topic', k)}>{l}</button>)}</div></div>
          <div className="dps-form2">
            <label className="dps-f"><span>Penerima</span><select className="field" value={f.recipient} onChange={e => set('recipient', e.target.value)}>{['PASIEN', 'KELUARGA', 'CAREGIVER', 'WALI'].map(x => <option key={x} value={x}>{lbl(x).toLowerCase()}</option>)}</select></label>
            <label className="dps-f"><span>Metode</span><select className="field" value={f.method} onChange={e => set('method', e.target.value)}>{['LISAN', 'DEMONSTRASI', 'LEAFLET', 'VIDEO'].map(x => <option key={x} value={x}>{x.toLowerCase()}</option>)}</select></label>
          </div>
          <label className="dps-f"><span>Isi singkat</span><input className="field" value={f.detail} onChange={e => set('detail', e.target.value)} /></label>
          <div className="dps-f"><span>Hasil verifikasi pemahaman *</span><div className="dps-chips">{[['PAHAM', 'Paham (mampu mengulang)'], ['PERLU_ULANG', 'Perlu edukasi ulang'], ['TIDAK_MAMPU', 'Tidak mampu']].map(([k, l]) =>
            <button key={k} type="button" className={f.result === k ? 'on' : ''} onClick={() => set('result', k)}>{l}</button>)}</div></div>
          <label className="dps-check"><input type="checkbox" checked={f.teach_back} onChange={e => set('teach_back', e.target.checked)} /> Diverifikasi dengan teach-back / return demonstration</label>
          {f.result === 'TIDAK_MAMPU' && <label className="dps-f"><span>Caregiver pengganti & rencana mitigasi *</span><textarea className="field" rows={2} value={f.mitigation} onChange={e => set('mitigation', e.target.value)} /></label>}
          <div className="row end"><button className="btn primary" onClick={save}><Check size={15} /> Simpan edukasi</button></div>
        </> : <p className="muted small">Anda hanya dapat melihat riwayat edukasi.</p>}
      </section>
      <section className="card dps-sec">
        <h4><History size={16} /> Riwayat edukasi <small>{w.education.length} catatan</small></h4>
        {w.education.length ? <ul className="dps-hist">{w.education.map(x => <li key={x.id}><Pill tone={x.result === 'PAHAM' ? 'ok' : x.result === 'PERLU_ULANG' ? 'warn' : 'danger'}>{st(x.result)}</Pill>
          <span><b>{T[x.topic] || x.topic}</b> → {x.recipient.toLowerCase()} · {x.method.toLowerCase()}{x.teach_back ? ' · teach-back' : ''} · {x.educator_name} · {fmtDT(x.given_at)}{x.mitigation && <em> — {x.mitigation}</em>}</span>
          {W && <button className="link" onClick={() => { const r = prompt('Alasan koreksi:'); if (r) run({ action: 'edu_error', id: x.id, reason: r }, 'Edukasi dikoreksi'); }}>Koreksi</button>}</li>)}</ul>
          : <p className="muted small">Belum ada edukasi.</p>}
        <h5>Konseling obat pulang (Farmasi)</h5>
        {pulang.length ? <ul className="dps-hist">{pulang.map(c => <li key={c.id}><Pill tone={c.status === 'done' ? 'ok' : 'warn'}>{c.status === 'done' ? 'selesai' : 'direncanakan'}</Pill><span>{c.by_name} · {fmtDT(c.created_at)}{c.teach_back ? ' · teach-back' : ''}</span></li>)}</ul>
          : <p className="muted small">Belum ada konseling pulang. <button className="link" onClick={() => go('med')}>Buka Obat & Farmasi</button></p>}
      </section>
    </div>
  );
}

/* ---------------- 05 Kesiapan + keputusan DPJP ---------------- */
function Readiness({ w, run, go }) {
  const W = w.can.plan && w.episode.active;
  const last = w.readiness[0];
  const [m, setM] = useState({});
  const [note, setNote] = useState('');
  const [dec, setDec] = useState({ decision: '', note: '' });
  const auto = w.auto_ready;
  const link = { obat: 'med', followup: null };
  const effective = k => m[k] || (auto[k]?.na ? 'NA' : auto[k]?.ok ? 'OK' : 'PENDING');
  const req = w.settings.readiness_required || [];
  const pending = READY_DOMAINS.filter(([k]) => req.includes(k) && effective(k) === 'PENDING');
  return (
    <div className="dps-stack">
      <section className="card dps-sec">
        <h4><UserCheck size={16} /> Penilaian kesiapan pulang <small>dukungan keputusan — keputusan akhir oleh DPJP</small></h4>
        <div className="dps-ready">{READY_DOMAINS.map(([k, l]) => { const e = effective(k); return (
          <div key={k} className={`dps-rd ${e.toLowerCase()}`}>
            <header><b>{l}</b>{req.includes(k) && <small>wajib</small>}</header>
            <p>{auto[k]?.hint}{link[k] && <> · <button className="link" onClick={() => go(link[k])}>buka</button></>}</p>
            <div className="dps-chips sm">{[['', 'Otomatis'], ['OK', 'Siap'], ['PENDING', 'Belum'], ['NA', 'N/A']].map(([v, t]) =>
              <button key={v || 'a'} type="button" disabled={!W} className={(m[k] || '') === v ? 'on' : ''} onClick={() => setM(x => ({ ...x, [k]: v }))}>{t}</button>)}</div>
          </div>); })}</div>
        <p className="small">{auto.open_barriers ? <><AlertTriangle size={13} /> {auto.open_barriers} hambatan masih terbuka. </> : null}{pending.length ? `Belum siap: ${pending.map(p => p[1]).join(', ')}.` : 'Semua domain wajib terpenuhi.'}</p>
        {W && <div className="dps-edd"><label className="dps-f grow"><span>Catatan</span><input className="field" value={note} onChange={e => setNote(e.target.value)} /></label>
          <button className="btn primary" onClick={async () => { if (await run({ action: 'ready_assess', domains: m, note }, 'Kesiapan dinilai')) { setNote(''); setM({}); } }}>Nilai kesiapan</button></div>}
      </section>
      {last && <section className="card dps-sec">
        <h4><ShieldCheck size={16} /> Hasil & keputusan DPJP</h4>
        <div className="dps-result"><Pill tone={READY_TONE[last.result]}>{READY_LABEL[last.result]}</Pill><small className="muted">{last.assessed_by_name} · {fmtDT(last.assessed_at)}</small>
          {last.decision && <Pill tone={last.decision === 'APPROVED' ? 'ok' : 'warn'}>{DECISION_LABEL[last.decision]} · {last.decision_by_name}</Pill>}</div>
        {last.decision_note && <p className="small">{last.decision_note}</p>}
        {w.can.dpjp_decide && w.episode.active && <div className="dps-dec">
          <div className="dps-chips">{[['APPROVED', 'Setujui pemulangan'], ['DEFERRED', 'Tunda'], ['SPECIAL', 'Jalur khusus (APS/rujuk)']].map(([k, l]) => <button key={k} type="button" className={dec.decision === k ? 'on' : ''} onClick={() => setDec(x => ({ ...x, decision: k }))}>{l}</button>)}</div>
          {dec.decision && <label className="dps-f"><span>{dec.decision === 'APPROVED' ? 'Catatan (opsional)' : 'Alasan *'}</span><input className="field" value={dec.note} onChange={e => setDec(x => ({ ...x, note: e.target.value }))} /></label>}
          {dec.decision === 'APPROVED' && last.result !== 'READY_FOR_DPJP_REVIEW' && <p className="dps-alert warn"><AlertTriangle size={15} /> Kesiapan belum lengkap — persetujuan tetap tercatat sebagai keputusan klinis DPJP.</p>}
          <div className="row end"><button className="btn primary" disabled={!dec.decision} onClick={async () => { if (await run({ action: 'ready_decide', ...dec }, 'Keputusan DPJP tersimpan')) setDec({ decision: '', note: '' }); }}>Simpan keputusan</button></div>
        </div>}
        {!w.can.dpjp_decide && !last.decision && <p className="muted small">Menunggu keputusan DPJP{w.episode.dpjp ? ` (${w.episode.dpjp})` : ''}. Notifikasi dikirim saat status siap review.</p>}
      </section>}
    </div>
  );
}

/* ---------------- 06 Resume pulang ---------------- */
function SummaryStep({ w, run, toast, id, reload }) {
  const s = w.summary;
  const v = s?.versions?.[0];
  const editable = v && ['DRAFT', 'PENDING'].includes(v.status);
  const [sec, setSec] = useState(v?.sections || {});
  const [src, setSrc] = useState(v?.sources || {});
  const [hdr, setHdr] = useState(v?.header || {});
  const [busy, setBusy] = useState(false);
  const [sign, setSign] = useState(false);
  const [ai, setAi] = useState(null);
  const [print, setPrint] = useState(null);
  const [dlv, setDlv] = useState(false);
  useEffect(() => { setSec(v?.sections || {}); setSrc(v?.sources || {}); setHdr(v?.header || {}); }, [v?.id, v?.edited_at]);
  const W = w.can.summary;
  const miss = REQUIRED_SECTIONS.filter(k => !(k === 'I' && s?.pathway === 'MENINGGAL') && String(sec[k] || '').trim().length < 3);
  const compose = async (onlyEmpty) => {
    setBusy(true);
    try {
      const r = await api(`/api/dps/encounters/${id}`, 'POST', { action: 'compose' });
      const next = onlyEmpty ? Object.fromEntries(SECTIONS.map(([k]) => [k, String(sec[k] || '').trim() ? sec[k] : r.sections[k] || ''])) : { ...sec, ...r.sections };
      setSec(next); setSrc(r.sources); setHdr(r.header);
      await run({ action: 'sum_save', sections: next, sources: r.sources, header: r.header }, 'Draf resume disusun dari data episode');
    } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  };
  const save = async submit => { setBusy(true); await run({ action: submit ? 'sum_submit' : 'sum_save', sections: sec, sources: src, header: hdr }, submit ? 'Resume diajukan ke DPJP' : 'Draf disimpan'); setBusy(false); };
  const doSign = async () => { setBusy(true); await run({ action: 'sum_save', sections: sec, sources: src, header: hdr }); const r = await run({ action: 'sum_sign', confirm: true }, 'Resume pulang disahkan'); setBusy(false); if (r) setSign(false); };
  const amend = async () => { const reason = prompt('Alasan addendum/koreksi (min. 10 karakter):'); if (reason) run({ action: 'sum_amend', reason }, 'Versi addendum dibuat'); };
  const doPrint = async ver => { try { const r = await api(`/api/dps/encounters/${id}?print=${ver.version_no}`); setPrint(r); setTimeout(() => window.print(), 150); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const runAi = async () => { setAi({ busy: true }); try { setAi(await api(`/api/cws/encounters/${id}/ai`, 'POST', { kind: 'discharge' })); } catch (e) { setAi(null); toast('Gagal', e.message, 'danger'); } };
  useEffect(() => { const h = () => setPrint(null); window.addEventListener('afterprint', h); return () => window.removeEventListener('afterprint', h); }, []);

  if (!s) return (
    <section className="card dps-sec dps-start">
      <FileText size={28} /><h4>Resume pulang belum disusun</h4>
      <p className="muted small">Sistem menarik diagnosis, CPPT, TTV, hasil penunjang, tindakan/operasi, obat (eMAR, resep & rekonsiliasi pulang), care plan, edukasi, dan tindak lanjut — lengkap dengan label sumber. Dokter meninjau & mengedit sebelum disahkan.</p>
      {W ? <button className="btn primary" disabled={busy} onClick={() => compose(false)}><RefreshCw size={15} /> Susun draf dari data episode</button> : <p className="muted small">Penyusunan oleh dokter/DPJP.</p>}
    </section>
  );
  return (
    <div className="dps-stack">
      <section className="card dps-sec">
        <h4><FileSignature size={16} /> Resume pulang v{v.version_no} <Pill tone={v.status === 'FINAL' ? 'ok' : v.status === 'PENDING' ? 'info' : 'warn'}>{v.status === 'FINAL' ? 'final · ditandatangani' : v.status === 'PENDING' ? 'menunggu DPJP' : 'draf'}</Pill>
          {s.pathway !== 'REGULER' && <Pill>{lbl(s.pathway).toLowerCase()}</Pill>}</h4>
        {v.amendment_reason && <p className="dps-alert info"><Info size={15} /> Addendum: {v.amendment_reason}</p>}
        <div className="dps-sumhead">
          <span><b>Masuk</b>{fmtDT(hdr.admitted_at)}</span><span><b>Keluar</b>{hdr.discharged_at ? fmtDT(hdr.discharged_at) : 'masih dirawat'}</span>
          <span><b>Ruang</b>{(hdr.wards || []).join(' → ') || '—'}</span><span><b>DPJP</b>{hdr.dpjp || '—'}</span><span><b>Penjamin</b>{hdr.payer || '—'}</span>
        </div>
        {editable && W && <div className="dps-toolbar">
          <button className="btn sm" disabled={busy} onClick={() => compose(true)}><RefreshCw size={14} /> Isi bagian kosong dari data terbaru</button>
          <button className="btn sm" disabled={busy} onClick={() => confirm('Timpa semua bagian dengan data terbaru dari rekam medis?') && compose(false)}><Undo2 size={14} /> Susun ulang semua</button>
          <button className="btn sm" onClick={runAi}><Bot size={14} /> Draf narasi AI</button>
        </div>}
        <div className="dps-secs">{SECTIONS.map(([k, l]) => { const req = REQUIRED_SECTIONS.includes(k); const empty = String(sec[k] || '').trim().length < 3; return (
          <div key={k} className={`dps-s ${req && empty ? 'miss' : ''}`}>
            <header><b>{k}. {l}</b>{req && <small className={empty ? 'bad' : 'ok'}>{empty ? 'wajib AKP 5.1' : <Check size={12} />}</small>}</header>
            {editable && W ? <textarea className="field" rows={Math.min(10, Math.max(2, String(sec[k] || '').split('\n').length + 1))} value={sec[k] || ''} onChange={e => setSec(x => ({ ...x, [k]: e.target.value }))} />
              : <pre>{sec[k] || '—'}</pre>}
            {(src[k] || []).length > 0 && <div className="dps-src">{src[k].map((x, i) => <span key={i}>{x.label}{x.at ? ` · ${fmtDT(x.at)}` : ''}</span>)}</div>}
          </div>); })}</div>
        {editable && W && <div className="dps-actions">
          {miss.length > 0 && <small className="bad">Belum lengkap: {miss.map(k => SECTIONS.find(x => x[0] === k)[1]).join(', ')}</small>}
          <button className="btn" disabled={busy} onClick={() => save(false)}>Simpan draf</button>
          {!w.can.sign && v.status === 'DRAFT' && <button className="btn primary" disabled={busy || miss.length > 0} onClick={() => save(true)}><Send size={15} /> Ajukan ke DPJP</button>}
          {w.can.sign && <button className="btn primary" disabled={busy || miss.length > 0} onClick={() => setSign(true)}><FileSignature size={15} /> Tanda tangani (DPJP)</button>}
        </div>}
        {v.status === 'FINAL' && <div className="dps-final">
          <p className="small"><CheckCircle2 size={14} /> Disahkan <b>{v.signed_by_name}</b> · {fmtDT(v.signed_at)} · hash <code>{v.sign_hash?.slice(0, 16)}…</code> · tercatat sebagai Resume Medis di CPPT & antrean SATUSEHAT (Composition 34105-7)</p>
          <div className="dps-actions"><button className="btn" onClick={() => doPrint(v)}><Printer size={15} /> Cetak</button>
            <button className="btn" onClick={() => setDlv(true)}><Send size={15} /> Serah terima</button>
            {W && <button className="btn" onClick={amend}><FileText size={15} /> Addendum / koreksi</button>}</div>
          {v.deliveries?.length > 0 && <ul className="dps-hist">{v.deliveries.map(x => <li key={x.id}><Pill tone="ok">{lbl(x.recipient).toLowerCase()}</Pill><span>{x.documents.join(', ')} · {x.method.toLowerCase()} · {x.by} · {fmtDT(x.at)}{x.relation && ` · ${x.relation}`}</span></li>)}</ul>}
        </div>}
        {s.versions.length > 1 && <details className="dps-vers"><summary>Riwayat versi ({s.versions.length})</summary>
          <ul className="dps-hist">{s.versions.map(x => <li key={x.id}><Pill tone={x.status === 'FINAL' ? 'ok' : x.status === 'SUPERSEDED' ? '' : 'warn'}>v{x.version_no} · {x.status.toLowerCase()}</Pill>
            <span>{x.signed_by_name ? `${x.signed_by_name} · ${fmtDT(x.signed_at)}` : `${x.edited_by_name || ''} · ${fmtDT(x.edited_at)}`}{x.amendment_reason && ` · ${x.amendment_reason}`}</span>
            {['FINAL', 'SUPERSEDED'].includes(x.status) && <button className="link" onClick={() => doPrint(x)}>Cetak</button>}</li>)}</ul></details>}
      </section>
      {sign && <Modal title="Tanda tangan resume pulang" onClose={() => setSign(false)} footer={<><button className="btn" onClick={() => setSign(false)}>Batal</button><button className="btn primary" disabled={busy} onClick={doSign}><FileSignature size={15} /> Sahkan</button></>}>
        <p>Dengan menandatangani, saya selaku DPJP menyatakan telah meninjau seluruh isi resume pulang dan isinya sesuai kondisi pasien.</p>
        <p className="muted small">Setelah disahkan, isi tidak dapat diubah. Koreksi dilakukan melalui addendum berversi dengan alasan.</p>
      </Modal>}
      {ai && <Modal title="Draf narasi AI" onClose={() => setAi(null)} footer={ai.text ? <><button className="btn" onClick={() => setAi(null)}>Tutup</button><button className="btn primary" onClick={() => { setSec(x => ({ ...x, K: [x.K, ai.text].filter(Boolean).join('\n\n') })); setAi(null); toast('Ditambahkan ke bagian K', 'Tinjau & pindahkan ke bagian yang sesuai'); }}>Tambahkan ke Catatan lain</button></> : undefined}>
        <p className="dps-alert warn small"><AlertTriangle size={14} /> Keluaran AI adalah draf. Wajib ditinjau dokter; tidak menggantikan penilaian klinis.</p>
        {ai.busy ? <p className="muted">Menyusun…</p> : <pre className="dps-ai">{ai.text}</pre>}
      </Modal>}
      {dlv && <DeliverModal v={v} run={run} onClose={() => setDlv(false)} />}
      {print && <PrintDoc p={print} />}
    </div>
  );
}
function DeliverModal({ v, run, onClose }) {
  const DOCS = ['Resume pulang', 'Resep/obat pulang', 'Surat kontrol (SKDP)', 'Surat rujukan', 'Hasil penunjang', 'Leaflet edukasi'];
  const [f, setF] = useState({ recipient: 'PASIEN', relation: '', method: 'CETAK', documents: ['Resume pulang'], note: '' });
  const tog = d => setF(x => ({ ...x, documents: x.documents.includes(d) ? x.documents.filter(y => y !== d) : [...x.documents, d] }));
  return (
    <Modal title="Serah terima dokumen pulang" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={async () => { if (await run({ action: 'deliver', version_id: v.id, ...f }, 'Serah terima tercatat')) onClose(); }}>Simpan</button></>}>
      <div className="dps-form">
        <div className="dps-form2">
          <label className="dps-f"><span>Penerima</span><select className="field" value={f.recipient} onChange={e => setF(x => ({ ...x, recipient: e.target.value }))}>{['PASIEN', 'KELUARGA', 'WALI', 'FASKES_RUJUKAN', 'PETUGAS_RM'].map(x => <option key={x} value={x}>{lbl(x).toLowerCase()}</option>)}</select></label>
          <label className="dps-f"><span>Hubungan (tanpa nama)</span><input className="field" value={f.relation} onChange={e => setF(x => ({ ...x, relation: e.target.value }))} placeholder="Mis. anak kandung" /></label>
        </div>
        <label className="dps-f"><span>Metode</span><select className="field" value={f.method} onChange={e => setF(x => ({ ...x, method: e.target.value }))}>{['CETAK', 'PHR', 'EMAIL', 'SATUSEHAT'].map(x => <option key={x}>{x}</option>)}</select></label>
        <div className="dps-f"><span>Dokumen</span><div className="dps-chips">{DOCS.map(d => <button key={d} type="button" className={f.documents.includes(d) ? 'on' : ''} onClick={() => tog(d)}>{d}</button>)}</div></div>
      </div>
    </Modal>
  );
}
function PrintDoc({ p }) {
  const v = p.version, h = v.header || {};
  return (
    <div className="dps-print" aria-hidden="true">
      <header><b>RSUD R.T. NOTOPURO SIDOARJO</b><h2>RESUME MEDIS PASIEN PULANG</h2></header>
      <table><tbody>
        <tr><td>Nama</td><td>{h.name}</td><td>No. RM</td><td>{h.mrn}</td></tr>
        <tr><td>Tgl lahir</td><td>{fmtD(h.birth_date)}</td><td>No. kunjungan</td><td>{h.encounter_number}</td></tr>
        <tr><td>Masuk</td><td>{fmtDT(h.admitted_at)}</td><td>Keluar</td><td>{h.discharged_at ? fmtDT(h.discharged_at) : '—'}</td></tr>
        <tr><td>Ruang</td><td>{(h.wards || []).join(' → ')}</td><td>Penjamin</td><td>{h.payer || '—'}</td></tr>
      </tbody></table>
      {SECTIONS.map(([k, l]) => v.sections?.[k] ? <section key={k}><h4>{k}. {l}</h4><pre>{v.sections[k]}</pre></section> : null)}
      <footer><div>Versi {v.version_no}{v.amendment_reason ? ` (addendum: ${v.amendment_reason})` : ''} · {v.status === 'FINAL' ? 'final' : v.status.toLowerCase()}<br />Hash: {v.sign_hash || '—'}</div>
        <div className="sig">Sidoarjo, {v.signed_at ? fmtD(v.signed_at) : '—'}<br />DPJP<br /><br /><br /><b>{v.signed_by_name || p.ctx?.dpjp || '—'}</b><br /><small>ditandatangani elektronik</small></div></footer>
    </div>
  );
}

/* ---------------- 07 Keluar & tindak lanjut ---------------- */
function Exit({ w, run, ctx }) {
  const W = w.can.plan || w.can.summary;
  const [f, setF] = useState({ kind: 'KONTROL', target: '', scheduled_date: '', instruction: '', clinic_code: '' });
  const [sk, setSk] = useState(null);
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  const final = ['FINAL', 'AMENDED'].includes(w.summary?.status);
  const add = async () => {
    const body = { action: 'fu_add', ...f, target: f.kind === 'KONTROL' && f.clinic_code ? w.clinics.find(c => c.code === f.clinic_code)?.name : f.target };
    const r = await run(body, 'Rencana tindak lanjut tersimpan');
    if (r) { if (f.kind === 'KONTROL' && f.clinic_code && f.scheduled_date) await run({ action: 'fu_skdp', id: r.id, clinic_code: f.clinic_code }, 'SKDP diterbitkan'); setF(x => ({ ...x, target: '', scheduled_date: '', instruction: '' })); }
  };
  return (
    <div className="dps-stack">
      <section className="card dps-sec">
        <h4><Truck size={16} /> Rencana tindak lanjut <small>kontrol · rujukan · rehabilitasi · home care</small></h4>
        {w.followups.length ? <ul className="dps-bar">{w.followups.map(x => <li key={x.id}>
          <div><b>{lbl(x.kind).toLowerCase()} — {x.target}</b> <Pill tone={x.status === 'DONE' ? 'ok' : x.status === 'NO_SHOW' ? 'danger' : 'info'}>{st(x.status)}</Pill>
            <p>{x.scheduled_date ? fmtD(x.scheduled_date) : 'tanggal belum ditentukan'}{x.letter_number && ` · SKDP ${x.letter_number}`}{x.instruction && ` · ${x.instruction}`}</p></div>
          {W && <div className="dps-bar-a">
            {x.kind === 'KONTROL' && !x.letter_id && x.scheduled_date && <button className="btn sm" onClick={() => setSk(x)}>Terbitkan SKDP</button>}
            {['PLANNED', 'SCHEDULED'].includes(x.status) && !w.episode.active && <><button className="btn sm" onClick={() => run({ action: 'fu_update', id: x.id, status: 'DONE' }, 'Ditandai terlaksana')}>Terlaksana</button>
              <button className="btn sm" onClick={() => run({ action: 'fu_update', id: x.id, status: 'NO_SHOW' }, 'Ditandai tidak hadir')}>Tidak hadir</button></>}
            {['PLANNED', 'SCHEDULED'].includes(x.status) && <button className="link danger" onClick={() => confirm('Batalkan rencana ini?') && run({ action: 'fu_update', id: x.id, status: 'CANCELLED' }, 'Dibatalkan')}>Batalkan</button>}
          </div>}
        </li>)}</ul> : <p className="muted small">Belum ada rencana tindak lanjut.</p>}
        {w.letters.filter(l => !w.followups.some(x => x.letter_number === l.letter_number)).length > 0 && <p className="small muted">SKDP lain episode ini: {w.letters.filter(l => !w.followups.some(x => x.letter_number === l.letter_number)).map(l => `${l.letter_number} (${l.clinic_name}, ${fmtD(l.control_date)})`).join(' · ')}</p>}
        {W && <div className="dps-fu">
          <label className="dps-f"><span>Jenis</span><select className="field" value={f.kind} onChange={set('kind')}>{['KONTROL', 'RUJUKAN', 'REHAB', 'HOMECARE', 'PERIKSA', 'LAIN'].map(x => <option key={x} value={x}>{lbl(x).toLowerCase()}</option>)}</select></label>
          {f.kind === 'KONTROL' ? <label className="dps-f"><span>Poli kontrol</span><select className="field" value={f.clinic_code} onChange={set('clinic_code')}><option value="">Pilih poli…</option>{w.clinics.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
            : <label className="dps-f"><span>Tujuan</span><input className="field" value={f.target} onChange={set('target')} placeholder="Faskes / layanan" /></label>}
          <label className="dps-f"><span>Tanggal</span><input type="date" className="field" min={today()} value={f.scheduled_date} onChange={set('scheduled_date')} /></label>
          <label className="dps-f span"><span>Instruksi</span><input className="field" value={f.instruction} onChange={set('instruction')} placeholder="Mis. bawa hasil lab, puasa 8 jam" /></label>
          <button className="btn primary" disabled={f.kind === 'KONTROL' ? !f.clinic_code : !f.target} onClick={add}><Plus size={15} /> Tambah{f.kind === 'KONTROL' && f.scheduled_date ? ' + SKDP' : ''}</button>
        </div>}
      </section>
      {!final && <p className="dps-alert warn"><AlertTriangle size={15} /> Resume pulang belum disahkan DPJP{w.settings.require_summary_before_discharge ? ' — status pulang tidak dapat disimpan sebelum resume final.' : '. Selesaikan sebelum pasien meninggalkan ruangan (AKP 5.1).'}</p>}
      {w.readiness[0]?.decision !== 'APPROVED' && !w.discharge && <p className="dps-alert info"><Info size={15} /> Keputusan kesiapan DPJP belum tercatat di tahap Kesiapan.</p>}
      <Discharge {...ctx} />
      {sk && <Modal title={`Terbitkan SKDP — ${sk.target}`} onClose={() => setSk(null)} footer={<><button className="btn" onClick={() => setSk(null)}>Batal</button>
        <button className="btn primary" onClick={async () => { if (await run({ action: 'fu_skdp', id: sk.id, clinic_code: sk.clinic_code }, 'SKDP diterbitkan')) setSk(null); }}>Terbitkan</button></>}>
        <label className="dps-f"><span>Poli</span><select className="field" value={sk.clinic_code || ''} onChange={e => setSk(x => ({ ...x, clinic_code: e.target.value }))}><option value="">Sesuai poli asal</option>{w.clinics.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
        <p className="muted small">Tanggal kontrol {fmtD(sk.scheduled_date)}. Nomor SKDP dipakai saat pendaftaran kontrol (proteksi klaim JKN).</p>
      </Modal>}
    </div>
  );
}
