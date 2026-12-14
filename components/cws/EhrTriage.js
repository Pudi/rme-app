'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlarmClock, AlertTriangle, Baby, BadgeCheck, CheckCircle2, ChevronRight, ClipboardPen, History, Loader2, RefreshCw, ShieldAlert, Siren } from 'lucide-react';
import { api } from '@/lib/client';
import { suggest, gaFromLmp, eddFromLmp, obstetricFlags, ESI_LABEL, KIND_LABEL, PROF_LABEL } from '@/lib/triage';
import { useRealtime } from '@/lib/realtime-client';

/* Triase & Retriage IGD (v0.87.0) — tab Triase di EHR kunjungan IGD + pita pengingat di bawah header.
   Form satu layar berlangkah A–D (ESI): langkah yang sudah memutuskan level menyembunyikan langkah berikutnya.
   Saran level dihitung di perangkat dengan mesin yang sama dengan server (lib/triage.js). Prefix CSS: tr- */

const AVPU = [['A', 'Sadar'], ['C', 'Bingung baru'], ['V', 'Respons suara'], ['P', 'Respons nyeri'], ['U', 'Tidak respons']];
const VITALS = [['sbp', 'TD sistolik', 'mmHg'], ['dbp', 'TD diastolik', 'mmHg'], ['hr', 'Nadi', '/mnt'], ['rr', 'Napas', '/mnt'], ['spo2', 'SpO₂', '%'], ['temp', 'Suhu', '°C']];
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
      {mode === 'form' && <TriageForm id={id} d={d} t={t} cfg={cfg} retriage={!!cur} toast={toast} onCancel={cur ? () => setMode(null) : null} onSaved={done} />}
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
function ObstetricStep({ cfg, ob, vitals, bidan, retriage, onChange }) {
  const o = cfg.obstetric || {};
  const ga = ob.lmp ? gaFromLmp(ob.lmp) : null;
  const flags = obstetricFlags(cfg, { ...ob, ga: ob.ga !== '' && ob.ga != null ? ob.ga : ga }, vitals);
  const on = ['hamil', 'nifas'].includes(ob.status);
  return (
    <div className="tr-step tr-ob"><h4><i><Baby size={13} aria-hidden="true" /></i> Obstetri {bidan && !retriage ? <span className="tr-req">wajib diisi bidan</span> : <span className="muted small">— pasien perempuan usia reproduksi</span>}</h4>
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
        <p className="muted small">Tanda bahaya obstetri tambahan muncul di langkah A dan B. TD sistolik ≥ {o.sbp_severe} atau diastolik ≥ {o.dbp_severe} mmHg dinilai otomatis dari tanda vital.</p>
      </>}
    </div>);
}

function Chips({ list, value, onChange, tone = '' }) {
  const on = new Set(value);
  return <div className="tr-chips">{list.map(([c, l]) => <button key={c} type="button" className={`tr-chip ${tone}${on.has(c) ? ' on' : ''}`} aria-pressed={on.has(c)}
    onClick={() => onChange(on.has(c) ? value.filter(x => x !== c) : [...value, c])}>{l}</button>)}</div>;
}

function TriageForm({ id, d, t, cfg, retriage, toast, onCancel, onSaved }) {
  const prev = t.current;
  const [f, setF] = useState(() => ({ a: [], b: [], avpu: '', pain: '', vitals: {}, resources: null, complaint: retriage ? prev?.chief_complaint || '' : '',
    note: '', area: prev?.area || '', level: null, code: '', just: '', gcs: '',
    ob: retriage && prev?.answers?.ob ? { ...prev.answers.ob } : { status: '' } }));
  const [busy, setBusy] = useState(false);
  const set = p => setF(x => ({ ...x, ...p }));
  const obOn = t.ob_eligible && ['hamil', 'nifas'].includes(f.ob.status);
  const ob = obOn ? f.ob : null;
  const s = useMemo(() => suggest(cfg, { a: f.a, b: f.b, avpu: f.avpu, pain: f.pain, gcs: f.gcs, vitals: f.vitals, resources: f.resources, ob }, { months: t.months, days: t.days }),
    [cfg, f.a, f.b, f.avpu, f.pain, f.gcs, f.vitals, f.resources, ob, t.months, t.days]);
  const listA = [...(cfg.step_a || []), ...(obOn ? cfg.obstetric?.step_a || [] : [])];
  const listB = [...(cfg.step_b || []), ...(obOn ? cfg.obstetric?.step_b || [] : [])];
  const level = f.level ?? s.level;
  const diff = !!(s.level && level && level !== s.level);
  const stopA = s.step === 'A', stopB = s.step === 'B';
  const save = async () => {
    if (!level) { toast('Level belum ditentukan', 'Lengkapi langkah triase atau pilih level ESI.', 'warn'); return; }
    setBusy(true);
    try {
      const r = await api(`/api/cws/encounters/${id}/triage`, 'POST', { a: f.a, b: f.b, avpu: f.avpu, pain: f.pain, gcs: f.gcs, vitals: f.vitals, resources: f.resources, ob: t.ob_eligible && f.ob.status ? f.ob : undefined,
        chief_complaint: f.complaint, change_note: f.note, area: f.area, level, override_code: diff ? f.code : '', override_note: diff ? f.just : '' });
      toast(`${r.kind_label}: ESI ${r.level}`, r.next_due_at ? `Retriage berikutnya pukul ${tm(r.next_due_at)}.` : 'Pasien dipantau kontinu.', r.escalated ? 'warn' : 'ok');
      onSaved();
    } catch (e) { toast('Triase belum tersimpan', e.message, 'danger'); } finally { setBusy(false); }
  };
  return (
    <section className="ehr-card tr-form">
      <header><h3><ClipboardPen size={17} /> {retriage ? `Retriage (sebelumnya ESI ${prev.level})` : 'Triase awal'}</h3>
        <span className="muted small">Isi berurutan; saran level di bawah diperbarui otomatis</span></header>

      <div className="tr-step"><h4><i>A</i> Perlu tindakan penyelamatan nyawa segera?</h4>
        <Chips list={listA} value={f.a} onChange={a => set({ a })} tone="red" />
        <div className="tr-avpu" role="radiogroup" aria-label="Kesadaran AVPU">{AVPU.map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={f.avpu === k} className={f.avpu === k ? 'on' : ''} onClick={() => set({ avpu: f.avpu === k ? '' : k })}><b>{k}</b><small>{l}</small></button>))}</div>
        {stopA && <p className="tr-callout red"><Siren size={15} aria-hidden="true" /> ESI 1 — mulai resusitasi sekarang. Data lain boleh dilengkapi setelah pasien stabil.</p>}
      </div>

      <div className="tr-step"><h4><i>1</i> {retriage ? 'Apa yang berubah?' : 'Keluhan utama'}</h4>
        {!retriage && <div className="tr-chips">{(cfg.complaints || []).map(c => <button key={c} type="button" className={`tr-chip${f.complaint === c ? ' on' : ''}`} aria-pressed={f.complaint === c} onClick={() => set({ complaint: f.complaint === c ? '' : c })}>{c}</button>)}</div>}
        {retriage ? <textarea className="field" rows={2} maxLength={500} placeholder="Mis. sesak bertambah, nyeri berkurang setelah analgesik…" value={f.note} onChange={e => set({ note: e.target.value })} />
          : <input className="field" maxLength={300} placeholder="Keluhan utama (pilih chip atau ketik)" value={f.complaint} onChange={e => set({ complaint: e.target.value })} />}
      </div>

      {t.ob_eligible && <ObstetricStep cfg={cfg} ob={f.ob} vitals={f.vitals} bidan={t.profession === 'bidan'} retriage={retriage}
        onChange={o => setF(x => ({ ...x, ob: { ...x.ob, ...o }, area: o.status && ['hamil', 'nifas'].includes(o.status) && !x.area ? 'ponek' : x.area }))} />}

      <div className="tr-step"><h4><i>2</i> Tanda vital & nyeri <span className="muted small">— tersimpan juga ke TTV & EWS</span></h4>
        <div className="tr-vitals">{VITALS.map(([k, l, u]) => (
          <label key={k}><span>{l}</span><span className="tr-in"><input type="number" inputMode="decimal" value={f.vitals[k] ?? ''} onChange={e => set({ vitals: { ...f.vitals, [k]: e.target.value } })} /><small>{u}</small></span></label>))}
          <label><span>GCS (3–15)</span><span className="tr-in"><input type="number" inputMode="numeric" min={3} max={15} value={f.gcs} onChange={e => set({ gcs: e.target.value })} /><small>≤ {cfg.gcs_critical ?? 8} → ESI 1</small></span></label>
          <label><span>Nyeri (0–10)</span><span className="tr-in"><input type="number" inputMode="numeric" min={0} max={10} value={f.pain} onChange={e => set({ pain: e.target.value })} /><small>/10</small></span></label>
        </div>
      </div>

      {!stopA && <div className="tr-step"><h4><i>B</i> Situasi risiko tinggi?</h4>
        <Chips list={listB} value={f.b} onChange={b => set({ b })} tone="amber" />
        {stopB && <p className="tr-callout amber"><AlertTriangle size={15} aria-hidden="true" /> ESI 2 — pasien tidak boleh menunggu; segera ke dokter.</p>}
      </div>}

      {!stopA && !stopB && <div className="tr-step"><h4><i>C</i> Sumber daya yang diperkirakan</h4>
        <p className="muted small">Pemeriksaan fisik, obat oral, dan resep tidak dihitung.</p>
        <div className="tr-chips">
          <button type="button" className={`tr-chip${Array.isArray(f.resources) && !f.resources.length ? ' on' : ''}`} aria-pressed={Array.isArray(f.resources) && !f.resources.length} onClick={() => set({ resources: [] })}>Tidak ada</button>
          {(cfg.resources || []).map(([c, l, n]) => { const on = (f.resources || []).includes(c); return (
            <button key={c} type="button" className={`tr-chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => set({ resources: on ? f.resources.filter(x => x !== c) : [...(f.resources || []), c] })}>{l}{n > 1 ? ' (+2)' : ''}</button>); })}
        </div>
        {(cfg.resources_zero || []).length > 0 && <p className="tr-zero small"><b>Tidak dihitung:</b> {cfg.resources_zero.join(' · ')}</p>}
      </div>}

      <div className={`tr-result esi-${s.level || 0}`}>
        <div className="tr-sug"><span className={`tr-big sm esi-${s.level || 0}`}>{s.level || '?'}</span>
          <div><b>{s.level ? `Saran sistem: ESI ${s.level} · ${ESI_LABEL[s.level]}` : 'Saran belum tersedia'}</b>
            <small>{s.level ? s.reasons.join(' · ') : 'Jawab langkah sumber daya (C) atau tandai temuan di langkah A/B.'}</small>
            {!s.complete && s.level && <small className="tr-warn"><AlertTriangle size={12} aria-hidden="true" /> Nadi, napas, dan SpO₂ belum diisi — zona bahaya belum dapat dinilai.</small>}</div></div>
        <h4>Level akhir {f.level && f.level !== s.level && <button type="button" className="link small" onClick={() => set({ level: null, code: '', just: '' })}>kembali ke saran</button>}</h4>
        <div className="esi-seg" role="radiogroup" aria-label="Level ESI akhir">{[1, 2, 3, 4, 5].map(k => (
          <button key={k} type="button" role="radio" aria-checked={level === k} className={`esi-${k}${level === k ? ' on' : ''}`} onClick={() => set({ level: k })}><b>{k}</b><span>{ESI_LABEL[k]}</span></button>))}</div>
        {diff && <OverrideFields cfg={cfg} from={s.level} code={f.code} just={f.just} onChange={set} />}
        <h4>Area tujuan</h4>
        <div className="tr-chips">{(cfg.areas || []).map(([c, l]) => <button key={c} type="button" className={`tr-chip${f.area === c ? ' on' : ''}`} aria-pressed={f.area === c} onClick={() => set({ area: f.area === c ? '' : c })}>{l}</button>)}</div>
      </div>

      <div className="tr-actions">
        {onCancel && <button type="button" className="btn" onClick={onCancel} disabled={busy}>Batal</button>}
        <button type="button" className="btn primary" onClick={save} disabled={busy || !level || (diff && (!f.code || f.just.trim().length < (cfg.override_min_chars || 15)))}>{busy ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />} Simpan {retriage ? 'retriage' : 'triase'}{level ? ` · ESI ${level}` : ''}</button>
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
