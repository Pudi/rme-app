'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Bot, ChevronDown, Fingerprint, GitMerge, UserRoundSearch, ClipboardCheck, FileSignature, PersonStanding, FileClock, WifiOff, FlaskConical, HeartPulse, LayoutDashboard, LogOut, MoreHorizontal, NotebookPen, Pill, RefreshCw, Route, ShieldAlert, Siren, Stethoscope } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { MppChip } from '../mpp/MppChip';
import CostChip from '../bil/CostChip';
import { BgLive } from '../rme/BreakGlass';
import { PayerPill, PatientAvatar, SEX_NAME, ageFull, rm7, hm, dmy, dur } from '../rme/common';
import { Summary, Vitals, Timeline } from './EhrClinical';
import { DiagnosaTindakan } from './EhrDxTx';
import EhrDeath from '../ucod/EhrDeath';
import { Services } from './EhrOrders';
import { Soap } from './EhrSoap';
import { CpptBoard } from './CpptBoard';
import { Discharge, AiDrawer } from './EhrStatus';
import CpPatient from '../cp/CpPatient';
import { allergyState, fallRisk } from './EhrAssessment';
import AsmHub from './EhrAsmHub';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';
import ConsentHub from '../dcms/ConsentHub';
import { BloodPanel, DietPanel } from '../bg/EhrBloodDiet';
import { Droplet, Scissors, PillBottle } from 'lucide-react';
import MedTab from '../imms/MedTab';
import OrJourney from '../orms/OrJourney';
import ConsentChip from '../dcms/ConsentChip';
import EhrDischarge from '../dps/EhrDischarge';
import { TriageBanner, TriageTab, useTriage } from './EhrTriage';
import DeviceLink from '../mdc/DeviceLink';
import { PlugZap, Wind, ScrollText } from 'lucide-react';
import EhrIcu from '../icu/EhrIcu';

import { useCan } from '../Shell';

/* Unified Clinical Workspace — EHR satu episode.
   v0.46: navigasi utama hanya SOAP, Snapshot Klinis, Timeline & Log; modul lain lewat menu "Lainnya" / ikon di dalam SOAP */
const NAV = [['soap', 'SOAP', NotebookPen], ['sum', 'Snapshot Klinis', LayoutDashboard], ['log', 'Timeline & Log', FileClock]];
const MORE = [['asm', 'Pengkajian', ClipboardCheck], ['ttv', 'TTV & EWS', HeartPulse], ['cppt', 'Daftar CPPT', NotebookPen], ['dx', 'Diagnosa & Tindakan', Stethoscope],
  ['med', 'Obat & Farmasi', PillBottle], ['pen', 'Penunjang', FlaskConical], ['alat', 'Alat Medis', PlugZap], ['bg', 'Darah & Gizi', Droplet], ['cp', 'Clinical Pathway', Route], ['consent', 'Persetujuan', FileSignature], ['ops', 'Operasi', Scissors], ['status', 'Status Pasien', LogOut]];
/* v0.96.0: menu dirapikan — Pengkajian PPI & Kemoterapi menjadi bagian Pengkajian; Resep menjadi bagian Obat & Farmasi.
   Tautan/kunci lama (#ppi, #kemo, #rx, go('rx')) diarahkan ke tab induk + bagian di dalamnya. */
const ALIAS = { ppi: ['asm', 'ppi'], kemo: ['asm', 'kemo'], rx: ['med', 'resep'] };
// v0.87.0: kunjungan IGD → tab Triase di urutan pertama dan menjadi tab awal
const TRI = ['tri', 'Triase', Siren];
// v0.91.0: Observasi Intensif (ICU/ICCU/PICU/NICU/HCU) — tampil di navigasi utama saat pasien menempati bed intensif
const ICU = ['icu', 'Observasi Intensif', Wind];
// v0.96.1: di menu Lainnya, Observasi Intensif (bila tidak tampil di navigasi utama) berada tepat di atas Status Pasien
const moreWithIcu = on => (on ? MORE.flatMap(m => (m[0] === 'status' ? [ICU, m] : [m])) : MORE);
// v0.103.0: Sertifikat Kematian (UCoD) — tampil di menu Lainnya hanya untuk episode dengan disposisi "Meninggal", tepat di bawah Status Pasien
const SK = ['sk', 'Sertifikat Kematian', ScrollText];
const withSk = (list, on) => (on ? [...list, SK] : list);
const INTENSIVE = ['icu', 'hcu', 'nicu', 'picu'];
const ALL = [TRI, ICU, ...NAV, ...MORE, SK];
export default function Ehr({ id: propId }) {
  // id dari URL: kerangka halaman EHR yang di-cache service worker bisa dipakai untuk pasien mana pun saat offline
  const pathname = usePathname();
  const id = pathname?.startsWith('/rme/ehr/') ? decodeURIComponent(pathname.split('/')[3] || propId) : propId;
  const toast = useToast();
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState(null);
  const [sub, setSub] = useState(null); // bagian di dalam tab induk (mis. Pengkajian › PPI), n = pemicu agar go() yang sama diproses ulang
  const [ai, setAi] = useState(false);
  const [more, setMore] = useState(false);
  const consentRead = useCan('svc.consent.dashboard').read;
  const opsRead = useCan('svc.ibs.jadwal').read || useCan('svc.ibs.jadwal.request').read;
  const ppiRead = useCan('svc.ppi.patients.monitor').read || useCan('svc.ppi.patients').read;
  const dpsRead = useCan('svc.pulang.dashboard.plan').read || useCan('svc.pulang.dashboard.summary').read;
  const icuRead = useCan('svc.icu.monitor.chart').read || useCan('svc.icu.monitor').read;
  const skRead = useCan('svc.kematian.daftar').read;
  const moreRef = useRef(null);
  const isIgd = d?.type === 'IGD';
  const [tri, loadTri] = useTriage(id, isIgd);
  const load = useCallback(bg => api(`/api/cws/encounters/${id}`, 'GET', undefined, { background: !!bg }).then(x => { setD(x); setError(null); }).catch(setError), [id]);
  useEffect(() => { load(); }, [load]);
  // Real-time: perubahan oleh PPA lain (TTV, CPPT, order, hasil, resep, tim) langsung tampil tanpa muat ulang halaman
  useRealtime(['ehr', 'orders', 'pharmacy', 'worklist'], () => { if (!document.hidden) load(true); }, { ref: id, wait: 800 });
  useEffect(() => { const h = () => load(); window.addEventListener('rme-synced', h); window.addEventListener('online', h); return () => { window.removeEventListener('rme-synced', h); window.removeEventListener('online', h); }; }, [load]);
  // Tab awal: dari #hash; bila tidak ada → pasien rawat jalan yang belum selesai langsung ke SOAP, lainnya Snapshot Klinis
  useEffect(() => { if (!d || tab) return; const [h, sb] = ALIAS[window.location.hash.slice(1)] || [window.location.hash.slice(1), null];
    if (sb) setSub({ k: sb, n: 0 });
    setTab(ALL.some(n => n[0] === h) && (h !== 'tri' || d.type === 'IGD') ? h : d.type === 'IGD' ? 'tri' : d.type === 'RJ' && !['done', 'cancelled', 'referred'].includes(d.status) ? 'soap' : 'sum'); }, [d, tab]);
  useEffect(() => { if (!more) return; const h = ev => { if (!moreRef.current?.contains(ev.target)) setMore(false); }; document.addEventListener('pointerdown', h); return () => document.removeEventListener('pointerdown', h); }, [more]);
  const go = t => { const [tb, sb] = ALIAS[t] || [t, null]; setTab(tb); setSub(sb ? { k: sb, n: Date.now() } : null); setMore(false); history.replaceState(null, '', `#${t}`); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  if (error) return <div className="ehr"><p className="nc-callout warn"><ShieldAlert size={16} /> {error.message}</p>
    {error.data?.breakGlass && <Link className="btn" href={`/rme/worklist?encounter=${id}`}>Buka Worklist untuk Emergency Break Glass</Link>}</div>;
  if (!d) return <div className="ehr"><p className="muted">Memuat rekam medis…</p></div>;
  const p = d.patient, e = d.encounter;
  const tmp = p.temporary ? p.name.match(/^(.*?)\s+(TMP-[\w-]+)$/) : null; // Mr. X / Mr. Y + ID sementara
  const bed = d.beds.find(b => b.status === 'active');
  const dpjp = d.team.find(t => t.assignment_role === 'PRIMARY_DPJP' && !t.valid_to);
  const los = e.arrival_at ? Math.max(0, Math.round((Date.now() - new Date(e.arrival_at)) / 60000)) : null;
  const ctx = { d, id, reload: load, toast, go, can: d.can };
  // Rawat inap (pernah menempati bed non-IGD): tombol Status Pasien menjadi alur Pemulangan (discharge planning & resume pulang)
  const dpsOn = dpsRead && d.beds.some(b => b.care_type && b.care_type !== 'igd');
  const icuOn = icuRead && d.beds.some(b => b.status === 'active' && INTENSIVE.includes(b.care_type));
  const skOn = skRead && d.discharge?.disposition === 'meninggal' && !d.discharge.revoked_at;
  const nm = (k, l) => (k === 'status' && dpsOn ? 'Pemulangan' : l);
  const al = allergyState(d), fall = fallRisk(d);
  const pendingOrders = d.orders.filter(o => ['ordered', 'accepted', 'in_progress'].includes(o.status)).length;
  const badge = { tri: d.type === 'IGD' && tri && !tri.closed && (!tri.current || (tri.due_at && new Date(tri.due_at) <= Date.now())) ? '!' : null, soap: d.notes.filter(n => n.status === 'draft').length ? 'draft' : null, cppt: d.notes.filter(n => n.status === 'draft').length || null, pen: pendingOrders || null, med: d.prescriptions.filter(x => x.status === 'ordered').length || null,
    status: d.discharge && !d.discharge.revoked_at ? '✓' : null, asm: (d.assessments || []).filter(a => a.status === 'draft').length || null, cp: d.pathways.reduce((n, x) => n + (x.status === 'active' ? x.overdue || 0 : 0), 0) || (d.pathway_suggestions.length && !d.pathways.some(x => x.status === 'active') ? 'baru' : null) };
  return (
    <div className="ehr">
      <header className="ehr-head eh2">
        <Link href={`/rme/worklist?encounter=${id}`} className="icon-btn" aria-label="Kembali ke worklist"><ArrowLeft size={18} /></Link>
        <div className="ehr-id">
          <h2><PatientAvatar sex={p.sex} size={16} cls="eh2-av" /><span className="eh2-name">{tmp ? tmp[1] : p.name}</span>{p.temporary && <span className="eh2-tmp" title="Identitas sementara — pasien belum teridentifikasi"><UserRoundSearch size={12} aria-hidden="true" /><span className="eh2-tmp-l">Identitas </span>sementara</span>}</h2>
          <div className="eh2-chips">
            {tmp ? <span className="chip eh2-tid" title="ID sementara (tertera di gelang)"><Fingerprint size={11} aria-hidden="true" /> <b>{tmp[2]}</b></span> : <span className="chip" title="No. RM"><b>{rm7(p.mrn) || '-'}</b></span>}
            <span className="chip">{SEX_NAME[p.sex] || '-'} · {ageFull(p.birth_date) || `${p.age ?? '?'} th`}</span>
            <span className="chip"><b>{d.type === 'IGD' ? 'IGD' : d.type === 'RI' ? 'RI' : 'RJ'}</b> {bed ? `${bed.ward} · ${bed.room}/${bed.bed}` : e.clinic || ''}</span>
            {d.type === 'IGD' ? <button type="button" className={`chip as-chip esi-${e.esi || 0}`} onClick={() => go('tri')} title="Buka Triase">{e.esi ? `ESI ${e.esi}` : 'Belum triase'}</button>
              : e.esi && <span className={`chip esi-${e.esi}`}>ESI {e.esi}</span>}
            {los != null && d.type !== 'RJ' && <span className="chip">LOS {dur(los)}</span>}
            <PayerPill code={e.payer_code} label={e.payer} />
            <CostChip id={id} payerCode={e.payer_code} tick={tab} />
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
      {d.type === 'IGD' && <TriageBanner t={tri} active={tab === 'tri'} onOpen={() => go('tri')} />}
      {p.temporary && <TempIdentity tmpId={tmp?.[2]} e={e} sex={SEX_NAME[p.sex]} age={p.age} pid={p.patient_id} />}
      {d._offline && <div className="offline-banner"><WifiOff size={17} /><span><b>Mode offline</b> — data tersimpan di perangkat per {new Date(d._cachedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}. Input TTV, CPPT, diagnosa, resep & order disimpan dan dikirim otomatis saat online.</span></div>}
      {d.access.via === 'break_glass' && <BgLive expiresAt={d.access.expires_at} startedAt={d.access.started_at} onExpire={() => load()} />}
      {d.critical.length > 0 && <button className="ehr-crit" onClick={() => go('pen')}><AlertTriangle size={18} /> <b>Nilai kritis belum dikonfirmasi:</b> {d.critical.map(c => `${c.name} ${c.value_num ?? c.value_text ?? ''} ${c.unit || ''}`).join(' · ')}</button>}
      <div className="ehr-body">
        <nav className="ehr-nav" aria-label="Bagian rekam medis">
          <div className="ehr-nav-sec">Informasi Pasien</div>
          {[...(d.type === 'IGD' ? [TRI, ...NAV] : NAV), ...(icuOn ? [ICU] : [])].map(([k, label, Icon]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => go(k)} aria-current={tab === k ? 'page' : undefined}>
            <Icon size={16} /> <span>{label}</span>{badge[k] && <em>{badge[k]}</em>}</button>)}
          <div className="eh2-more" ref={moreRef}>
            <button className={MORE.some(m => m[0] === tab) || (tab === 'icu' && !icuOn) || (tab === 'sk' && skOn) ? 'on' : ''} onClick={() => setMore(v => !v)} aria-expanded={more} aria-haspopup="menu">
              <MoreHorizontal size={16} /> <span>{MORE.some(m => m[0] === tab) ? nm(tab, MORE.find(m => m[0] === tab)[1]) : tab === 'icu' && !icuOn ? ICU[1] : tab === 'sk' && skOn ? SK[1] : 'Lainnya'}</span>{MORE.some(m => badge[m[0]]) && <em>•</em>}</button>
            {more && <div className="eh2-menu" role="menu">{withSk(moreWithIcu(icuRead && !icuOn), skOn).filter(m => (m[0] !== 'consent' || consentRead) && (m[0] !== 'ops' || opsRead)).map(([k, label, Icon]) => <button key={k} role="menuitem" className={tab === k ? 'on' : ''} onClick={() => go(k)}>
              <Icon size={15} /> <span>{nm(k, label)}</span>{badge[k] && <em>{badge[k]}</em>}</button>)}</div>}
          </div>
          <div className="ehr-nav-sec">DPJP</div>
          <div className="ehr-dpjp">{dpjp ? <><b>{dpjp.nama}</b><small>{dpjp.group_name}</small></> : <small className="muted">Belum ditetapkan</small>}</div>
          <div className="ehr-nav-sec">Masuk</div>
          <div className="ehr-dpjp"><small>{dmy(e.arrival_at)} {hm(e.arrival_at)}</small></div>
        </nav>
        <main className="ehr-main">
          {tab === 'tri' && d.type === 'IGD' && <TriageTab id={id} d={d} t={tri} reload={() => { loadTri(); load(true); }} toast={toast} />}
          {tab === 'soap' && <Soap key={id} {...ctx} />}
          {tab === 'sum' && <Summary {...ctx} />}
          {tab === 'asm' && <AsmHub {...ctx} sub={sub} ppiRead={ppiRead} />}
          {tab === 'ttv' && <Vitals {...ctx} />}
          {tab === 'cppt' && <CpptBoard {...ctx} />}
          {tab === 'dx' && <DiagnosaTindakan {...ctx} />}
          {tab === 'med' && <MedTab {...ctx} sub={sub} />}
          {tab === 'pen' && <Services {...ctx} />}
          {tab === 'alat' && <div className="ehr-stack"><DeviceLink id={id} toast={toast} onApplied={() => load(true)} canWrite={!!(d.can?.cppt || d.can?.order)} /></div>}
          {tab === 'cp' && <CpPatient {...ctx} />}
          {tab === 'status' && (dpsOn ? <EhrDischarge {...ctx} /> : <Discharge {...ctx} />)}
          {tab === 'consent' && <ConsentHub encounterId={id} compact />}
          {tab === 'bg' && <div className="bg-ehr"><BloodPanel {...ctx} /><DietPanel {...ctx} /></div>}
          {tab === 'ops' && <OrJourney {...ctx} />}
          {tab === 'icu' && icuRead && <EhrIcu {...ctx} />}
          {tab === 'sk' && skRead && <EhrDeath {...ctx} />}
          {tab === 'log' && <Timeline {...ctx} />}
        </main>
      </div>
      {ai && <AiDrawer {...ctx} onClose={() => setAi(false)} />}
    </div>
  );
}

/* Panel identitas sementara (v0.69.5): pasien tanpa identitas (Mr. X / Mrs. Y) — nama tidak ditutupi badge,
   ID gelang menonjol, waktu tanpa identitas berjalan, dan jalan pintas rekonsiliasi bagi petugas MPI. */
function TempIdentity({ tmpId, e, sex, age, pid }) {
  const merge = useCan('master.mdi.mpi.merge');
  const key = `eh2-tmp:${pid}`;
  const [open, setOpen] = useState(true);
  const [, tick] = useState(0);
  useEffect(() => { try { const v = sessionStorage.getItem(key); if (v === '0' || (v == null && window.matchMedia('(max-width: 560px)').matches)) setOpen(false); } catch {} const t = setInterval(() => tick(x => x + 1), 60000); return () => clearInterval(t); }, [key]);
  const toggle = () => setOpen(v => { try { sessionStorage.setItem(key, v ? '0' : '1'); } catch {} return !v; });
  const since = e.arrival_at ? Math.max(0, Math.round((Date.now() - new Date(e.arrival_at)) / 60000)) : null;
  return (
    <section className={`eh2-ti${open ? ' open' : ''}`} aria-label="Identitas sementara">
      <button type="button" className="eh2-ti-h" onClick={toggle} aria-expanded={open}>
        <span className="eh2-ti-ic" aria-hidden="true"><UserRoundSearch size={18} /></span>
        <span className="eh2-ti-t"><b>Pasien belum teridentifikasi</b>
          <small>ID gelang <code>{tmpId || '—'}</code>{since != null ? ` · tanpa identitas ${since >= 1440 ? `${Math.floor(since / 1440)} hari ${Math.floor((since % 1440) / 60)} j` : dur(since)}` : ''}</small></span>
        <ChevronDown size={16} className="eh2-ti-cv" aria-hidden="true" />
      </button>
      {open && <div className="eh2-ti-b">
        <ul className="eh2-ti-k">
          <li><small>Perkiraan</small><b>{[sex, age != null ? `±${age} th` : null].filter(Boolean).join(' · ') || '—'}</b></li>
          <li><small>Tiba</small><b>{e.arrival_at ? `${dmy(e.arrival_at)} ${hm(e.arrival_at)}` : '—'}</b></li>
          {e.arrival_source && <li><small>Cara datang</small><b>{e.arrival_source}</b></li>}
        </ul>
        <p className="eh2-ti-n"><Fingerprint size={14} aria-hidden="true" /> <span>Verifikasi dengan <b>ID sementara di gelang</b> sebelum memberi obat, transfusi, mengambil sampel, atau tindakan. Seluruh catatan otomatis pindah ke rekam medis asli setelah identitas digabungkan.</span></p>
        {merge.write ? <Link className="btn sm primary eh2-ti-a" href="/master/mpi/rekonsiliasi"><GitMerge size={14} aria-hidden="true" /> Lengkapi / gabungkan identitas</Link>
          : <p className="muted small eh2-ti-a">Identitas dilengkapi petugas pendaftaran di MPI › Rekonsiliasi & Merge setelah keluarga/dokumen tersedia.</p>}
      </div>}
    </section>
  );
}
