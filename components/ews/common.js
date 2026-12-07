'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Activity, HeartPulse, ChartLine, SlidersHorizontal, Siren, CheckCircle2, Clock, UserCheck, Stethoscope, ArrowUpCircle, XCircle, Send, AlertTriangle, Bell, Ban, Repeat, ShieldAlert, ExternalLink } from 'lucide-react';
import { api } from '@/lib/client';
import { useCan } from '@/components/Shell';
import { Modal, useToast } from '@/components/ui';
import { NEWS2_LEVEL, STATUS, PRIORITY, toneClass } from '@/lib/ews';

export const fmtT = s => (s ? new Date(s).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '—');
export const fmtH = s => (s ? new Date(s).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '—');
export const ago = s => { if (!s) return ''; const m = Math.round((Date.now() - new Date(s)) / 60000); if (m < 1) return 'baru saja'; if (m < 60) return `${m} mnt lalu`; const h = Math.floor(m / 60); if (h < 24) return `${h} j ${m % 60} m lalu`; return `${Math.round(h / 24)} hari lalu`; };
export const until = s => { if (!s) return null; const m = Math.round((new Date(s) - Date.now()) / 60000); if (m < 0) { const a = -m; return { late: true, text: a < 60 ? `terlambat ${a} mnt` : `terlambat ${Math.floor(a / 60)} j ${a % 60} m` }; } return { late: false, text: m < 60 ? `${m} mnt lagi` : `${Math.floor(m / 60)} j ${m % 60} m lagi` }; };
export const freqTxt = m => (!m ? '—' : m <= 15 ? 'Kontinu / ≤ 15 mnt' : m < 60 ? `Tiap ${m} mnt` : `Tiap ${Math.round(m / 60)} jam`);
export const ALERT_ST = { NEW: 'Baru', SENT: 'Terkirim', ACKNOWLEDGED: 'Diterima', IN_REVIEW: 'Dinilai', ACTIONED: 'Ditindaklanjuti', ESCALATED: 'Dieskalasi', CLOSED: 'Ditutup', CANCELLED: 'Dibatalkan' };
export const OUTCOMES = [['STABIL', 'Stabil, lanjut pemantauan'], ['MEMBAIK', 'Membaik setelah tindakan'], ['NAIK_LEVEL', 'Pindah ke level perawatan lebih tinggi (ICU/HCU)'], ['RRT', 'Ditangani tim respons cepat'], ['PALIATIF', 'Sesuai rencana paliatif / batas terapi'], ['MENINGGAL', 'Meninggal']];
const lvOf = v => v?.ews_detail?.level_info || (v?.ews_level && NEWS2_LEVEL[v.ews_level] ? { label: NEWS2_LEVEL[v.ews_level].label, tone: { zero: 'ok', low: 'low', low_medium: 'warn', medium: 'med', high: 'high' }[v.ews_level], response: NEWS2_LEVEL[v.ews_level].response } : null);
export const toneOfVital = v => lvOf(v)?.tone || null;

/* Badge skor untuk baris observasi (instrumen + skor/level, atau status bila tidak dihitung) */
export function EwsBadge({ v, short = false }) {
  if (!v) return <span className="ews">EWS –</span>;
  const lv = lvOf(v); const st = v.ews_status;
  if (v.ews_score != null && lv) return <span className={`ews ${toneClass(lv.tone)}`} title={lv.response}>{v.ews_instrument} {v.ews_score}{short ? '' : ` · ${lv.label}`}</span>;
  if (st && st !== 'COMPLETE') return <span className={`ews ew-st-${st}`} title={v.ews_detail?.eligibility?.reason || STATUS[st]}>{v.ews_instrument || 'EWS'} · {STATUS[st]}{lv ? ` · ${lv.label}` : ''}</span>;
  return <span className="ews">{v.ews_instrument || 'EWS'} –</span>;
}
export const PriorityPill = ({ p }) => <span className={`ew-pr ew-pr-${p}`}>{p === 'KRITIS' && <Siren size={12} aria-hidden="true" />}{PRIORITY[p] || p}</span>;
export const AlertStatus = ({ s }) => <span className={`ew-as ew-as-${s}`}>{ALERT_ST[s] || s}</span>;

/* Dial skor setengah lingkaran (animasi) */
export function ScoreDial({ score, partial, tone, max = 15, label, sub, size = 168 }) {
  const val = score ?? partial; const p = val == null ? 0 : Math.min(1, val / max);
  const r = 64, c = Math.PI * r;
  return (
    <div className={`ew-dial ew-t-${tone || 'none'}`} style={{ width: size }} role="img" aria-label={`Skor ${val ?? 'belum dihitung'}${label ? ` — ${label}` : ''}`}>
      <svg viewBox="0 0 160 92" aria-hidden="true">
        <path d="M16 84 A64 64 0 0 1 144 84" className="bg" />
        <path d="M16 84 A64 64 0 0 1 144 84" className="fg" style={{ strokeDasharray: c, strokeDashoffset: c * (1 - p) }} />
      </svg>
      <div className="ew-dial-in"><b>{val ?? '–'}</b>{score == null && partial != null && <small>parsial</small>}</div>
      {label && <span className="ew-dial-l">{label}</span>}{sub && <small className="ew-dial-s">{sub}</small>}
    </div>
  );
}

/* Sparkline skor (12 observasi terakhir) */
export function Spark({ points = [], w = 120, h = 34 }) {
  const pts = points.filter(p => p.v != null);
  if (pts.length < 2) return <svg className="ew-spark empty" width={w} height={h} aria-hidden="true"><line x1="0" x2={w} y1={h - 4} y2={h - 4} /></svg>;
  const max = Math.max(7, ...pts.map(p => p.v)); const x = i => 3 + (i / (pts.length - 1)) * (w - 6); const y = v => h - 4 - (v / max) * (h - 8);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const last = pts[pts.length - 1];
  return (
    <svg className="ew-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Tren skor: ${pts.map(p => p.v).join(', ')}`}>
      <path d={`${d}L${x(pts.length - 1)},${h}L${x(0)},${h}Z`} className="area" /><path d={d} className="ln" />
      <circle cx={x(pts.length - 1)} cy={y(last.v)} r="3.2" className="dot" />
    </svg>
  );
}

/* Grafik tren skor EWS dengan zona level (dari rule berlaku) + penanda alert */
export function EwsTrend({ points = [], levels = [], alerts = [], height = 190 }) {
  const [hover, setHover] = useState(null);
  const pts = points.filter(p => p.v != null);
  const zones = useMemo(() => {
    const base = levels.filter(l => l.min != null && !l.single).sort((a, b) => a.min - b.min);
    return base.map((l, i) => ({ ...l, lo: l.min, hi: base[i + 1] ? base[i + 1].min : null }));
  }, [levels]);
  if (!pts.length) return <div className="ch-empty"><b>Tren skor EWS</b><span>Belum ada skor tersimpan untuk episode ini.</span></div>;
  const W = 640, H = height, L = 30, R = 12, T = 14, B = 26;
  const maxV = Math.max(...pts.map(p => p.v), ...(zones.length ? [zones[zones.length - 1].lo + 3] : [8]));
  const ts = pts.map(p => new Date(p.t).getTime()); const t0 = Math.min(...ts), t1 = Math.max(...ts);
  const x = t => (t1 === t0 ? L + (W - L - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R));
  const y = v => T + (1 - v / maxV) * (H - T - B);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(ts[i]).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const h = hover != null ? pts[hover] : null;
  return (
    <figure className="ew-trend">
      <div className="ch-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Tren skor EWS ${pts.length} observasi, terakhir ${pts[pts.length - 1].v}`}
          onMouseLeave={() => setHover(null)} onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(); const mx = ((e.clientX - r.left) / r.width) * W; let bi = 0, bd = Infinity; ts.forEach((t, i) => { const dd = Math.abs(x(t) - mx); if (dd < bd) { bd = dd; bi = i; } }); setHover(bi); }}>
          {zones.map(z => <rect key={z.code} x={L} width={W - L - R} y={y(Math.min(maxV, z.hi ?? maxV))} height={Math.max(0, y(z.lo) - y(Math.min(maxV, z.hi ?? maxV)))} className={`ew-zone ew-t-${z.tone}`}><title>{z.label}</title></rect>)}
          {zones.map(z => z.lo > 0 && <g key={`l${z.code}`}><line x1={L} x2={W - R} y1={y(z.lo)} y2={y(z.lo)} className="ew-zl" /><text x={W - R - 2} y={y(z.lo) - 3} textAnchor="end" className="ew-zt">{z.label} ≥ {z.lo}</text></g>)}
          {[0, Math.round(maxV / 2), Math.round(maxV)].map(v => <text key={v} x={L - 6} y={y(v) + 3} textAnchor="end" className="ch-tick">{v}</text>)}
          <path d={`${d}L${x(ts[ts.length - 1])},${y(0)}L${x(ts[0])},${y(0)}Z`} className="ew-area" />
          <path d={d} className="ew-line" pathLength="1" />
          {alerts.filter(a => { const t = new Date(a.created_at).getTime(); return t >= t0 - 3600000 && t <= t1 + 3600000; }).map(a => {
            const ax = x(Math.min(t1, Math.max(t0, new Date(a.created_at).getTime())));
            return <g key={a.alert_id} className={`ew-amark ew-pr-${a.priority}`}><line x1={ax} x2={ax} y1={T} y2={H - B} /><path d={`M${ax - 5},${T - 2} L${ax + 5},${T - 2} L${ax},${T + 6} Z`} /><title>{a.title} · {fmtT(a.created_at)}</title></g>;
          })}
          {pts.map((p, i) => <circle key={i} cx={x(ts[i])} cy={y(p.v)} r={hover === i ? 6 : 4} className={`ew-dot ew-t-${p.tone || 'none'}`} style={{ animationDelay: `${i * 40}ms` }} />)}
          {h && <line x1={x(ts[hover])} x2={x(ts[hover])} y1={T} y2={H - B} className="ch-cross" />}
          <text x={L} y={H - 7} className="ch-tick">{fmtT(pts[0].t)}</text>
          {pts.length > 1 && <text x={W - R} y={H - 7} textAnchor="end" className="ch-tick">{fmtT(pts[pts.length - 1].t)}</text>}
        </svg>
        {h && <div className="ch-tip" style={{ left: `${(x(ts[hover]) / W) * 100}%` }}><b>Skor {h.v}{h.label ? ` · ${h.label}` : ''}</b><span>{fmtT(h.t)}{h.instrument ? ` · ${h.instrument}` : ''}</span></div>}
      </div>
    </figure>
  );
}

/* Rentang skor 0 untuk pita normal pada grafik parameter (diturunkan dari band rule berlaku) */
export function zeroBand(rs, code) {
  const p = rs?.config?.params?.find(x => x.code === code); if (!p?.bands?.length) return null;
  const bands = p.bands.filter(b => b.o2 == null);
  const i = bands.findIndex(b => Number(b.score) === 0); if (i < 0) return null;
  return [i > 0 ? Number(bands[i - 1].hi) : null, bands[i].hi == null ? null : Number(bands[i].hi)];
}

/* Navigasi modul */
const NAV = [['svc.ews.monitor', '/ews', 'Monitor & Alert', HeartPulse], ['svc.ews.analytics', '/ews/analitik', 'Analitik', ChartLine], ['svc.ews.config', '/ews/konfigurasi', 'Rulebook & Eskalasi', SlidersHorizontal]];
export function EwHero({ title, sub, active, right, children }) {
  const perms = NAV.map(([c]) => useCan(c).read); // eslint-disable-line react-hooks/rules-of-hooks
  return (
    <header className="ew-hero">
      <span className="ew-pulse" aria-hidden="true"><svg viewBox="0 0 600 60" preserveAspectRatio="none"><path d="M0 30 H170 L185 30 L195 8 L208 52 L220 18 L230 30 H360 L372 30 L380 14 L390 46 L398 30 H600" /></svg></span>
      <div className="ew-hero-top">
        <span className="ew-hero-ic" aria-hidden="true"><Activity size={22} /></span>
        <div className="ew-hero-t"><small>Unified Vital Signs & Early Warning System</small><h2>{title}</h2>{sub && <span className="ew-hero-sub">{sub}</span>}</div>
        {right && <div className="ew-hero-right">{right}</div>}
      </div>
      {children}
      <nav className="ew-nav" aria-label="Menu EWS">{NAV.map(([c, href, label, I], i) => perms[i] && <Link key={c} href={href} className={active === c ? 'on' : ''} aria-current={active === c ? 'page' : undefined}><I size={15} aria-hidden="true" />{label}</Link>)}</nav>
    </header>
  );
}

/* ============ Panel alert: kontribusi, routing PPA, respons klinis, eskalasi, jejak ============ */
const EV = { CREATED: ['Alert dibuat', Bell], SENT: ['Dikirim ke PPA aktif', Send], NO_RECIPIENT: ['Tidak ada penerima', Ban], ACK: ['Acknowledgment', UserCheck], REVIEW: ['Penilaian klinis', Stethoscope],
  RESPONSE: ['Respons klinis tercatat', CheckCircle2], ESCALATE: ['Eskalasi', ArrowUpCircle], REPEAT: ['Trigger berulang', Repeat], UPGRADE: ['Prioritas naik', AlertTriangle], CLOSE: ['Ditutup', CheckCircle2], CANCEL: ['Dibatalkan', XCircle] };
export function AlertModal({ id, onClose, onDone }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [mode, setMode] = useState(null);
  const [f, setF] = useState({ assessment: '', action_taken: '', plan: '', communication: '', disposition: '', reason: '', priority: '', outcome: 'STABIL', note: '' });
  const [busy, setBusy] = useState(false);
  const load = () => api(`/api/ews/alerts/${id}`).then(setD).catch(e => toast('Gagal memuat alert', e.message, 'danger'));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function act(action, extra = {}, okMsg) {
    setBusy(true);
    try { await api(`/api/ews/alerts/${id}`, 'POST', { action, ...extra }); toast(okMsg, '', 'ok'); setMode(null); await load(); onDone?.(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  const a = d?.alert; const open = a && !['CLOSED', 'CANCELLED'].includes(a.status);
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  const footer = !a ? false : mode === 'respond' ? <><button className="btn" onClick={() => setMode(null)}>Kembali</button><button className="btn primary" disabled={busy} onClick={() => act('respond', f, 'Respons klinis tercatat')}>Simpan respons</button></>
    : mode === 'escalate' ? <><button className="btn" onClick={() => setMode(null)}>Kembali</button><button className="btn danger" disabled={busy} onClick={() => act('escalate', { reason: f.reason, priority: f.priority || undefined }, 'Alert dieskalasi')}>Eskalasi sekarang</button></>
      : mode === 'close' ? <><button className="btn" onClick={() => setMode(null)}>Kembali</button><button className="btn primary" disabled={busy} onClick={() => act('close', { outcome: f.outcome, note: f.note }, 'Alert ditutup')}>Tutup alert</button></>
        : mode === 'cancel' ? <><button className="btn" onClick={() => setMode(null)}>Kembali</button><button className="btn danger" disabled={busy} onClick={() => act('cancel', { note: f.note }, 'Alert dibatalkan')}>Batalkan alert</button></>
          : open ? <div className="ew-acts">
            {['NEW', 'SENT', 'ESCALATED'].includes(a.status) && <button className="btn" disabled={busy} onClick={() => act('ack', {}, 'Alert diterima')}><UserCheck size={15} /> Terima (ack)</button>}
            {!['IN_REVIEW', 'ACTIONED'].includes(a.status) && <button className="btn" disabled={busy} onClick={() => act('review', {}, 'Penilaian dimulai')}><Stethoscope size={15} /> Mulai menilai</button>}
            <button className="btn primary" onClick={() => setMode('respond')}><CheckCircle2 size={15} /> Catat respons</button>
            <button className="btn danger" onClick={() => setMode('escalate')}><ArrowUpCircle size={15} /> Eskalasi</button>
            {a.status === 'ACTIONED' && <button className="btn primary" onClick={() => setMode('close')}>Tutup</button>}
            <button className="btn ghost" onClick={() => setMode('cancel')}>Batalkan</button>
            <button className="btn" onClick={onClose}>Tutup panel</button></div> : null;
  return (
    <Modal title={a ? <span className="ew-mt"><PriorityPill p={a.priority} /> {a.title}</span> : 'Alert EWS'} onClose={onClose} wide footer={footer}>
      {!d ? <div className="ew-skel"><span /><span /><span /></div> : (
        <div className="ew-al">
          <div className="ew-al-pt">
            <div><b>{a.full_name}</b><small>{a.mrn} · {a.loc ? `${a.loc.ward} ${a.loc.room}/${a.loc.bed}` : 'lokasi —'} · dibuat {fmtT(a.created_at)} ({ago(a.created_at)})</small></div>
            <div className="ew-al-st"><AlertStatus s={a.status} /><span className="ew-tier">Tier {a.tier}</span>{a.ack_due_at && open && ['NEW', 'SENT', 'ESCALATED'].includes(a.status) && <span className={`ew-due${until(a.ack_due_at)?.late ? ' late' : ''}`}><Clock size={12} /> ack {until(a.ack_due_at)?.text}</span>}
              <Link className="btn sm" href={`/rme/ehr/${a.encounter_id}#ttv`}><ExternalLink size={13} /> EHR</Link></div>
          </div>
          {mode === 'respond' && <div className="ew-form">
            <label>Asesmen klinis (wajib)<textarea className="field" rows={3} value={f.assessment} onChange={set('assessment')} placeholder="Temuan penilaian bedside, kemungkinan penyebab perburukan" /></label>
            <label>Tindakan yang dilakukan (wajib)<textarea className="field" rows={2} value={f.action_taken} onChange={set('action_taken')} placeholder="mis. O₂ nasal 3 L/mnt, cairan, lapor DPJP, cek lab" /></label>
            <div className="ew-frow"><label>Rencana pemantauan<input className="field" value={f.plan} onChange={set('plan')} placeholder="mis. TTV tiap 1 jam, evaluasi 30 mnt" /></label>
              <label>Komunikasi (SBAR) dengan<input className="field" value={f.communication} onChange={set('communication')} placeholder="mis. DPJP via telepon 10.15" /></label>
              <label>Disposisi<select className="field" value={f.disposition} onChange={set('disposition')}><option value="">Tetap di ruangan</option><option>Konsul DPJP</option><option>Pindah HCU/ICU</option><option>Tim respons cepat</option><option>Sesuai rencana paliatif</option></select></label></div>
            <p className="muted small">Respons tercatat di jejak alert & Timeline EHR. Dokumentasi CPPT tetap dilakukan di EHR sesuai aturan.</p>
          </div>}
          {mode === 'escalate' && <div className="ew-form"><label>Alasan eskalasi (wajib)<textarea className="field" rows={2} value={f.reason} onChange={set('reason')} placeholder="mis. tidak ada respons dokter jaga, kondisi memburuk" /></label>
            <label>Naikkan prioritas (opsional)<select className="field" value={f.priority} onChange={set('priority')}><option value="">Tetap {PRIORITY[a.priority]}</option>{['TINGGI', 'KRITIS'].filter(p => p !== a.priority).map(p => <option key={p} value={p}>{PRIORITY[p]}</option>)}</select></label>
            <p className="muted small">Penerima tier berikutnya mengikuti matriks eskalasi yang disahkan.</p></div>}
          {mode === 'close' && <div className="ew-form"><label>Outcome<select className="field" value={f.outcome} onChange={set('outcome')}>{OUTCOMES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>Catatan penutupan (wajib)<textarea className="field" rows={2} value={f.note} onChange={set('note')} /></label></div>}
          {mode === 'cancel' && <div className="ew-form"><label>Alasan pembatalan (wajib)<textarea className="field" rows={2} value={f.note} onChange={set('note')} placeholder="mis. salah input, alat tidak terpasang benar" /></label></div>}
          {!mode && <>
            <div className="ew-al-grid">
              <section className="ew-box">
                <h4>{a.kind === 'CONCERN' ? 'Clinical concern' : 'Kontribusi skor'}</h4>
                {a.kind === 'CONCERN' ? <><ul className="ew-chips">{(a.detail.labels || []).map(l => <li key={l}>{l}</li>)}</ul><p className="ew-quote">{a.detail.note}</p><small className="muted">oleh {a.created_by_name}</small></>
                  : d.vital?.ews_detail?.contributions?.length ? <ul className="ew-contrib">{d.vital.ews_detail.contributions.map(c => <li key={c.code} className={c.score >= 3 ? 'red' : c.score > 0 ? 'amb' : ''}><span>{c.label}</span><b>{c.value === true ? 'Ya' : c.value === false ? 'Tidak' : c.value}{c.unit ? ` ${c.unit}` : ''}</b><small>{c.rule}</small><i style={{ '--w': `${Math.min(100, c.score * 33)}%` }} /><em>+{c.score}</em></li>)}</ul>
                    : <p className="muted">{(a.detail.contributors || []).join(' · ') || '—'}</p>}
                {a.detail.response && <p className="ew-resp"><ShieldAlert size={15} /> {a.detail.response}</p>}
                {a.detail.version && <small className="muted">Rule {a.instrument} {a.detail.version} · rule set #{a.detail.rule_set_id}</small>}
              </section>
              <section className="ew-box"><h4>Tren skor episode</h4><EwsTrend points={d.trend.map(t => ({ t: t.measured_at, v: t.ews_score, instrument: t.ews_instrument }))} alerts={[a]} height={150} />
                <h4>Penerima (PPA aktif)</h4>
                {a.recipients.length ? <ul className="ew-rcpt">{a.recipients.map(r => <li key={r.user_id}><span className="ew-av">{(r.nama || '?').split(/\s+/).slice(0, 2).map(w => w[0]).join('')}</span><span><b>{r.nama}</b><small>Tier {r.tier} · {ROLE[r.role] || r.role}</small></span>{r.ack_at ? <span className="ew-ok"><UserCheck size={13} /> {fmtH(r.ack_at)}</span> : <span className="ew-wait">menunggu</span>}</li>)}</ul>
                  : <p className="ew-warn"><Ban size={14} /> Belum ada penerima — periksa penugasan PPA (Worklist) & matriks eskalasi.</p>}
              </section>
            </div>
            <section className="ew-box"><h4>Jejak audit alert</h4>
              <ol className="ew-tl">{d.events.map(e => { const [l, I] = EV[e.type] || [e.type, Bell]; return <li key={e.id} className={`ev-${e.type}`}><i><I size={13} /></i><div><b>{l}{e.tier ? ` · tier ${e.tier}` : ''}</b><small>{fmtT(e.at)} · {e.actor_name || 'Sistem'}</small>{e.note && <p>{e.note}</p>}
                {e.type === 'RESPONSE' && e.detail && <dl><dt>Asesmen</dt><dd>{e.detail.assessment}</dd>{e.detail.plan && <><dt>Rencana</dt><dd>{e.detail.plan}</dd></>}{e.detail.communication && <><dt>Komunikasi</dt><dd>{e.detail.communication}</dd></>}{e.detail.disposition && <><dt>Disposisi</dt><dd>{e.detail.disposition}</dd></>}</dl>}</div></li>; })}</ol>
            </section>
          </>}
        </div>)}
    </Modal>
  );
}
export const ROLE = { TEAM_PPA: 'PPA tim asuhan', TEAM_ATTENDING: 'Dokter jaga/attending', DPJP: 'DPJP utama', CONSULTANT: 'DPJP konsultan', UNIT_STAFF: 'Staf unit', SUPERVISOR: 'Kepala ruang/supervisor', RRT: 'Tim respons cepat', FALLBACK: 'Penerima cadangan' };

/* Clinical concern: eskalasi atas penilaian PPA tanpa menunggu skor (FR-011) */
export function ConcernModal({ encounterId, onClose, onDone }) {
  const toast = useToast();
  const [opts, setOpts] = useState([]);
  const [f, setF] = useState({ categories: [], priority: 'TINGGI', note: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api(`/api/ews/encounters/${encounterId}`, 'GET', null, { background: true }).then(d => setOpts(d.concerns)).catch(() => {}); }, [encounterId]);
  const tog = c => setF(x => ({ ...x, categories: x.categories.includes(c) ? x.categories.filter(y => y !== c) : [...x.categories, c] }));
  async function send() {
    setBusy(true);
    try { await api(`/api/ews/encounters/${encounterId}`, 'POST', { action: 'concern', ...f }); toast('Clinical concern dikirim', 'PPA aktif menerima notifikasi.', 'ok'); onDone?.(); onClose(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  return (
    <Modal title="Clinical concern — eskalasi atas penilaian klinis" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn danger" disabled={busy} onClick={send}><Siren size={15} /> Kirim eskalasi</button></>}>
      <p className="muted small">Gunakan bila Anda khawatir terhadap kondisi pasien walaupun skor rendah. Clinical judgement first.</p>
      <div className="ew-concerns">{opts.map(([k, l]) => <button type="button" key={k} className={f.categories.includes(k) ? 'on' : ''} aria-pressed={f.categories.includes(k)} onClick={() => tog(k)}>{l}</button>)}</div>
      <div className="seg ew-seg" role="radiogroup" aria-label="Prioritas">{['SEDANG', 'TINGGI', 'KRITIS'].map(p => <button key={p} type="button" role="radio" aria-checked={f.priority === p} className={f.priority === p ? 'on' : ''} onClick={() => setF({ ...f, priority: p })}>{PRIORITY[p]}</button>)}</div>
      <label className="ew-lbl">Alasan / temuan (wajib)<textarea className="field" rows={3} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="mis. pasien tampak gelisah, akral dingin, keluarga melaporkan perubahan perilaku" /></label>
    </Modal>
  );
}
