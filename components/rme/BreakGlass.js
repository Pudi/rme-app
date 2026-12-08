'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Clock, Eye, EyeOff, HeartPulse, Loader2, Lock, PhoneOff, Search, ShieldAlert, Siren, Stethoscope, Timer, UserRound, X } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { BG_REASON } from './common';

/* Emergency Break Glass (FR-013, BR-08): alasan wajib, konfirmasi identitas, cakupan & durasi terbatas, diaudit & direview.
   v0.66.2: alur 3 langkah dengan validasi langsung, hasil pencarian interaktif (keyboard), dan banner sesi dengan hitung mundur. Prefix CSS: bg- */
const REASON_UI = { LIFE_THREAT: [HeartPulse, 'Henti napas/jantung, syok, perburukan akut'], EMERGENCY_CARE: [Siren, 'Tindakan gawat darurat segera'], CONSULT_URGENT: [Stethoscope, 'Konsul cito di luar penugasan Anda'], DPJP_UNAVAILABLE: [PhoneOff, 'DPJP/tim tidak dapat dihubungi'], OTHER: [AlertTriangle, 'Jelaskan secara rinci di bawah'] };
const NEEDS = ['riwayat alergi', 'daftar obat aktif', 'hasil lab/radiologi terakhir', 'diagnosis & CPPT terakhir', 'rencana terapi DPJP'];
const CLASS = { EMER: 'IGD', AMB: 'Rawat jalan', IMP: 'Rawat inap' };
const STEPS = ['Pasien', 'Alasan', 'Konfirmasi'];
const MIN_TXT = 15;
const clock = d => d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
const initials = n => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

export default function BreakGlass({ onClose, onStarted }) {
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [term, setTerm] = useState('');
  const [res, setRes] = useState(null);
  const [searching, setSearching] = useState(false);
  const [hi, setHi] = useState(0);
  const [pick, setPick] = useState(null);
  const [f, setF] = useState({ reason_code: '', reason_text: '', duration: 30, password: '', ack: false, encounter_id: '' });
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [pwErr, setPwErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const pwRef = useRef(null);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  useEffect(() => {
    const t0 = term.trim();
    if (t0.length < 3) { setRes(null); setSearching(false); return; }
    setSearching(true);
    const t = setTimeout(() => api(`/api/rme/break-glass/search?q=${encodeURIComponent(t0)}`, 'GET', undefined, { background: true })
      .then(r => { setRes(r); setHi(0); }).catch(e => setRes({ error: e.message })).finally(() => setSearching(false)), 350);
    return () => clearTimeout(t);
  }, [term]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => { if (step === 2) setTimeout(() => pwRef.current?.focus(), 60); }, [step]);
  const list = Array.isArray(res) ? res : [];
  const choose = r => { if (!r.active.length) return; setPick(r); setF(x => ({ ...x, encounter_id: r.active[0]?.encounter_id || '' })); setStep(1); };
  const onKey = e => {
    if (!list.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(list.length - 1, h + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(0, h - 1)); }
    if (e.key === 'Enter') { e.preventDefault(); choose(list[hi]); }
  };
  const txtLen = f.reason_text.trim().length;
  const valid = [!!pick && !!f.encounter_id, !!f.reason_code && txtLen >= MIN_TXT, !!f.password && f.ack];
  const until = useMemo(() => new Date(now + f.duration * 60000), [now, f.duration]);
  const episode = pick?.active.find(a => a.encounter_id === f.encounter_id);
  const addNeed = n => set('reason_text', f.reason_text.includes(n) ? f.reason_text : `${f.reason_text.trim()}${f.reason_text.trim() ? (/[.,]$/.test(f.reason_text.trim()) ? ' ' : ', ') : 'Perlu akses '}${n}`);
  async function start() {
    if (!valid.every(Boolean) || busy) return;
    setBusy(true); setPwErr('');
    try {
      await api('/api/rme/break-glass', 'POST', { patient_id: pick.patient_id, encounter_id: f.encounter_id || null, reason_code: f.reason_code, reason_text: f.reason_text, duration: f.duration, password: f.password });
      toast('Akses darurat aktif', `Berlaku ${f.duration} menit, s.d. ${clock(new Date(Date.now() + f.duration * 60000))} · tercatat untuk review`);
      onStarted(f.encounter_id || pick.active[0]?.encounter_id);
    } catch (e) {
      if (e.status === 401 || e.data?.code === 'WL-BG-AUTH') { setPwErr(e.message); set('password', ''); pwRef.current?.focus(); }
      else toast('Ditolak', e.message, 'danger');
    } finally { setBusy(false); }
  }
  const next = () => { if (valid[step]) setStep(s => s + 1); };
  const footer = <>
    {step > 0 ? <button className="btn" onClick={() => setStep(s => s - 1)} disabled={busy}><ArrowLeft size={15} aria-hidden="true" /> Kembali</button> : <button className="btn" onClick={onClose}>Batal</button>}
    {step < 2 ? <button className="btn wl-bg-btn solid bg-next" disabled={!valid[step]} onClick={next}>Lanjut <ArrowRight size={15} aria-hidden="true" /></button>
      : <button className="btn wl-bg-btn solid bg-go" disabled={!valid.every(Boolean) || busy} onClick={start} aria-busy={busy}>
        {busy ? <><Loader2 size={15} className="spin" aria-hidden="true" /> Memverifikasi…</> : <><ShieldAlert size={15} aria-hidden="true" /> Buka akses · {f.duration} mnt</>}</button>}
  </>;
  return (
    <Modal title={<span className="wl-bg-title"><Lock size={18} /> Emergency Break Glass</span>} onClose={busy ? () => {} : onClose} footer={footer}>
      <div className="bg-intro">
        <ShieldAlert size={20} aria-hidden="true" />
        <div><b>Hanya untuk kebutuhan klinis darurat di luar unit/tim Anda.</b>
          <span className="bg-rules"><span><Timer size={12} aria-hidden="true" /> Dibatasi waktu</span><span><Eye size={12} aria-hidden="true" /> Setiap data yang dibuka dicatat</span><span><Check size={12} aria-hidden="true" /> Wajib direview Rekam Medis/Komite</span></span></div>
      </div>
      <ol className="bg-steps" aria-label="Langkah">{STEPS.map((l, i) => <li key={l} className={i < step ? 'done' : i === step ? 'on' : ''}>
        <button type="button" disabled={i > step || busy} onClick={() => setStep(i)} aria-current={i === step ? 'step' : undefined}><span className="bg-num">{i < step ? <Check size={13} aria-hidden="true" /> : i + 1}</span>{l}</button></li>)}</ol>

      {step === 0 && <div className="bg-pane" key="s0">
        <label className="bg-search"><Search size={17} aria-hidden="true" /><input autoFocus value={term} onChange={e => setTerm(e.target.value)} onKeyDown={onKey} placeholder="Nama pasien, No. RM, atau No. kunjungan" aria-label="Cari pasien" aria-controls="bg-res" />
          {searching ? <Loader2 size={16} className="spin bg-s-r" aria-hidden="true" /> : term && <button type="button" className="bg-s-r" onClick={() => setTerm('')} aria-label="Hapus"><X size={15} /></button>}</label>
        {term.trim().length > 0 && term.trim().length < 3 && <p className="bg-hint">Ketik {3 - term.trim().length} karakter lagi…</p>}
        {!term && <p className="bg-hint">Gunakan ↑ ↓ dan Enter untuk memilih dengan cepat.</p>}
        {res?.error && <p className="bg-err">{res.error}</p>}
        {Array.isArray(res) && !res.length && !searching && <div className="bg-empty"><UserRound size={20} aria-hidden="true" /><span>Pasien tidak ditemukan. Periksa ejaan nama atau gunakan No. RM.</span></div>}
        <ul className="bg-res" id="bg-res" role="listbox">{list.map((r, i) => { const off = !r.active.length; return (
          <li key={r.patient_id}><button type="button" role="option" aria-selected={i === hi} aria-disabled={off} className={`${i === hi ? 'hi' : ''}${off ? ' off' : ''}`} onMouseEnter={() => setHi(i)} onClick={() => choose(r)}>
            <span className={`bg-av ${r.sex === 'P' ? 'f' : ''}`} aria-hidden="true">{initials(r.name)}</span>
            <span className="bg-res-m"><b>{r.name}</b><small>{r.mrn ? `RM ${r.mrn}` : 'Identitas sementara'} · {r.sex}/{r.age ?? '-'} th</small>
              <span className="bg-eps">{off ? <em className="none">Tidak ada episode aktif</em> : <>{r.active.slice(0, 2).map(a => <em key={a.encounter_id} className={`c-${a.class}`}>{CLASS[a.class] || a.class}{a.clinic && a.clinic !== 'Instalasi Gawat Darurat' ? ` · ${a.clinic}` : ''} · {a.encounter_number}</em>)}{r.active.length > 2 && <em>+{r.active.length - 2} episode</em>}</>}</span></span>
            {!off && <ArrowRight size={16} className="bg-go-ic" aria-hidden="true" />}
          </button></li>); })}</ul>
      </div>}

      {step === 1 && pick && <div className="bg-pane" key="s1">
        <div className="bg-pt"><span className={`bg-av ${pick.sex === 'P' ? 'f' : ''}`} aria-hidden="true">{initials(pick.name)}</span><div><b>{pick.name}</b><small>{pick.mrn ? `RM ${pick.mrn}` : 'Identitas sementara'} · {pick.sex}/{pick.age ?? '-'} th</small></div>
          <button type="button" className="btn sm" onClick={() => { setPick(null); setStep(0); }}>Ganti pasien</button></div>
        <h4 className="bg-h">Cakupan akses</h4>
        <div className="bg-scope" role="radiogroup" aria-label="Episode">{pick.active.map(a => <button key={a.encounter_id} type="button" role="radio" aria-checked={f.encounter_id === a.encounter_id} className={f.encounter_id === a.encounter_id ? 'on' : ''} onClick={() => set('encounter_id', a.encounter_id)}>
          <b>{CLASS[a.class] || a.class}{a.clinic ? ` · ${a.clinic}` : ''}</b><small>{a.encounter_number}</small>{f.encounter_id === a.encounter_id && <Check size={15} className="bg-tick" aria-hidden="true" />}</button>)}</div>
        <h4 className="bg-h">Alasan akses darurat</h4>
        <div className="bg-reasons" role="radiogroup" aria-label="Alasan">{Object.entries(BG_REASON).map(([k, l]) => { const [I, d] = REASON_UI[k] || [AlertTriangle, '']; return (
          <button key={k} type="button" role="radio" aria-checked={f.reason_code === k} className={f.reason_code === k ? 'on' : ''} onClick={() => set('reason_code', k)}>
            <span className="bg-r-ic" aria-hidden="true"><I size={17} /></span><span><b>{l}</b><small>{d}</small></span></button>); })}</div>
        <h4 className="bg-h">Kebutuhan klinis <span className={`bg-count${txtLen >= MIN_TXT ? ' ok' : ''}`}>{txtLen >= MIN_TXT ? <><Check size={12} aria-hidden="true" /> cukup</> : `${txtLen}/${MIN_TXT} karakter`}</span></h4>
        <div className="bg-needs">{NEEDS.map(n => <button key={n} type="button" className={f.reason_text.includes(n) ? 'on' : ''} onClick={() => addNeed(n)}>+ {n}</button>)}</div>
        <textarea rows={3} value={f.reason_text} onChange={e => set('reason_text', e.target.value)} placeholder="mis. Pasien henti napas di ruangan, perlu riwayat alergi & obat aktif" aria-label="Penjelasan kebutuhan klinis" />
      </div>}

      {step === 2 && pick && <div className="bg-pane" key="s2">
        <div className="bg-sum">
          <div><small>Pasien</small><b>{pick.name}</b></div>
          <div><small>Episode</small><b>{episode ? `${CLASS[episode.class] || episode.class} · ${episode.encounter_number}` : '—'}</b></div>
          <div><small>Alasan</small><b>{BG_REASON[f.reason_code]}</b></div>
        </div>
        <h4 className="bg-h">Durasi akses</h4>
        <div className="bg-dur" role="radiogroup" aria-label="Durasi">{[15, 30, 60].map(m => <button key={m} type="button" role="radio" aria-checked={f.duration === m} className={f.duration === m ? 'on' : ''} onClick={() => set('duration', m)}>
          <b>{m} menit</b><small>s.d. {clock(new Date(now + m * 60000))}</small></button>)}</div>
        <p className="bg-until"><Clock size={14} aria-hidden="true" /><span>Akses otomatis berakhir pukul <b>{clock(until)}</b>. Sesi dapat diakhiri lebih awal.</span></p>
        <h4 className="bg-h">Konfirmasi identitas</h4>
        <div className={`bg-pw${pwErr ? ' err' : ''}`}><Lock size={16} aria-hidden="true" />
          <input ref={pwRef} type={show ? 'text' : 'password'} autoComplete="current-password" value={f.password} placeholder="Kata sandi akun Anda" aria-label="Kata sandi" aria-invalid={!!pwErr}
            onChange={e => { set('password', e.target.value); setPwErr(''); }} onKeyUp={e => setCaps(e.getModifierState?.('CapsLock'))} onKeyDown={e => { if (e.key === 'Enter') start(); }} />
          <button type="button" onClick={() => setShow(v => !v)} aria-label={show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>
        {caps && <p className="bg-hint warn">Caps Lock aktif.</p>}
        {pwErr && <p className="bg-err" role="alert">{pwErr}</p>}
        <label className={`bg-ack${f.ack ? ' on' : ''}`}><input type="checkbox" checked={f.ack} onChange={e => set('ack', e.target.checked)} /><span>Saya memahami akses ini tercatat atas nama saya, hanya untuk kebutuhan klinis di atas, dan akan direview.</span></label>
      </div>}
    </Modal>
  );
}

/* Banner sesi Break Glass aktif: hitung mundur langsung, bilah sisa waktu, peringatan < 5 menit, status berakhir */
export function BgLive({ expiresAt, startedAt, onEnd, onExpire, compact }) {
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const end = +new Date(expiresAt); const left = Math.max(0, end - now);
  const total = startedAt ? Math.max(60000, end - +new Date(startedAt)) : null;
  useEffect(() => { if (!left && !fired.current) { fired.current = true; onExpire?.(); } }, [left, onExpire]);
  const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000);
  const tone = !left ? 'over' : left < 5 * 60000 ? 'low' : '';
  return <div className={`bg-live ${tone}${compact ? ' compact' : ''}`} role="status" aria-live={left < 60000 ? 'assertive' : 'polite'}>
    <span className="bg-live-ic" aria-hidden="true">{left ? <ShieldAlert size={18} /> : <Lock size={18} />}</span>
    <span className="bg-live-t"><b>{left ? 'Akses darurat (Break Glass) aktif' : 'Akses darurat telah berakhir'}</b>
      <small>{left ? `Berakhir ${clock(new Date(end))} · seluruh aktivitas dicatat & direview` : 'Muat ulang halaman; data pasien tidak lagi dapat dibuka tanpa akses.'}</small></span>
    {left > 0 && <span className="bg-live-c" aria-label={`Sisa ${mm} menit ${ss} detik`}><Timer size={14} aria-hidden="true" />{String(mm).padStart(2, '0')}:{String(ss).padStart(2, '0')}</span>}
    {onEnd && left > 0 && <button type="button" className="btn sm" onClick={onEnd}>Akhiri sesi</button>}
    {total && <i className="bg-live-bar" style={{ width: `${(left / total) * 100}%` }} aria-hidden="true" />}
  </div>;
}
