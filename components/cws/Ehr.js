'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Bot, ClipboardCheck, PersonStanding, FileClock, WifiOff, FlaskConical, HeartPulse, LayoutDashboard, LogOut, NotebookPen, Pill, RefreshCw, Route, ShieldAlert, Stethoscope } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { PayerPill, hm, dmy, dur } from '../rme/common';
import { Summary, Vitals, Cppt, Diagnoses, Timeline } from './EhrClinical';
import { Prescriptions, Services } from './EhrOrders';
import { Discharge, Pathways, AiDrawer } from './EhrStatus';
import { Assessments, allergyState, fallRisk } from './EhrAssessment';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';

/* Unified Clinical Workspace — EHR satu episode (tata letak mengikuti RME RTN: navigasi kiri, strip pasien, kartu snapshot) */
const NAV = [
  ['sum', 'Snapshot Klinis', LayoutDashboard], ['asm', 'Pengkajian', ClipboardCheck], ['ttv', 'TTV & EWS', HeartPulse], ['cppt', 'CPPT / SOAP', NotebookPen], ['dx', 'Diagnosa', Stethoscope],
  ['rx', 'Resep', Pill], ['pen', 'Penunjang', FlaskConical], ['cp', 'Clinical Pathway', Route], ['status', 'Status Pasien', LogOut], ['log', 'Timeline & Log', FileClock],
];
export default function Ehr({ id: propId }) {
  // id dari URL: kerangka halaman EHR yang di-cache service worker bisa dipakai untuk pasien mana pun saat offline
  const pathname = usePathname();
  const id = pathname?.startsWith('/rme/ehr/') ? decodeURIComponent(pathname.split('/')[3] || propId) : propId;
  const toast = useToast();
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('sum');
  const [ai, setAi] = useState(false);
  const load = useCallback(bg => api(`/api/cws/encounters/${id}`, 'GET', undefined, { background: !!bg }).then(x => { setD(x); setError(null); }).catch(setError), [id]);
  useEffect(() => { load(); }, [load]);
  // Real-time: perubahan oleh PPA lain (TTV, CPPT, order, hasil, resep, tim) langsung tampil tanpa muat ulang halaman
  useRealtime(['ehr', 'orders', 'pharmacy', 'worklist'], () => { if (!document.hidden) load(true); }, { ref: id, wait: 800 });
  useEffect(() => { const h = () => load(); window.addEventListener('rme-synced', h); window.addEventListener('online', h); return () => { window.removeEventListener('rme-synced', h); window.removeEventListener('online', h); }; }, [load]);
  useEffect(() => { const h = window.location.hash.slice(1); if (NAV.some(n => n[0] === h)) setTab(h); }, []);
  const go = t => { setTab(t); history.replaceState(null, '', `#${t}`); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  if (error) return <div className="ehr"><p className="nc-callout warn"><ShieldAlert size={16} /> {error.message}</p>
    {error.data?.breakGlass && <Link className="btn" href={`/rme/worklist?encounter=${id}`}>Buka Worklist untuk Emergency Break Glass</Link>}</div>;
  if (!d) return <div className="ehr"><p className="muted">Memuat rekam medis…</p></div>;
  const p = d.patient, e = d.encounter;
  const tmp = p.temporary ? p.name.match(/^(.*?)\s+(TMP-[\w-]+)$/) : null; // Mr. X / Mr. Y + ID sementara
  const bed = d.beds.find(b => b.status === 'active');
  const dpjp = d.team.find(t => t.assignment_role === 'PRIMARY_DPJP' && !t.valid_to);
  const los = e.arrival_at ? Math.max(0, Math.round((Date.now() - new Date(e.arrival_at)) / 60000)) : null;
  const ctx = { d, id, reload: load, toast, go, can: d.can };
  const al = allergyState(d), fall = fallRisk(d);
  const pendingOrders = d.orders.filter(o => ['ordered', 'accepted', 'in_progress'].includes(o.status)).length;
  const badge = { cppt: d.notes.filter(n => n.status === 'draft').length || null, pen: pendingOrders || null, rx: d.prescriptions.filter(x => x.status === 'ordered').length || null,
    status: d.discharge && !d.discharge.revoked_at ? '✓' : null, asm: (d.assessments || []).filter(a => a.status === 'draft').length || null, cp: d.pathway_suggestions.length ? 'baru' : null };
  return (
    <div className="ehr">
      <header className="ehr-head">
        <Link href={`/rme/worklist?encounter=${id}`} className="icon-btn" aria-label="Kembali ke worklist"><ArrowLeft size={18} /></Link>
        <div className={`ehr-av ${p.sex === 'P' ? 'f' : 'm'}`} aria-hidden>{(tmp ? tmp[1] : p.name).replace(/\./g, '').split(' ').map(s => s[0]).slice(0, 2).join('')}</div>
        <div className="ehr-id">
          <h2>{tmp ? tmp[1] : p.name}{p.temporary && <span className="wl-badge esi-0">Identitas sementara</span>}</h2>
          <div className="ehr-chips">
            {tmp ? <span className="chip"><b>ID sementara</b> {tmp[2]}</span> : <span className="chip"><b>RM</b> {p.mrn || '-'}</span>}
            <span className="chip">{p.sex === 'P' ? 'Perempuan' : p.sex === 'L' ? 'Laki-laki' : '-'} · {p.age ?? '?'} th</span>
            <span className="chip"><b>{d.type === 'IGD' ? 'IGD' : d.type === 'RI' ? 'Rawat Inap' : 'Rawat Jalan'}</b> {bed ? `${bed.ward} · ${bed.room}/${bed.bed}` : e.clinic || ''}</span>
            {e.esi && <span className={`chip esi-${e.esi}`}>ESI {e.esi}</span>}
            {los != null && <span className="chip">LOS {dur(los)}</span>}
            <PayerPill code={e.payer_code} label={e.payer} />
            <span className="chip muted">{e.encounter_number}</span>
            <button type="button" className={`chip as-chip ${al.kind}`} onClick={() => go('asm')} title="Buka Pengkajian & Alergi">{al.kind === 'yes' && <AlertTriangle size={12} />}{al.text}</button>
            {fall && <button type="button" className="chip as-chip fall" onClick={() => go('asm')}><PersonStanding size={12} /> Risiko jatuh tinggi</button>}
          </div>
        </div>
        <div className="ehr-actions">
          <button className="btn sm" onClick={load}><RefreshCw size={14} /> Muat ulang</button>
          {d.can.cppt && <button className="btn sm primary" onClick={() => setAi(true)}><Bot size={15} /> AI Assistant</button>}
        </div>
      </header>
      {d._offline && <div className="offline-banner"><WifiOff size={17} /><span><b>Mode offline</b> — data tersimpan di perangkat per {new Date(d._cachedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}. Input TTV, CPPT, diagnosa, resep & order disimpan dan dikirim otomatis saat online.</span></div>}
      {d.access.via === 'break_glass' && <div className="wl-bg-banner"><ShieldAlert size={18} /><span>Akses darurat (Break Glass) aktif s.d. {hm(d.access.expires_at)} — seluruh tindakan diaudit dan direview.</span></div>}
      {d.critical.length > 0 && <button className="ehr-crit" onClick={() => go('pen')}><AlertTriangle size={18} /> <b>Nilai kritis belum dikonfirmasi:</b> {d.critical.map(c => `${c.name} ${c.value_num ?? c.value_text ?? ''} ${c.unit || ''}`).join(' · ')}</button>}
      <div className="ehr-body">
        <nav className="ehr-nav" aria-label="Bagian rekam medis">
          <div className="ehr-nav-sec">Informasi Pasien</div>
          {NAV.map(([k, label, Icon]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => go(k)} aria-current={tab === k ? 'page' : undefined}>
            <Icon size={16} /> <span>{label}</span>{badge[k] && <em>{badge[k]}</em>}</button>)}
          <div className="ehr-nav-sec">DPJP</div>
          <div className="ehr-dpjp">{dpjp ? <><b>{dpjp.nama}</b><small>{dpjp.group_name}</small></> : <small className="muted">Belum ditetapkan</small>}</div>
          <div className="ehr-nav-sec">Masuk</div>
          <div className="ehr-dpjp"><small>{dmy(e.arrival_at)} {hm(e.arrival_at)}</small></div>
        </nav>
        <main className="ehr-main">
          {tab === 'sum' && <Summary {...ctx} />}
          {tab === 'asm' && <Assessments {...ctx} />}
          {tab === 'ttv' && <Vitals {...ctx} />}
          {tab === 'cppt' && <Cppt {...ctx} openAi={() => setAi(true)} />}
          {tab === 'dx' && <Diagnoses {...ctx} />}
          {tab === 'rx' && <Prescriptions {...ctx} />}
          {tab === 'pen' && <Services {...ctx} />}
          {tab === 'cp' && <Pathways {...ctx} />}
          {tab === 'status' && <Discharge {...ctx} />}
          {tab === 'log' && <Timeline {...ctx} />}
        </main>
      </div>
      {ai && <AiDrawer {...ctx} onClose={() => setAi(false)} />}
    </div>
  );
}
