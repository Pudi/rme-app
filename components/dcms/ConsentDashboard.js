'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Clock, FileClock, FileSignature, RefreshCw, Search, ShieldX, Siren, Undo2, UserSearch, ArrowRight } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { DcHero, DOMAIN, DECISION, LIFE, VERIFY, Pill, decisionOf, fmt, Empty, Skel } from './common';
import ConsentWizard from './ConsentWizard';
import ConsentHub from './ConsentHub';

/* Dashboard DCMS (FR-018): status lengkap/menunggu/menolak/ditarik/invalid per unit & domain, akses cepat ke episode */
const KPI = [['draft', 'Draft', FileClock, 'mute'], ['waiting', 'Menunggu tanda tangan', Clock, 'warn'], ['valid', 'Valid aktif', CheckCircle2, 'ok'],
  ['rejected', 'Menolak', ShieldX, 'bad'], ['ended', 'Ditarik/berakhir', Undo2, 'mute'], ['invalid', 'Tidak valid', AlertTriangle, 'bad']];

export default function ConsentDashboard() {
  const toast = useToast();
  const [f, setF] = useState({ domain: '', status: '', q: '', from: '', to: '', page: 1 });
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null);
  const [term, setTerm] = useState(''); const [eps, setEps] = useState(null);
  const load = useCallback(async bg => {
    setBusy(true);
    try { setD(await api(`/api/dcms/dashboard?${new URLSearchParams(f)}`, 'GET', undefined, { background: !!bg })); } catch (e) { toast('Gagal memuat', e.message, 'danger'); } finally { setBusy(false); }
  }, [f, toast]);
  useEffect(() => { const t = setTimeout(() => load(), f.q ? 300 : 0); return () => clearTimeout(t); }, [load, f.q]);
  useEffect(() => {
    if (term.trim().length < 2) { setEps(null); return; }
    const t = setTimeout(() => api(`/api/dcms/dashboard?episodes=${encodeURIComponent(term.trim())}`, 'GET', undefined, { background: true }).then(x => setEps(x.rows)).catch(() => setEps([])), 300);
    return () => clearTimeout(t);
  }, [term]);
  const k = d?.kpi; const gc = d?.gc_completion;
  const pct = gc?.episodes ? Math.round(100 * gc.with_gc / gc.episodes) : 0;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.limit)) : 1;
  return (
    <div className="dc">
      <DcHero title="Persetujuan Pasien" active="svc.consent.dashboard"
        sub="Registry terpusat Persetujuan Umum, Pemberian Informasi, Privasi, dan Persetujuan Tindakan — terikat pasien & episode, berversi, ditandatangani dan dapat diverifikasi."
        right={<button className="btn dc-ghost" onClick={() => load()} disabled={busy} aria-label="Muat ulang"><RefreshCw size={16} className={busy ? 'spin' : ''} /></button>}>
        <div className="dc-find">
          <UserSearch size={18} aria-hidden="true" />
          <input value={term} onChange={e => setTerm(e.target.value)} placeholder="Mulai dari episode: cari nama pasien, No. RM, atau No. episode…" aria-label="Cari episode pasien" />
          {eps && <ul className="dc-find-r" role="listbox">{eps.length === 0 ? <li className="muted">Tidak ditemukan</li> : eps.map(e => <li key={e.encounter_id}>
            <Link href={`/persetujuan/${e.encounter_id}`}><b>{e.full_name}</b><small>RM {e.mrn || '-'} · {e.encounter_number} · {e.clinic_name || e.encounter_class}</small>
              <span className={`dc-pill ${e.has_gc ? 'ok' : 'warn'}`}>{e.has_gc ? 'GC valid' : 'GC belum'}</span><ArrowRight size={15} /></Link></li>)}</ul>}
        </div>
      </DcHero>
      {!d ? <Skel n={6} h={84} /> : <>
        <section className="dc-kpis">{KPI.map(([key, label, I, tone], i) => <button key={key} type="button" className={`dc-kpi ${tone}${f.status === key ? ' on' : ''}`} style={{ '--i': i }} onClick={() => setF({ ...f, status: f.status === key ? '' : key, page: 1 })}>
          <span><I size={18} /></span><b>{k[key]}</b><small>{label}</small></button>)}
          <Link href="/persetujuan/review" className={`dc-kpi ${k.emergency_pending ? 'bad pulse' : 'mute'}`} style={{ '--i': 6 }}><span><Siren size={18} /></span><b>{k.emergency_pending}</b><small>Darurat menunggu review</small></Link>
          <div className="dc-kpi ring" style={{ '--i': 7, '--p': pct }}><span className="dc-ring"><b>{pct}%</b></span><small>Episode 30 hari dengan GC valid<br />{gc.with_gc}/{gc.episodes}</small></div>
        </section>
        <section className="card dc-tbl">
          <div className="dc-filters">
            <div className="dc-search"><Search size={16} /><input value={f.q} onChange={e => setF({ ...f, q: e.target.value, page: 1 })} placeholder="Cari no. dokumen, pasien, RM, episode" aria-label="Cari" /></div>
            <div className="seg dc-seg">{[['', 'Semua'], ...Object.entries(DOMAIN).map(([k2, v]) => [k2, v.short])].map(([k2, l]) => <button key={k2} type="button" className={f.domain === k2 ? 'on' : ''} onClick={() => setF({ ...f, domain: k2, page: 1 })}>{l}</button>)}</div>
            <input type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value, page: 1 })} aria-label="Dari tanggal" />
            <input type="date" value={f.to} onChange={e => setF({ ...f, to: e.target.value, page: 1 })} aria-label="Sampai tanggal" />
          </div>
          {d.rows.length === 0 ? <Empty icon={FileSignature} title="Tidak ada dokumen">Ubah filter atau mulai dari pencarian episode di atas.</Empty> : <ul className="dc-rows">{d.rows.map((r, i) => { const D = DOMAIN[r.domain]; const I = D.icon; return (
            <li key={r.consent_id} style={{ '--i': i }}><button type="button" className={`dc-row t-${D.tone}`} onClick={() => setOpen(r.consent_id)}>
              <span className="dc-row-ic"><I size={17} /></span>
              <span className="dc-row-t"><b>{r.full_name} <small>RM {r.mrn || '-'}</small></b><small>{r.template_name}{r.procedure_label ? ` · ${r.procedure_label}` : ''}</small><small>{r.consent_number} · {r.encounter_number} · {fmt(r.created_at)} · {r.explainer_name || r.created_by_name || ''}</small></span>
              <span className="dc-row-p"><Pill map={DECISION} v={decisionOf(r)} /><Pill map={LIFE} v={r.lifecycle_status} />{r.lifecycle_status !== 'DRAFT' && <Pill map={VERIFY} v={r.verification_status} />}{r.downtime_origin && <span className="dc-pill warn">Downtime</span>}</span>
              <Link href={`/persetujuan/${r.encounter_id}`} className="dc-row-ep" onClick={e => e.stopPropagation()} title="Buka hub episode"><ChevronRight size={16} /></Link></button></li>); })}</ul>}
          <div className="kp-pager dc-pager"><button className="btn sm" disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })} aria-label="Sebelumnya"><ChevronLeft size={15} /></button>
            <span>Hal. {f.page}/{pages} · {d.total} dokumen</span><button className="btn sm" disabled={f.page >= pages} onClick={() => setF({ ...f, page: f.page + 1 })} aria-label="Berikutnya"><ChevronRight size={15} /></button></div>
        </section>
      </>}
      {open && <ConsentWizard id={open} onClose={() => { setOpen(null); load(true); }} />}
    </div>
  );
}

export function EpisodeConsent({ encounterId }) {
  return (
    <div className="dc">
      <DcHero title="Persetujuan Episode" active="" sub="Kelola seluruh persetujuan pasien pada episode ini: buat, jelaskan, catat keputusan, tanda tangani, dan verifikasi.">
        <Link href="/persetujuan" className="dc-back"><ChevronLeft size={15} /> Dashboard</Link>
      </DcHero>
      <ConsentHub encounterId={encounterId} />
    </div>
  );
}
