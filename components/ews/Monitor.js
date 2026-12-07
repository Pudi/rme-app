'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { RefreshCw, Siren, BellRing, Clock, AlertTriangle, Users, Activity, UserCheck, ChevronRight, Search, Inbox, LayoutGrid } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '@/components/ui';
import { EwHero, EwsBadge, PriorityPill, AlertStatus, Spark, AlertModal, ago, until, fmtH } from './common';

const LEVELS = [['', 'Semua'], ['high', 'Risiko tinggi'], ['med', 'Sedang'], ['alert', 'Ada alert'], ['overdue', 'Terlambat observasi'], ['incomplete', 'Belum lengkap']];
const INS = [['', 'Semua instrumen'], ['NEWS2', 'NEWS2'], ['PEWS', 'PEWS'], ['MEOWS', 'MEOWS'], ['NEWTT2', 'NEWTT2'], ['NONE', 'Tanpa skor']];
const ageTxt = b => { if (!b) return ''; const d = (Date.now() - new Date(b)) / 864e5; return d < 60 ? `${Math.floor(d)} hr` : d < 730 ? `${Math.floor(d / 30.4)} bln` : `${Math.floor(d / 365.25)} th`; };

/* Dashboard unit (bab 9.5 & 14): pasien terpantau diurutkan risiko, alert inbox, refresh otomatis */
export default function Monitor() {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('pts');
  const [flt, setFlt] = useState({ unit: '', instrument: '', level: '' });
  const [qs, setQs] = useState('');
  const [open, setOpen] = useState(null);
  const [, setTick] = useState(0);
  const load = useCallback((bg = true) => {
    const p = new URLSearchParams(Object.entries(flt).filter(([, v]) => v));
    return api(`/api/ews/monitor?${p}`, 'GET', null, { background: bg }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger'));
  }, [flt, toast]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 30000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 30000); return () => clearInterval(t); }, []);
  async function ack(a, e) {
    e.stopPropagation();
    try { await api(`/api/ews/alerts/${a.alert_id}`, 'POST', { action: 'ack' }); toast('Alert diterima', a.title, 'ok'); load(); } catch (err) { toast('Gagal', err.message, 'danger'); }
  }
  const pts = useMemo(() => { const s = qs.trim().toLowerCase(); return (d?.patients || []).filter(p => !s || `${p.full_name} ${p.mrn} ${p.bed} ${p.room}`.toLowerCase().includes(s)); }, [d, qs]);
  const k = d?.kpi || {};
  const KPI = [['Pasien terpantau', k.patients, Users, ''], ['Risiko tinggi', k.high, Siren, 'high', 'high'], ['Risiko sedang', k.med, AlertTriangle, 'med', 'med'], ['Alert aktif', k.alerts, BellRing, 'warn', 'alert'],
    ['Untuk saya', k.mine, UserCheck, k.mine ? 'high' : '', null, 'inbox'], ['Terlambat observasi', k.overdue, Clock, k.overdue ? 'warn' : '', 'overdue'], ['Belum lengkap', k.incomplete, Activity, '', 'incomplete']];

  return (
    <div className="ew-page">
      <EwHero title="Monitor EWS Unit" active="svc.ews.monitor" sub={d ? `Sinkron ${fmtH(d.synced_at)} · refresh otomatis 30 dtk` : 'Memuat…'}
        right={<button className="btn ew-ghost" onClick={() => load(false)} aria-label="Muat ulang"><RefreshCw size={15} /> <span className="hide-sm">Muat ulang</span></button>}>
        <div className="ew-kpis">{KPI.map(([l, v, I, tone, lvl, tb]) => <button type="button" key={l} className={`ew-kpi${tone ? ` t-${tone}` : ''}${lvl && flt.level === lvl ? ' on' : ''}`}
          onClick={() => (tb ? setTab(tb) : lvl !== undefined && setFlt(f => ({ ...f, level: f.level === lvl ? '' : lvl || '' })))}><I size={16} aria-hidden="true" /><b>{d ? v ?? 0 : '–'}</b><span>{l}</span></button>)}</div>
      </EwHero>

      <div className="ew-bar">
        <div className="seg ew-tabs" role="tablist"><button role="tab" aria-selected={tab === 'pts'} className={tab === 'pts' ? 'on' : ''} onClick={() => setTab('pts')}><LayoutGrid size={14} /> Pasien</button>
          <button role="tab" aria-selected={tab === 'inbox'} className={tab === 'inbox' ? 'on' : ''} onClick={() => setTab('inbox')}><Inbox size={14} /> Alert inbox{k.unack ? <em className="ew-cnt">{k.unack}</em> : null}</button></div>
        <label className="field kp-search ew-q"><Search size={15} aria-hidden="true" /><input value={qs} onChange={e => setQs(e.target.value)} placeholder="Cari nama, RM, bed…" aria-label="Cari pasien" /></label>
        <select className="field ew-sel" value={flt.unit} onChange={e => setFlt({ ...flt, unit: e.target.value })} aria-label="Unit"><option value="">Semua unit</option>{(d?.units || []).map(u => <option key={u.key} value={u.key}>{u.name}</option>)}</select>
        <select className="field ew-sel" value={flt.instrument} onChange={e => setFlt({ ...flt, instrument: e.target.value })} aria-label="Instrumen">{INS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </div>
      <div className="ew-chips" role="group" aria-label="Filter level">{LEVELS.map(([v, l]) => <button key={v} type="button" className={flt.level === v ? 'on' : ''} onClick={() => setFlt({ ...flt, level: v })}>{l}</button>)}</div>

      {!d ? <div className="ew-tiles">{[0, 1, 2, 3, 4, 5].map(i => <div key={i} className="ew-tile ew-skel" />)}</div>
        : tab === 'pts' ? (pts.length ? <div className="ew-tiles">{pts.map((p, i) => {
          const tone = p.level_info?.tone || (p.ews_status && p.ews_status !== 'COMPLETE' ? 'none' : 'ok'); const due = until(p.next_due_at);
          return (
            <Link key={p.encounter_id} href={`/rme/ehr/${p.encounter_id}#ttv`} className={`ew-tile t-${tone}${p.alert ? ` al-${p.alert.priority}` : ''}`} style={{ '--i': Math.min(i, 12) }}>
              <span className="ew-strip" aria-hidden="true" />
              <div className="ew-tile-h">
                <span className={`ew-ring t-${tone}`} title={p.level_info?.label || p.ews_status || ''}><b>{p.ews_score ?? '–'}</b><small>{p.ews_instrument || 'EWS'}</small></span>
                <div className="ew-tile-id"><b>{p.full_name}</b><small>{p.mrn} · {ageTxt(p.birth_date)} · {p.gender_code === 'female' ? 'P' : p.gender_code === 'male' ? 'L' : '-'}</small><small className="ew-loc">{p.care_type === 'igd' ? 'IGD' : p.ward} · {p.room}/{p.bed}</small></div>
                <ChevronRight size={16} className="ew-go" aria-hidden="true" />
              </div>
              <div className="ew-tile-m">
                <Spark points={(p.spark || []).map(s => ({ t: s.t, v: s.v }))} />
                <div className="ew-vit">{[['TD', p.sbp != null ? `${p.sbp}/${p.dbp ?? '-'}` : '–'], ['N', p.hr ?? '–'], ['RR', p.rr ?? '–'], ['SpO₂', p.spo2 != null ? `${p.spo2}${p.o2_supplement ? '+O₂' : ''}` : '–'], ['S', p.temp ?? '–']].map(([a, b]) => <span key={a}><small>{a}</small>{b}</span>)}</div>
              </div>
              <div className="ew-tile-f">
                {p.measured_at ? <EwsBadge v={{ ews_score: p.ews_score, ews_level: p.ews_level, ews_instrument: p.ews_instrument, ews_status: p.ews_status, ews_detail: { level_info: p.level_info } }} short /> : <span className="ew-st ew-st-NONE">Belum ada TTV</span>}
                <span className={`ew-due${p.overdue ? ' late' : ''}`}><Clock size={12} aria-hidden="true" /> {p.measured_at ? (due ? (due.late ? due.text : `ukur ${due.text}`) : ago(p.measured_at)) : 'segera ukur'}</span>
                {p.alert && <span className="ew-tile-al" onClick={e => { e.preventDefault(); setOpen(p.alert.alert_id); }} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); setOpen(p.alert.alert_id); } }}><PriorityPill p={p.alert.priority} />{p.alerts_open > 1 && <em>+{p.alerts_open - 1}</em>}</span>}
              </div>
            </Link>);
        })}</div> : <div className="ew-empty"><Activity size={30} /><b>Tidak ada pasien sesuai filter</b><p>Pasien muncul otomatis saat menempati bed aktif di unit Anda (Bed Management).</p></div>)
          : (d.alerts.length ? <ul className="ew-inbox">{d.alerts.map(a => { const due = until(a.ack_due_at);
            return <li key={a.alert_id} className={`pr-${a.priority}`}><button type="button" className="ew-inbox-b" onClick={() => setOpen(a.alert_id)}>
              <PriorityPill p={a.priority} /><span className="ew-inbox-t"><b>{a.title}</b><small>{a.full_name} · {a.mrn}{a.loc ? ` · ${a.loc.ward} ${a.loc.room}/${a.loc.bed}` : ''}</small>
                <small>{ago(a.created_at)} · tier {a.tier} · {a.recipients.filter(r => r.ack_at).length}/{a.recipients.length} ack{due && ['NEW', 'SENT', 'ESCALATED'].includes(a.status) ? ` · ack ${due.text}` : ''}</small></span>
              <AlertStatus s={a.status} /></button>
              {['NEW', 'SENT', 'ESCALATED'].includes(a.status) && <button type="button" className="btn sm primary" onClick={e => ack(a, e)}><UserCheck size={14} /> Ack</button>}</li>; })}</ul>
            : <div className="ew-empty ok"><UserCheck size={30} /><b>Tidak ada alert aktif</b><p>Semua alert sudah ditindaklanjuti.</p></div>)}

      {open && <AlertModal id={open} onClose={() => setOpen(null)} onDone={() => load()} />}
    </div>
  );
}
