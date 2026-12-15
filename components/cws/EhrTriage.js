'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlarmClock, AlertTriangle, Baby, BadgeCheck, Check, CheckCircle2, HeartPulse, ChevronRight, ClipboardPen, History, Loader2, RefreshCw, ShieldAlert, Siren } from 'lucide-react';
import { api } from '@/lib/client';
import { suggest, dangerBand, gaFromLmp, eddFromLmp, obstetricFlags, ESI_LABEL, KIND_LABEL, PROF_LABEL } from '@/lib/triage';
import { useRealtime } from '@/lib/realtime-client';
import { Modal } from '@/components/ui';
import VitalsEntry from '../ews/VitalsEntry';

/* Triase & Retriage IGD (v0.87.0; tata letak berlangkah + panel hasil v0.89.0) — tab Triase di EHR kunjungan IGD + pita pengingat di bawah header.
   Form satu layar berlangkah A–D (ESI): langkah yang sudah memutuskan level menyembunyikan langkah berikutnya.
   Saran level dihitung di perangkat dengan mesin yang sama dengan server (lib/triage.js). Prefix CSS: tr- */

const tm = s => (s ? new Date(s).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) : '');
const dt = s => (s ? `${new Date(s).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short' })} ${tm(s)}` : '');
const mins = m => (m < 60 ? `${m} mnt` : `${Math.floor(m / 60)} j ${m % 60} mnt`);
const untilMin = s => Math.round((new Date(s) - Date.now()) / 60000);

/* Data triase satu episode IGD (dimuat hanya bila kunjungan IGD) */
export function useTriage(id, enabled) {
  const [t, setT] = useState(null);
  const load = useCallback(() => (enabled ? api(`/api/cws/encounters/${id}/triage`, 'GET', undefined, { background: true }).then(setT).catch(() => setT(null)) : null), [id, enabled]);
  useEffect(() => { load(); }, [load]);
  useRealtime(['ehr', 'worklist'], () => { if (enabled && !document.hidden) load(); }, { ref: id, wait: 800 });
  // hitung mundur retriage tetap bergerak tanpa muat ulang
  const [, tick] = useState(0);
  useEffect(() => { if (!enabled) return; const i = setInterval(() => tick(x => x + 1), 30000); return () => clearInterval(i); }, [enabled]);
  return [t, load];
}

/* Pita di bawah header EHR: belum dikaji / retriage jatuh tempo / menunggu verifikasi dokter */
export function TriageBanner({ t, onOpen, active }) {
  if (!t || t.closed || active) return null;
  if (!t.current) return (
    <button type="button" className="tr-band need" onClick={onOpen}>
      <Siren size={18} aria-hidden="true" /><span><b>Belum ditriase.</b> {t.provisional_level ? `Level sementara dari pendaftaran ESI ${t.provisional_level}. ` : ''}Mulai pengkajian triase (sekitar 1 menit).</span><ChevronRight size={16} aria-hidden="true" /></button>);
  if (t.due_at && untilMin(t.due_at) <= 0) return (
    <button type="button" className="tr-band late" onClick={onOpen}>
      <AlarmClock size={18} aria-hidden="true" /><span><b>Retriage jatuh tempo {tm(t.due_at)}</b> (terlambat {mins(-untilMin(t.due_at))}). Kaji ulang pasien ESI {t.current.level}.</span><ChevronRight size={16} aria-hidden="true" /></button>);
  if (t.verify?.needed && t.can?.verify) return (
    <button type="button" className="tr-band verify" onClick={onOpen}>
      <BadgeCheck size={18} aria-hidden="true" /><span><b>Triase ESI {t.current.level} menunggu verifikasi dokter.</b> Ditetapkan {PROF_LABEL[t.current.profession]?.toLowerCase()} pukul {tm(t.current.assessed_at)}.</span><ChevronRight size={16} aria-hidden="true" /></button>);
  return null;
}

export function TriageTab({ id, d, t, reload, toast }) {
  const [mode, setMode] = useState(null); // 'form' | 'verify'
  useEffect(() => { if (t && !t.current && t.can?.write) setMode(m => m || 'form'); }, [t]);
  if (!t) return <div className="ehr-card"><p className="muted"><Loader2 size={15} className="spin" /> Memuat triase…</p></div>;
  const cfg = t.rule.config;
  const cur = t.current;
  const done = () => { setMode(null); reload(); };
  return (
    <div className="ehr-stack tr">
      <TriageNow t={t} cfg={cfg} onRetriage={() => setMode('form')} onVerify={() => setMode('verify')} busy={!!mode} />
      {mode === 'form' && <TriageForm id={id} d={d} t={t} cfg={cfg} reload={reload} retriage={!!cur} toast={toast} onCancel={cur ? () => setMode(null) : null} onSaved={done} />}
      {mode === 'verify' && <VerifyForm id={id} t={t} cfg={cfg} toast={toast} onCancel={() => setMode(null)} onSaved={done} />}
      <TriageHistory t={t} cfg={cfg} />
      {!t.rule.approved && <p className="tr-rule muted small"><ShieldAlert size={13} aria-hidden="true" /> Aturan triase {t.rule.version_label}: usulan awal, menunggu pengesahan Komite Medik & Keperawatan.</p>}
    </div>);
}

/* Kartu level saat ini */
function TriageNow({ t, cfg, onRetriage, onVerify, busy }) {
  const cur = t.current;
  if (!cur) return (
    <section className="ehr-card tr-now empty">
      <span className="tr-big esi-0">–</span>
      <div className="tr-now-b"><h3>Belum ada pengkajian triase</h3>
        <p className="muted small">{t.provisional_level ? `Level sementara dari pendaftaran: ESI ${t.provisional_level}. ` : ''}{t.can.write ? 'Isi form di bawah; saran level muncul otomatis.' : 'Triase diisi oleh dokter, perawat, atau bidan IGD.'}</p></div>
    </section>);
  const lv = cfg.levels?.[cur.level] || {};
  const due = t.due_at ? untilMin(t.due_at) : null;
  const area = (cfg.areas || []).find(a => a[0] === cur.area)?.[1];
  return (
    <section className={`ehr-card tr-now esi-${cur.level}`}>
      <span className={`tr-big esi-${cur.level}`} aria-label={`ESI ${cur.level}`}>{cur.level}</span>
      <div className="tr-now-b">
        <h3>ESI {cur.level} · {ESI_LABEL[cur.level]} <span className="tr-cat">Zona {lv.color}</span>{lv.response_min > 0 && <span className="tr-cat">Respons ≤ {lv.response_min} mnt</span>}{area && <span className="tr-cat">{area}</span>}</h3>
        <p className="small">{KIND_LABEL[cur.kind]} oleh {PROF_LABEL[cur.profession]?.toLowerCase()} <b>{cur.created_by_name}</b> · {dt(cur.assessed_at)}</p>
        <div className="tr-now-tags">
          {t.verify.needed ? <span className="tr-tag warn"><BadgeCheck size={12} aria-hidden="true" /> Menunggu verifikasi dokter</span>
            : <span className="tr-tag ok"><CheckCircle2 size={12} aria-hidden="true" /> Diverifikasi {t.verify.verified?.created_by_name}</span>}
          {t.closed ? <span className="tr-tag">{t.closed} · retriage berhenti</span>
            : cur.level === 1 ? <span className="tr-tag">Respons segera · pemantauan kontinu</span>
              : due != null && <span className={`tr-tag ${due < 0 ? 'bad' : ''}`}><AlarmClock size={12} aria-hidden="true" /> {due < 0 ? `Retriage terlambat ${mins(-due)}` : `Retriage ${tm(t.due_at)} (${mins(due)} lagi)`}</span>}
        </div>
      </div>
      {!busy && <div className="tr-now-act">
        {t.can.write && <button type="button" className="btn primary" onClick={onRetriage}><RefreshCw size={15} /> Retriage sekarang</button>}
        {t.can.verify && t.verify.needed && <button type="button" className="btn" onClick={onVerify}><BadgeCheck size={15} /> Verifikasi</button>}
      </div>}
    </section>);
}

/* Chip pilihan ganda */
/* Segmen pilihan tunggal kecil */
function Seg({ label, value, options, onChange }) {
  return <div className="tr-ob-f"><span>{label}</span><div className="tr-chips" role="radiogroup" aria-label={label}>{options.map(([v, l]) => (
    <button key={v} type="button" role="radio" aria-checked={value === v} className={`tr-chip${value === v ? ' on' : ''}`} onClick={() => onChange(value === v ? null : v)}>{l}</button>))}</div></div>;
}
const NumF = ({ label, value, onChange, unit, min, max, step }) => (
  <label className="tr-ob-n"><span>{label}</span><span className="tr-in"><input type="number" inputMode="numeric" min={min} max={max} step={step} value={value ?? ''} onChange={e => onChange(e.target.value)} />{unit && <small>{unit}</small>}</span></label>);

/* Bagian obstetri (bidan · PONEK): status kehamilan/nifas, riwayat G-P-A, usia kehamilan, janin, persalinan, perdarahan */
function ObstetricStep({ n, state, summary, cfg, ob, vitals, bidan, retriage, onChange }) {
  const o = cfg.obstetric || {};
  const ga = ob.lmp ? gaFromLmp(ob.lmp) : null;
  const flags = obstetricFlags(cfg, { ...ob, ga: ob.ga !== '' && ob.ga != null ? ob.ga : ga }, vitals);
  const on = ['hamil', 'nifas'].includes(ob.status);
  return (
    <Step id="tg-o" n={n} state={state} summary={summary} title={<><Baby size={15} aria-hidden="true" /> Obstetri {bidan && !retriage && <span className="tr-req">wajib diisi bidan</span>}</>} hint="Pasien perempuan usia reproduksi · PONEK">
      <div className="tr-ob">
      <Seg label="Status" value={ob.status} options={[['hamil', 'Hamil'], ['nifas', `Nifas (≤ ${o.postpartum_days || 42} hari)`], ['tidak', 'Tidak hamil / nifas']]} onChange={v => onChange({ status: v || '' })} />
      {on && <>
        <div className="tr-ob-grid">
          <NumF label="G" value={ob.g} min={0} max={20} onChange={v => onChange({ g: v })} />
          <NumF label="P" value={ob.p} min={0} max={20} onChange={v => onChange({ p: v })} />
          <NumF label="A" value={ob.a} min={0} max={20} onChange={v => onChange({ a: v })} />
          {ob.status === 'hamil' ? <>
            <label className="tr-ob-n wide"><span>HPHT</span><span className="tr-in"><input type="date" value={ob.lmp || ''} onChange={e => onChange({ lmp: e.target.value, ga: gaFromLmp(e.target.value) ?? ob.ga })} /></span></label>
            <NumF label="Usia kehamilan" unit="minggu" value={ob.ga ?? ''} min={0} max={44} step={0.1} onChange={v => onChange({ ga: v })} />
            <NumF label="DJJ" unit="/mnt" value={ob.fhr} min={50} max={240} onChange={v => onChange({ fhr: v })} />
          </> : <NumF label="Hari pascapersalinan" value={ob.pp_days} min={0} max={42} onChange={v => onChange({ pp_days: v })} />}
        </div>
        {ob.status === 'hamil' && ob.lmp && <p className="muted small tr-ob-edd">Taksiran persalinan (Naegele): <b>{eddFromLmp(ob.lmp)}</b>{ga != null ? ` · UK dari HPHT ${ga} minggu` : ''}</p>}
        {ob.status === 'hamil' && <>
          <Seg label="Gerak janin" value={ob.fm} options={[['normal', 'Normal'], ['berkurang', 'Berkurang'], ['tidak', 'Tidak dirasakan']]} onChange={v => onChange({ fm: v })} />
          <Seg label="Kontraksi" value={ob.contraction} options={[['none', 'Tidak ada'], ['irregular', 'Tidak teratur'], ['regular', 'Teratur']]} onChange={v => onChange({ contraction: v })} />
          {ob.contraction === 'regular' && <div className="tr-ob-grid"><NumF label="Frekuensi" unit="×/10 mnt" value={ob.contraction_per10} min={0} max={10} onChange={v => onChange({ contraction_per10: v })} /></div>}
          <Seg label="Ketuban" value={ob.membranes} options={[['intact', 'Utuh'], ['ruptured', 'Pecah']]} onChange={v => onChange({ membranes: v })} />
          {ob.membranes === 'ruptured' && <Seg label="Warna ketuban" value={ob.fluid} options={[['clear', 'Jernih'], ['green', 'Hijau (mekonium)'], ['bloody', 'Bercampur darah']]} onChange={v => onChange({ fluid: v })} />}
        </>}
        <Seg label="Perdarahan pervaginam" value={ob.bleeding} options={[['none', 'Tidak ada'], ['spotting', 'Bercak'], ['moderate', 'Aktif sedang'], ['heavy', 'Banyak']]} onChange={v => onChange({ bleeding: v })} />
        {flags.length > 0 && <p className="tr-callout amber"><AlertTriangle size={15} aria-hidden="true" /> {flags.join(' · ')} — minimal ESI 2, area PONEK.</p>}
        <p className="muted small">Tanda bahaya obstetri tambahan muncul di langkah ancaman nyawa dan risiko tinggi. TD sistolik ≥ {o.sbp_severe} atau diastolik ≥ {o.dbp_severe} mmHg dinilai otomatis dari tanda vital.</p>
      </>}
      </div>
    </Step>);
}

function Chips({ list, value, onChange, tone = '' }) {
  const on = new Set(value);
  return <div className="tr-chips">{list.map(([c, l]) => <button key={c} type="button" className={`tr-chip ${tone}${on.has(c) ? ' on' : ''}`} aria-pressed={on.has(c)}
    onClick={() => onChange(on.has(c) ? value.filter(x => x !== c) : [...value, c])}>{l}</button>)}</div>;
}

/* Pertanyaan ya/tidak besar: "Tidak ada" menutup langkah dengan satu ketukan, "Ada" membuka daftar temuan */
function YesNo({ label, value, onChange, tone }) {
  return (
    <div className="tg-yn" role="radiogroup" aria-label={label}>
      <button type="button" role="radio" aria-checked={value === 'no'} className={value === 'no' ? 'on no' : ''} onClick={() => onChange('no')}><CheckCircle2 size={16} aria-hidden="true" /> Tidak ada</button>
      <button type="button" role="radio" aria-checked={value === 'yes'} className={value === 'yes' ? `on yes ${tone}` : ''} onClick={() => onChange('yes')}><AlertTriangle size={16} aria-hidden="true" /> Ada</button>
    </div>);
}

/* Kartu satu langkah form: nomor/✓, judul, status, ringkasan */
function Step({ id, n, title, hint, state, summary, children }) {
  return (
    <section id={id} className={`tg-sec ${state}`} aria-labelledby={`${id}-h`}>
      <header>
        <i aria-hidden="true">{state === 'done' ? <Check size={14} /> : n}</i>
        <div><h4 id={`${id}-h`}>{title}</h4>{hint && <small>{hint}</small>}</div>
        {state === 'skip' ? <span className="tg-st skip">Tidak perlu</span> : state === 'done' ? <span className="tg-st done">{summary || 'Lengkap'}</span> : <span className="tg-st todo">Belum</span>}
      </header>
      {state !== 'skip' && <div className="tg-body">{children}</div>}
    </section>);
}

/* Status satu tanda vital terhadap ambang zona bahaya usia pasien */
function vitalFlag(k, v, z, cfg, days = null) {
  if (v === '' || v == null || !Number.isFinite(Number(v))) return null;
  const x = Number(v);
  if (k === 'hr' && z?.hr && x > z.hr) return ['bad', `> ${z.hr}`];
  if (k === 'rr' && z?.rr && x > z.rr) return ['bad', `> ${z.rr}`];
  if (k === 'spo2' && x < (cfg.spo2_min ?? 92)) return ['bad', `< ${cfg.spo2_min ?? 92}`];
  if (k === 'sbp' && x < 90) return ['bad', '< 90'];
  if (k === 'sbp' && x >= (cfg.obstetric?.sbp_severe ?? 160)) return ['warn', `≥ ${cfg.obstetric?.sbp_severe ?? 160}`];
  if (k === 'dbp' && x >= (cfg.obstetric?.dbp_severe ?? 110)) return ['warn', `≥ ${cfg.obstetric?.dbp_severe ?? 110}`];
  const it = cfg.infant_temp;
  if (k === 'temp' && it && days != null) { // bayi muda: ambang suhu sama dengan mesin saran (ESI 2)
    if (days < it.fever_days && x >= it.fever_c) return ['bad', `bayi < ${it.fever_days} hari ≥ ${it.fever_c} °C`];
    if (days < it.hypo_days && x < it.hypo_c) return ['bad', `bayi < ${it.hypo_days} hari < ${it.hypo_c} °C`];
  }
  if (k === 'temp' && (x >= 38 || x < 36)) return ['warn', x >= 38 ? 'demam' : 'hipotermia'];
  return ['ok', ''];
}

function TriageForm({ id, d, t, cfg, retriage, toast, onCancel, onSaved, reload }) {
  const prev = t.current;
  const [f, setF] = useState(() => ({ a: [], b: [], aAns: '', bAns: '', resources: null, complaint: retriage ? prev?.chief_complaint || '' : '',
    note: '', area: prev?.area || '', level: null, code: '', just: '',
    ob: retriage && prev?.answers?.ob ? { ...prev.answers.ob } : { status: '' } }));
  const [busy, setBusy] = useState(false);
  const [ttv, setTtv] = useState(false); // dialog Input TTV (komponen TTV & EWS yang sama)
  const set = p => setF(x => ({ ...x, ...p }));
  // TTV, ACVPU, GCS & nyeri: dari catatan TTV terakhir (≤ N menit) — tidak diinput ulang di triase
  const maxAge = Number(cfg.vitals_max_age_min || 30);
  const vs = d?.vitals?.[0] || null;
  const vsAge = vs ? Math.round((Date.now() - new Date(vs.measured_at).getTime()) / 60000) : null;
  const vsFresh = vs && vsAge <= maxAge ? vs : null;
  const vsNew = vsFresh && (!retriage || new Date(vsFresh.measured_at) > new Date(prev.assessed_at));
  const vsUse = vsNew ? vsFresh : null; // retriage hanya memakai TTV yang diukur sesudah triase terakhir (sama dengan aturan server)
  const vit = vsUse ? { sbp: vsUse.sbp, dbp: vsUse.dbp, hr: vsUse.hr, rr: vsUse.rr, temp: vsUse.temp, spo2: vsUse.spo2 } : {};
  const avpu = vsUse?.consciousness || '';
  const pain = vsUse?.pain ?? '';
  const gcs = vsUse && vsUse.gcs_e != null && vsUse.gcs_v != null && vsUse.gcs_m != null ? Number(vsUse.gcs_e) + Number(vsUse.gcs_v) + Number(vsUse.gcs_m) : '';
  const obOn = t.ob_eligible && ['hamil', 'nifas'].includes(f.ob.status);
  const ob = obOn ? f.ob : null;
  const s = useMemo(() => suggest(cfg, { a: f.a, b: f.b, avpu, pain, gcs, vitals: vit, resources: f.resources, ob }, { months: t.months, days: t.days }),
    [cfg, f.a, f.b, avpu, pain, gcs, vsUse?.id, f.resources, ob, t.months, t.days]); // eslint-disable-line react-hooks/exhaustive-deps
  const listA = [...(cfg.step_a || []), ...(obOn ? cfg.obstetric?.step_a || [] : [])];
  const listB = [...(cfg.step_b || []), ...(obOn ? cfg.obstetric?.step_b || [] : [])];
  const level = f.level ?? s.level;
  const diff = !!(s.level && level && level !== s.level);
  const stopA = s.step === 'A', stopB = s.step === 'B';
  const z = dangerBand(cfg, t.months);
  const minChars = cfg.override_min_chars || 15;
  const overrideOk = !diff || (f.code && f.just.trim().length >= minChars);
  // "Ada" tanpa temuan yang dipilih tidak boleh tersimpan sebagai "tidak ada" (saran level bisa terlalu rendah)
  const ynMiss = f.aAns === 'yes' && !f.a.length ? 'ancaman nyawa' : !stopA && f.bAns === 'yes' && !f.b.length ? 'risiko tinggi' : '';
  const canSave = !!level && overrideOk && !ynMiss;
  const lv = level ? cfg.levels?.[level] || {} : {};

  // Status tiap langkah → stepper & progres
  const aAns = f.a.length ? 'yes' : f.aAns;
  const bAns = f.b.length ? 'yes' : f.bAns;
  const vitDone = !!vsNew && ['hr', 'rr', 'spo2'].every(k => vit[k] != null);
  const obDone = !!f.ob.status && (f.ob.status !== 'hamil' || (f.ob.ga !== '' && f.ob.ga != null) || !!f.ob.lmp);
  const resN = Array.isArray(f.resources) ? f.resources.reduce((n, c) => n + ((cfg.resources || []).find(r => r[0] === c)?.[2] || 1), 0) : null;
  const steps = [
    { id: 'tg-a', label: 'Ancaman nyawa', done: aAns === 'no' || f.a.length > 0, summary: f.a.length ? `${f.a.length} temuan` : 'Tidak ada' },
    { id: 'tg-k', label: retriage ? 'Perubahan' : 'Keluhan', done: !!(retriage ? f.note.trim() : f.complaint.trim()), summary: retriage ? 'Tercatat' : f.complaint.trim().slice(0, 28) },
    { id: 'tg-v', label: 'Tanda vital', done: vitDone, summary: vsFresh ? `TTV ${tm(vsFresh.measured_at)}` : '' },
    ...(t.ob_eligible ? [{ id: 'tg-o', label: 'Obstetri', done: obDone, summary: f.ob.status === 'hamil' ? `Hamil${f.ob.ga ? ` ${f.ob.ga} mg` : ''}` : f.ob.status === 'nifas' ? 'Nifas' : 'Tidak hamil' }] : []),
    { id: 'tg-b', label: 'Risiko tinggi', skip: stopA, done: bAns === 'no' || f.b.length > 0, summary: f.b.length ? `${f.b.length} temuan` : 'Tidak ada' },
    { id: 'tg-c', label: 'Sumber daya', skip: stopA || stopB, done: resN != null, summary: resN === 0 ? 'Tidak ada' : `${resN} sumber daya` },
  ];
  const active = steps.filter(x => !x.skip);
  const doneN = active.filter(x => x.done).length;
  const nextStep = active.find(x => !x.done);
  const state = x => (x.skip ? 'skip' : x.done ? 'done' : x === nextStep ? 'now' : 'todo');
  const go = idx => { try { document.getElementById(idx)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch {} };

  const save = async () => {
    if (!level) { toast('Level belum ditentukan', 'Lengkapi langkah triase atau pilih level ESI.', 'warn'); return; }
    if (ynMiss) { toast('Temuan belum dipilih', `Anda menjawab "Ada" pada ${ynMiss}; pilih temuannya atau ubah ke "Tidak ada".`, 'warn'); return; }
    setBusy(true);
    try {
      const r = await api(`/api/cws/encounters/${id}/triage`, 'POST', { a: f.a, b: f.b, vital_sign_id: vsUse?.id || undefined, resources: f.resources, ob: t.ob_eligible && f.ob.status ? f.ob : undefined,
        chief_complaint: f.complaint, change_note: f.note, area: f.area, level, override_code: diff ? f.code : '', override_note: diff ? f.just : '' });
      toast(`${r.kind_label}: ESI ${r.level}`, r.next_due_at ? `Retriage berikutnya pukul ${tm(r.next_due_at)}.` : 'Pasien dipantau kontinu.', r.escalated ? 'warn' : 'ok');
      onSaved();
    } catch (e) { toast('Triase belum tersimpan', e.message, 'danger'); } finally { setBusy(false); }
  };
  const n = id2 => steps.findIndex(x => x.id === id2) + 1;
  const st = id2 => state(steps.find(x => x.id === id2));

  return (
    <section className="ehr-card tr-form tg">
      <header className="tg-head">
        <h3><ClipboardPen size={17} /> {retriage ? `Retriage (sebelumnya ESI ${prev.level})` : 'Triase awal'}</h3>
        <span className="tg-prog" aria-label={`${doneN} dari ${active.length} langkah selesai`}><i><em style={{ width: `${Math.round((doneN / Math.max(1, active.length)) * 100)}%` }} /></i>{doneN}/{active.length} langkah</span>
      </header>
      <ol className="tg-steps" aria-label="Langkah triase">{steps.map((x, i) => (
        <li key={x.id} className={state(x)}><button type="button" onClick={() => go(x.id)} disabled={x.skip}>
          <b aria-hidden="true">{x.done && !x.skip ? <Check size={12} /> : i + 1}</b><span>{x.label}<small>{x.skip ? 'Tidak perlu' : x.done ? x.summary : 'Belum'}</small></span></button></li>))}</ol>

      <div className="tg-grid">
        <div className="tg-main">
          <Step id="tg-a" n={n('tg-a')} state={st('tg-a')} summary={steps[0].summary} title="Perlu tindakan penyelamatan nyawa segera?" hint="Henti napas/jantung, jalan napas, syok, hipoksia berat, kejang, tidak responsif. ACVPU P/U dan GCS ≤ 8 dari TTV ikut dinilai otomatis">
            <YesNo label="Tanda ancaman nyawa" value={aAns} tone="red" onChange={v => set(v === 'no' ? { aAns: 'no', a: [] } : { aAns: 'yes' })} />
            {aAns === 'yes' && <Chips list={listA} value={f.a} onChange={a => set({ a })} tone="red" />}
            {aAns === 'yes' && !f.a.length && <small className="tr-warn"><AlertTriangle size={12} aria-hidden="true" /> Pilih minimal satu temuan.</small>}
            {stopA && <p className="tr-callout red"><Siren size={15} aria-hidden="true" /> ESI 1 — mulai resusitasi sekarang. Langkah lain boleh dilengkapi setelah pasien stabil.</p>}
          </Step>

          <Step id="tg-k" n={n('tg-k')} state={st('tg-k')} summary={steps[1].summary} title={retriage ? 'Apa yang berubah sejak triase terakhir?' : 'Keluhan utama'}>
            {!retriage && <div className="tr-chips">{(cfg.complaints || []).map(c => <button key={c} type="button" className={`tr-chip${f.complaint === c ? ' on' : ''}`} aria-pressed={f.complaint === c} onClick={() => set({ complaint: f.complaint === c ? '' : c })}>{c}</button>)}</div>}
            {retriage ? <textarea className="field" rows={2} maxLength={500} placeholder="Mis. sesak bertambah, nyeri berkurang setelah analgesik…" value={f.note} onChange={e => set({ note: e.target.value })} />
              : <input className="field" maxLength={300} placeholder="Pilih di atas atau ketik keluhan" value={f.complaint} onChange={e => set({ complaint: e.target.value })} />}
          </Step>

          <Step id="tg-v" n={n('tg-v')} state={st('tg-v')} summary={steps[2].summary} title="Tanda vital, kesadaran, GCS & nyeri" hint={`Diambil dari input TTV & EWS dan Pengkajian GCS/Nyeri yang sudah ada (≤ ${maxAge} menit). Ambang usia ini: nadi > ${z?.hr ?? '–'}, napas > ${z?.rr ?? '–'}, SpO₂ < ${cfg.spo2_min ?? 92}%`}>
            {vsFresh ? <>
              <p className="tg-src"><HeartPulse size={14} aria-hidden="true" /> TTV {tm(vsFresh.measured_at)} ({vsAge < 1 ? 'baru saja' : `${vsAge} mnt lalu`}){vsFresh.recorded_by_name ? ` · ${vsFresh.recorded_by_name}` : ''}{vsFresh.ews_score != null ? ` · ${vsFresh.ews_instrument || 'EWS'} ${vsFresh.ews_score}` : ''}</p>
              <div className="tg-vgrid">
                {[['sbp', 'TD', vsFresh.sbp != null ? `${vsFresh.sbp}/${vsFresh.dbp ?? '–'}` : null, 'mmHg'], ['hr', 'Nadi', vsFresh.hr, '/mnt'], ['rr', 'Napas', vsFresh.rr, '/mnt'], ['spo2', 'SpO₂', vsFresh.spo2, '%'], ['temp', 'Suhu', vsFresh.temp, '°C']].map(([k, l, v, u]) => {
                  const fl = vitalFlag(k, k === 'sbp' ? vsFresh.sbp : v, z, cfg, t.days) || (k === 'sbp' && vitalFlag('dbp', vsFresh.dbp, z, cfg)?.[0] === 'warn' ? vitalFlag('dbp', vsFresh.dbp, z, cfg) : null);
                  return <div key={k} className={`tg-v ${v == null ? 'none' : fl ? `vf-${fl[0]}` : ''}`}><span>{l}{['hr', 'rr', 'spo2'].includes(k) && v == null && <em className="tg-req">wajib</em>}</span><b>{v ?? '–'}{v != null && <small> {u}</small>}</b>{fl && fl[1] && <small className="tg-vf">{fl[0] === 'bad' ? 'Zona bahaya' : 'Perhatikan'} {fl[1]}</small>}</div>; })}
                <div className={`tg-v ${!avpu ? 'none' : 'PU'.includes(avpu) ? 'vf-bad' : 'CV'.includes(avpu) ? 'vf-warn' : 'vf-ok'}`}><span>ACVPU</span><b>{avpu || '–'}</b>{avpu && avpu !== 'A' && <small className="tg-vf">{'PU'.includes(avpu) ? '→ ESI 1' : '→ ESI 2'}</small>}</div>
                <div className={`tg-v ${gcs === '' ? 'none' : gcs <= (cfg.gcs_critical ?? 8) ? 'vf-bad' : 'vf-ok'}`}><span>GCS</span><b>{gcs === '' ? '–' : gcs}</b>{gcs !== '' && gcs <= (cfg.gcs_critical ?? 8) && <small className="tg-vf">→ ESI 1</small>}</div>
                <div className={`tg-v ${pain === '' ? 'none' : Number(pain) >= (cfg.pain_high ?? 7) ? 'vf-warn' : 'vf-ok'}`}><span>Nyeri</span><b>{pain === '' ? '–' : pain}{pain !== '' && <small> /10</small>}</b>{pain !== '' && Number(pain) >= (cfg.pain_high ?? 7) && <small className="tg-vf">→ ESI 2</small>}</div>
              </div>
              {retriage && !vsNew && <p className="tr-callout amber"><AlertTriangle size={15} aria-hidden="true" /> TTV ini diukur sebelum triase terakhir, jadi tidak dipakai untuk retriage. Ukur TTV baru, atau tulis catatan perubahan kondisi.</p>}
            </> : <p className="tg-empty">{vs ? `TTV terakhir ${tm(vs.measured_at)} (${vsAge} mnt lalu) sudah lebih dari ${maxAge} menit.` : 'Belum ada TTV pada kunjungan ini.'} Ukur TTV sekarang; hasilnya langsung dipakai untuk triase dan tersimpan ke TTV & EWS.</p>}
            {t.can.write && <div className="tg-vact"><button type="button" className={`btn${vsNew ? '' : ' primary'}`} onClick={() => setTtv(true)}><HeartPulse size={15} aria-hidden="true" /> {vsFresh ? 'Ukur ulang TTV' : 'Input TTV'}</button>
              <small className="muted">GCS & nyeri diisi lewat bagian "GCS, nyeri, BB/TB" di dalam input TTV (form Pengkajian yang sama).</small></div>}
            {ttv && <Modal title={<span className="vx-title"><HeartPulse size={18} aria-hidden="true" /> Input Tanda Vital</span>} onClose={() => setTtv(false)} wide footer={false}>
              <VitalsEntry id={id} d={d} last={vs} toast={toast} inModal reload={reload} onCancel={() => setTtv(false)} onSaved={() => { setTtv(false); reload?.(); }} /></Modal>}
          </Step>

          {t.ob_eligible && <ObstetricStep n={n('tg-o')} state={st('tg-o')} summary={steps.find(x => x.id === 'tg-o').summary} cfg={cfg} ob={f.ob} vitals={vit} bidan={t.profession === 'bidan'} retriage={retriage}
            onChange={o => setF(x => ({ ...x, ob: { ...x.ob, ...o }, area: o.status && ['hamil', 'nifas'].includes(o.status) && !x.area ? 'ponek' : x.area }))} />}

          <Step id="tg-b" n={n('tg-b')} state={st('tg-b')} summary={steps.find(x => x.id === 'tg-b').summary} title="Situasi risiko tinggi?" hint="Pasien yang tidak boleh menunggu: nyeri dada, stroke, sepsis, bingung akut, nyeri berat…">
            <YesNo label="Situasi risiko tinggi" value={bAns} tone="amber" onChange={v => set(v === 'no' ? { bAns: 'no', b: [] } : { bAns: 'yes' })} />
            {bAns === 'yes' && <Chips list={listB} value={f.b} onChange={b => set({ b })} tone="amber" />}
            {bAns === 'yes' && !f.b.length && <small className="tr-warn"><AlertTriangle size={12} aria-hidden="true" /> Pilih minimal satu temuan.</small>}
            {stopB && <p className="tr-callout amber"><AlertTriangle size={15} aria-hidden="true" /> ESI 2 — pasien tidak boleh menunggu; segera ke dokter.</p>}
          </Step>

          <Step id="tg-c" n={n('tg-c')} state={st('tg-c')} summary={steps.find(x => x.id === 'tg-c').summary} title="Berapa sumber daya yang diperkirakan?" hint="Pemeriksaan fisik, obat oral, dan resep tidak dihitung">
            <div className="tr-chips">
              <button type="button" className={`tr-chip${Array.isArray(f.resources) && !f.resources.length ? ' on' : ''}`} aria-pressed={Array.isArray(f.resources) && !f.resources.length} onClick={() => set({ resources: [] })}>Tidak ada</button>
              {(cfg.resources || []).map(([c, l, w]) => { const on = (f.resources || []).includes(c); return (
                <button key={c} type="button" className={`tr-chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => set({ resources: on ? f.resources.filter(x => x !== c) : [...(f.resources || []), c] })}>{l}{w > 1 ? ' (+2)' : ''}</button>); })}
            </div>
            {resN != null && <p className="tg-count">{resN === 0 ? 'Tanpa sumber daya → ESI 5' : resN === 1 ? '1 sumber daya → ESI 4' : `${resN} sumber daya → ESI 3 (cek zona bahaya)`}</p>}
            {(cfg.resources_zero || []).length > 0 && <details className="tr-zero small"><summary>Yang tidak dihitung</summary>{cfg.resources_zero.join(' · ')}</details>}
          </Step>
        </div>

        <aside className="tg-side" id="tg-hasil" aria-label="Hasil triase">
          <div className={`tg-res esi-${s.level || 0}`}>
            <span className="tg-res-k">Saran sistem</span>
            <div className="tr-sug"><span className={`tr-big sm esi-${s.level || 0}`}>{s.level || '?'}</span>
              <div><b>{s.level ? `ESI ${s.level} · ${ESI_LABEL[s.level]}` : 'Belum tersedia'}</b>
                <small>{s.level ? `Zona ${cfg.levels?.[s.level]?.color || ''}${cfg.levels?.[s.level]?.response_min > 0 ? ` · respons ≤ ${cfg.levels[s.level].response_min} mnt` : ' · respons segera'}` : nextStep ? `Lanjutkan langkah "${nextStep.label}".` : 'Lengkapi langkah triase.'}</small></div></div>
            {s.level && s.reasons.length > 0 && <ul className="tg-why">{s.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>}
            {!s.complete && s.level && <small className="tr-warn"><AlertTriangle size={12} aria-hidden="true" /> Nadi, napas, dan SpO₂ belum lengkap — zona bahaya belum dinilai.</small>}
          </div>

          <div className="tg-fin">
            <h4>Level akhir {f.level && f.level !== s.level && <button type="button" className="link small" onClick={() => set({ level: null, code: '', just: '' })}>kembali ke saran</button>}</h4>
            <div className="esi-seg" role="radiogroup" aria-label="Level ESI akhir">{[1, 2, 3, 4, 5].map(k => (
              <button key={k} type="button" role="radio" aria-checked={level === k} className={`esi-${k}${level === k ? ' on' : ''}`} onClick={() => set({ level: k })}><b>{k}</b><span>{cfg.levels?.[k]?.color || ESI_LABEL[k]}</span></button>))}</div>
            {diff && <OverrideFields cfg={cfg} from={s.level} code={f.code} just={f.just} onChange={set} />}
            <h4>Area tujuan</h4>
            <div className="tr-chips">{(cfg.areas || []).map(([c, l]) => <button key={c} type="button" className={`tr-chip${f.area === c ? ' on' : ''}`} aria-pressed={f.area === c} onClick={() => set({ area: f.area === c ? '' : c })}>{l}</button>)}</div>
            {level && <p className="tg-next small">{level === 1 ? 'ESI 1: pemantauan kontinu, tanpa jadwal retriage.' : `Retriage berikutnya ${lv.retriage_min} mnt setelah disimpan.`}</p>}
            <div className="tr-actions">
              {onCancel && <button type="button" className="btn" onClick={onCancel} disabled={busy}>Batal</button>}
              <button type="button" className="btn primary" onClick={save} disabled={busy || !canSave}>{busy ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />} Simpan {retriage ? 'retriage' : 'triase'}{level ? ` · ESI ${level}` : ''}</button>
            </div>
            {ynMiss ? <small className="tr-warn">Pilih temuan {ynMiss} (Anda menjawab "Ada") sebelum menyimpan.</small>
              : level && !overrideOk && <small className="tr-warn">Lengkapi alasan override untuk menyimpan.</small>}
          </div>
        </aside>
      </div>

      {/* Dok ponsel: saran level selalu terlihat, satu ketukan ke hasil */}
      <div className={`tg-dock esi-${level || 0}`}>
        <span className={`tr-big sm esi-${level || 0}`}>{level || '?'}</span>
        <span className="tg-dock-t"><b>{level ? `ESI ${level} · ${cfg.levels?.[level]?.color || ''}` : 'Saran belum ada'}</b><small>{doneN}/{active.length} langkah{nextStep ? ` · berikutnya: ${nextStep.label}` : ' · siap disimpan'}</small></span>
        {nextStep || !canSave
          ? <button type="button" className="btn primary" onClick={() => go(nextStep ? nextStep.id : 'tg-hasil')}>{nextStep ? 'Lanjut' : 'Ke hasil'} <ChevronRight size={15} aria-hidden="true" /></button>
          : <button type="button" className="btn primary" onClick={save} disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />} Simpan</button>}
      </div>
    </section>);
}

/* Override terkontrol: kode alasan + justifikasi klinis minimal N karakter (audit STARKES AKP) */
function OverrideFields({ cfg, from, code, just, onChange }) {
  const min = cfg.override_min_chars || 15;
  return (
    <div className="tr-reason">
      <span>Override dari ESI {from}: kode alasan & justifikasi klinis wajib</span>
      <select className="field" value={code} onChange={e => onChange({ code: e.target.value })} aria-label="Kode alasan override">
        <option value="">Pilih kode alasan…</option>{(cfg.override_reasons || []).map(r => <option key={r} value={r}>{r}</option>)}</select>
      <textarea className="field" rows={2} maxLength={280} placeholder={`Justifikasi klinis (minimal ${min} karakter)`} value={just} onChange={e => onChange({ just: e.target.value })} />
      {just.trim().length < min && <small className="tr-warn">{min - just.trim().length} karakter lagi</small>}
    </div>);
}

function VerifyForm({ id, t, cfg, toast, onCancel, onSaved }) {
  const cur = t.current;
  const [level, setLevel] = useState(cur.level);
  const [ov, setOv] = useState({ code: '', just: '' });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const diff = level !== cur.level;
  const save = async () => {
    setBusy(true);
    try {
      const r = await api(`/api/cws/encounters/${id}/triage`, 'POST', { verify: true, level, override_code: diff ? ov.code : '', override_note: diff ? ov.just : '', change_note: note });
      toast('Triase diverifikasi', `ESI ${r.level}${r.level !== cur.level ? ` (sebelumnya ESI ${cur.level})` : ''}.`, 'ok'); onSaved();
    } catch (e) { toast('Verifikasi belum tersimpan', e.message, 'danger'); } finally { setBusy(false); }
  };
  return (
    <section className="ehr-card tr-form">
      <header><h3><BadgeCheck size={17} /> Verifikasi dokter</h3><span className="muted small">Setujui atau ubah level yang ditetapkan {PROF_LABEL[cur.profession]?.toLowerCase()}</span></header>
      <div className="esi-seg" role="radiogroup" aria-label="Level ESI">{[1, 2, 3, 4, 5].map(k => (
        <button key={k} type="button" role="radio" aria-checked={level === k} className={`esi-${k}${level === k ? ' on' : ''}`} onClick={() => setLevel(k)}><b>{k}</b><span>{ESI_LABEL[k]}</span></button>))}</div>
      {diff && <OverrideFields cfg={cfg} from={cur.level} code={ov.code} just={ov.just} onChange={p => setOv(o => ({ ...o, ...p }))} />}
      <textarea className="field" rows={2} maxLength={500} placeholder="Catatan (opsional): diagnosis kerja awal, rencana awal" value={note} onChange={e => setNote(e.target.value)} />
      <div className="tr-actions">
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>Batal</button>
        <button type="button" className="btn primary" onClick={save} disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <BadgeCheck size={15} />} {level === cur.level ? `Setujui ESI ${level}` : `Ubah ke ESI ${level}`}</button>
      </div>
    </section>);
}

const obLine = o => [o.status === 'hamil' ? 'Hamil' : 'Nifas', [o.g, o.p, o.a].some(v => v != null) ? `G${o.g ?? '-'}P${o.p ?? '-'}A${o.a ?? '-'}` : '',
  o.ga != null ? `UK ${o.ga} mg` : '', o.pp_days != null ? `hari ke-${o.pp_days}` : '', o.fhr != null ? `DJJ ${o.fhr}` : '',
  o.bleeding && o.bleeding !== 'none' ? `perdarahan ${{ spotting: 'bercak', moderate: 'aktif', heavy: 'banyak' }[o.bleeding]}` : ''].filter(Boolean).join(' · ');

function TriageHistory({ t, cfg }) {
  const h = t.history;
  if (!h.length) return null;
  return (
    <section className="ehr-card tr-hist">
      <header><h3><History size={17} /> Riwayat triase</h3><span className="muted small">{h.length} catatan</span></header>
      <div className="tr-trail" aria-label="Jejak level ESI">{h.map((x, i) => (
        <span key={x.id} className="tr-trail-i">{i > 0 && <ChevronRight size={13} aria-hidden="true" />}<span className={`wl-esi esi-${x.level}`} title={`${KIND_LABEL[x.kind]} ${tm(x.assessed_at)}`}>{x.level}</span><small>{tm(x.assessed_at)}</small></span>))}</div>
      <ol className="tr-list">{[...h].reverse().map(x => (
        <li key={x.id}>
          <span className={`wl-esi esi-${x.level}`}>{x.level}</span>
          <div>
            <b>{KIND_LABEL[x.kind]} · ESI {x.level}{x.level_suggested && x.level_suggested !== x.level ? ` (saran ESI ${x.level_suggested})` : ''}</b>
            <small>{PROF_LABEL[x.profession]} {x.created_by_name} · {dt(x.assessed_at)}{x.area ? ` · ${(cfg.areas || []).find(a => a[0] === x.area)?.[1] || x.area}` : ''}</small>
            {x.chief_complaint && x.kind === 'initial' && <small>Keluhan: {x.chief_complaint}</small>}
            {['hamil', 'nifas'].includes(x.answers?.ob?.status) && <small>Obstetri: {obLine(x.answers.ob)}</small>}
            {x.result?.reasons?.length > 0 && x.kind !== 'verify' && <small>Dasar: {x.result.reasons.join(' · ')}</small>}
            {x.result?.ews?.score != null && x.kind !== 'verify' && <small>EWS {x.result.ews.score}</small>}
            {x.override_reason && <small className="tr-warn">Override: {x.override_reason}</small>}
            {x.change_note && <small>Catatan: {x.change_note}</small>}
          </div>
        </li>))}</ol>
    </section>);
}
