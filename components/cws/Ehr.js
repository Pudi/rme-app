'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Bot, ClipboardCheck, FileSignature, PersonStanding, FileClock, WifiOff, FlaskConical, HeartPulse, LayoutDashboard, LogOut, MoreHorizontal, NotebookPen, Pill, RefreshCw, Route, ShieldAlert, Stethoscope } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { MppChip } from '../mpp/MppChip';
import { PayerPill, PatientAvatar, SEX_NAME, ageFull, rm7, hm, dmy, dur } from '../rme/common';
import { Summary, Vitals, Diagnoses, Timeline } from './EhrClinical';
import { Prescriptions, Services } from './EhrOrders';
import { Soap } from './EhrSoap';
import { CpptBoard } from './CpptBoard';
import { Discharge, AiDrawer } from './EhrStatus';
import CpPatient from '../cp/CpPatient';
import { Assessments, allergyState, fallRisk } from './EhrAssessment';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';
import ConsentHub from '../dcms/ConsentHub';
import { BloodPanel, DietPanel } from '../bg/EhrBloodDiet';
import { Droplet, Scissors } from 'lucide-react';
import OrJourney from '../orms/OrJourney';
import ConsentChip from '../dcms/ConsentChip';
import { useCan } from '../Shell';

/* Unified Clinical Workspace — EHR satu episode.
   v0.46: navigasi utama hanya SOAP, Snapshot Klinis, Timeline & Log; modul lain lewat menu "Lainnya" / ikon di dalam SOAP */
const NAV = [['soap', 'SOAP', NotebookPen], ['sum', 'Snapshot Klinis', LayoutDashboard], ['log', 'Timeline & Log', FileClock]];
const MORE = [['asm', 'Pengkajian', ClipboardCheck], ['ttv', 'TTV & EWS', HeartPulse], ['cppt', 'Daftar CPPT', NotebookPen], ['dx', 'Diagnosa', Stethoscope],
  ['rx', 'Resep', Pill], ['pen', 'Penunjang', FlaskConical], ['bg', 'Darah & Gizi', Droplet], ['cp', 'Clinical Pathway', Route], ['consent', 'Persetujuan', FileSignature], ['ops', 'Operasi', Scissors], ['status', 'Status Pasien', LogOut]];
const ALL = [...NAV, ...MORE];
export default function Ehr({ id: propId }) {
  // id dari URL: kerangka halaman EHR yang di-cache service worker bisa dipakai untuk pasien mana pun saat offline
  const pathname = usePathname();
  const id = pathname?.startsWith('/rme/ehr/') ? decodeURIComponent(pathname.split('/')[3] || propId) : propId;
  const toast = useToast();
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState(null);
  const [ai, setAi] = useState(false);
  const [more, setMore] = useState(false);
  const consentRead = useCan('svc.consent.dashboard').read;
  const opsRead = useCan('svc.ibs.jadwal').read || useCan('svc.ibs.jadwal.request').read;
  const moreRef = useRef(null);
  const load = useCallback(bg => api(`/api/cws/encounters/${id}`, 'GET', undefined, { background: !!bg }).then(x => { setD(x); setError(null); }).catch(setError), [id]);
  useEffect(() => { load(); }, [load]);
  // Real-time: perubahan oleh PPA lain (TTV, CPPT, order, hasil, resep, tim) langsung tampil tanpa muat ulang halaman
  useRealtime(['ehr', 'orders', 'pharmacy', 'worklist'], () => { if (!document.hidden) load(true); }, { ref: id, wait: 800 });
  useEffect(() => { const h = () => load(); window.addEventListener('rme-synced', h); window.addEventListener('online', h); return () => { window.removeEventListener('rme-synced', h); window.removeEventListener('online', h); }; }, [load]);
  // Tab awal: dari #hash; bila tidak ada → pasien rawat jalan yang belum selesai langsung ke SOAP, lainnya Snapshot Klinis
  useEffect(() => { if (!d || tab) return; const h = window.location.hash.slice(1);
    setTab(ALL.some(n => n[0] === h) ? h : d.type === 'RJ' && !['done', 'cancelled', 'referred'].includes(d.status) ? 'soap' : 'sum'); }, [d, tab]);
  useEffect(() => { if (!more) return; const h = ev => { if (!moreRef.current?.contains(ev.target)) setMore(false); }; document.addEventListener('pointerdown', h); return () => document.removeEventListener('pointerdown', h); }, [more]);
  const go = t => { setTab(t); setMore(false); history.replaceState(null, '', `#${t}`); window.scrollTo({ top: 0, behavior: 'smooth' }); };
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
  const badge = { soap: d.notes.filter(n => n.status === 'draft').length ? 'draft' : null, cppt: d.notes.filter(n => n.status === 'draft').length || null, pen: pendingOrders || null, rx: d.prescriptions.filter(x => x.status === 'ordered').length || null,
    status: d.discharge && !d.discharge.revoked_at ? '✓' : null, asm: (d.assessments || []).filter(a => a.status === 'draft').length || null, cp: d.pathways.reduce((n, x) => n + (x.status === 'active' ? x.overdue || 0 : 0), 0) || (d.pathway_suggestions.length && !d.pathways.some(x => x.status === 'active') ? 'baru' : null) };
  return (
    <div className="ehr">
      <header className="ehr-head eh2">
        <Link href={`/rme/worklist?encounter=${id}`} className="icon-btn" aria-label="Kembali ke worklist"><ArrowLeft size={18} /></Link>
        <div className="ehr-id">
          <h2><PatientAvatar sex={p.sex} size={16} cls="eh2-av" /><span className="eh2-name">{tmp ? tmp[1] : p.name}</span>{p.temporary && <span className="wl-badge esi-0">Identitas sementara</span>}</h2>
          <div className="eh2-chips">
            {tmp ? <span className="chip"><b>ID</b> {tmp[2]}</span> : <span className="chip" title="No. RM"><b>{rm7(p.mrn) || '-'}</b></span>}
            <span className="chip">{SEX_NAME[p.sex] || '-'} · {ageFull(p.birth_date) || `${p.age ?? '?'} th`}</span>
            <span className="chip"><b>{d.type === 'IGD' ? 'IGD' : d.type === 'RI' ? 'RI' : 'RJ'}</b> {bed ? `${bed.ward} · ${bed.room}/${bed.bed}` : e.clinic || ''}</span>
            {e.esi && <span className={`chip esi-${e.esi}`}>ESI {e.esi}</span>}
            {los != null && d.type !== 'RJ' && <span className="chip">LOS {dur(los)}</span>}
            <PayerPill code={e.payer_code} label={e.payer} />
            {d.type === 'RI' && <MppChip id={id} />}
            <button type="button" className={`chip as-chip ${al.kind}`} onClick={() => go('asm')} title="Buka Pengkajian & Alergi">{al.kind === 'yes' && <AlertTriangle size={12} />}{al.text}</button>
            <ConsentChip id={id} onClick={() => go('consent')} tick={tab} />
            {fall && <button type="button" className="chip as-chip fall" onClick={() => go('asm')}><PersonStanding size={12} /> Risiko jatuh tinggi</button>}
          </div>
        </div>
        <div className="eh2-acts">
          <button type="button" className="eh2-ic" onClick={() => load()} title="Muat ulang" aria-label="Muat ulang"><RefreshCw size={17} /></button>
          {d.can.cppt && <button type="button" className="eh2-ic ai" onClick={() => setAi(true)} title="AI Assistant" aria-label="AI Assistant"><Bot size={18} /></button>}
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
          <div className="eh2-more" ref={moreRef}>
            <button className={MORE.some(m => m[0] === tab) ? 'on' : ''} onClick={() => setMore(v => !v)} aria-expanded={more} aria-haspopup="menu">
              <MoreHorizontal size={16} /> <span>{MORE.find(m => m[0] === tab)?.[1] || 'Lainnya'}</span>{MORE.some(m => badge[m[0]]) && <em>•</em>}</button>
            {more && <div className="eh2-menu" role="menu">{MORE.filter(m => (m[0] !== 'consent' || consentRead) && (m[0] !== 'ops' || opsRead)).map(([k, label, Icon]) => <button key={k} role="menuitem" className={tab === k ? 'on' : ''} onClick={() => go(k)}>
              <Icon size={15} /> <span>{label}</span>{badge[k] && <em>{badge[k]}</em>}</button>)}</div>}
          </div>
          <div className="ehr-nav-sec">DPJP</div>
          <div className="ehr-dpjp">{dpjp ? <><b>{dpjp.nama}</b><small>{dpjp.group_name}</small></> : <small className="muted">Belum ditetapkan</small>}</div>
          <div className="ehr-nav-sec">Masuk</div>
          <div className="ehr-dpjp"><small>{dmy(e.arrival_at)} {hm(e.arrival_at)}</small></div>
        </nav>
        <main className="ehr-main">
          {tab === 'soap' && <Soap key={id} {...ctx} />}
          {tab === 'sum' && <Summary {...ctx} />}
          {tab === 'asm' && <Assessments {...ctx} />}
          {tab === 'ttv' && <Vitals {...ctx} />}
          {tab === 'cppt' && <CpptBoard {...ctx} />}
          {tab === 'dx' && <Diagnoses {...ctx} />}
          {tab === 'rx' && <Prescriptions {...ctx} />}
          {tab === 'pen' && <Services {...ctx} />}
          {tab === 'cp' && <CpPatient {...ctx} />}
          {tab === 'status' && <Discharge {...ctx} />}
          {tab === 'consent' && <ConsentHub encounterId={id} compact />}
          {tab === 'bg' && <div className="bg-ehr"><BloodPanel {...ctx} /><DietPanel {...ctx} /></div>}
          {tab === 'ops' && <OrJourney {...ctx} />}
          {tab === 'log' && <Timeline {...ctx} />}
        </main>
      </div>
      {ai && <AiDrawer {...ctx} onClose={() => setAi(false)} />}
    </div>
  );
}
