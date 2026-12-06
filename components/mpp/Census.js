'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search, ChevronLeft, ChevronRight, Users, AlertTriangle, Clock, UserCheck, ShieldQuestion, Ban, CalendarX, ListFilter, RefreshCw, Route, ClipboardCheck, ShieldAlert, Repeat } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '@/components/ui';
import { useMe } from '@/components/Shell';
import { MppHero, CountUp, LosBar, LosBadge, CaseBadge, RiskBadge, DISCHARGE, CARE, ago, fmtD, Skel, Empty } from './common';

const CHIPS = [
  ['', 'Semua', Users], ['over', 'Lewat target', AlertTriangle], ['warning', 'Mendekati target', Clock], ['pending', 'Menunggu validasi', UserCheck],
  ['active', 'Case aktif', ShieldAlert], ['noscreen', 'Belum skrining', ShieldQuestion], ['barrier', 'Ada hambatan', Ban], ['edd', 'EDD terlewati', CalendarX],
];
const SORTS = [['variance', 'Variance LOS terbesar'], ['los', 'LOS terlama'], ['risk', 'Skor risiko'], ['claim', 'Klaim belum lengkap'], ['ward', 'Ruangan & bed'], ['name', 'Nama pasien']];

export default function Census() {
  const toast = useToast();
  const me = useMe();
  const router = useRouter();
  const sp = useSearchParams();
  const [f, setF] = useState(() => ({ status: sp.get('status') || '', q: '', ward: '', building: '', payer: '', sort: 'variance', mine: false, page: 1 }));
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const qRef = useRef(null);
  const load = useCallback(async (bg = false) => {
    setBusy(true);
    try {
      const p = new URLSearchParams({ ...f, mine: f.mine ? '1' : '', limit: '15' });
      setD(await api(`/api/mpp/census?${p}`, 'GET', null, { background: bg }));
    } catch (e) { toast('Gagal memuat sensus', e.message, 'danger'); } finally { setBusy(false); }
  }, [f, toast]);
  useEffect(() => { const t = setTimeout(() => load(), f.q ? 250 : 0); return () => clearTimeout(t); }, [load, f.q]);
  useEffect(() => { const t = setInterval(() => load(true), 60000); return () => clearInterval(t); }, [load]);
  const set = patch => setF(x => ({ ...x, page: 1, ...patch }));
  const pages = d ? Math.max(1, Math.ceil(d.total / d.limit)) : 1;

  return (
    <div className="mp">
      <MppHero title="Sensus & Kasus Rawat Inap" active="svc.mpp.census"
        sub="Seluruh episode rawat inap aktif termonitor LOS (BR-003). Expected LOS mengikuti Clinical Pathway → kelompok diagnosis → jenis perawatan, lengkap dengan sumber & versinya."
        right={<button className="btn mp-ghost" onClick={() => load()} disabled={busy} aria-label="Muat ulang"><RefreshCw size={16} className={busy ? 'spin' : ''} /> <span className="hide-sm">Perbarui</span></button>}>
        <div className="mp-chips" role="group" aria-label="Saring status">
          {CHIPS.map(([k, label, I]) => (
            <button key={k} type="button" className={f.status === k ? 'on' : ''} aria-pressed={f.status === k} onClick={() => set({ status: k })}>
              <I size={14} aria-hidden="true" />{label}{d && <b>{k ? d.counts[k] ?? 0 : d.counts.all}</b>}
            </button>
          ))}
        </div>
      </MppHero>

      <div className="mp-toolbar">
        <label className="mp-search"><Search size={16} aria-hidden="true" />
          <input ref={qRef} className="field" placeholder="Cari nama, No. RM, episode, DPJP, diagnosis, bed…" value={f.q} onChange={e => set({ q: e.target.value })} aria-label="Cari pasien" /></label>
        <select className="field" value={f.ward} onChange={e => set({ ward: e.target.value })} aria-label="Ruangan"><option value="">Semua ruangan</option>{d?.facets.wards.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <select className="field" value={f.payer} onChange={e => set({ payer: e.target.value })} aria-label="Penjamin"><option value="">Semua penjamin</option>{d?.facets.payers.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}</select>
        <select className="field" value={f.sort} onChange={e => set({ sort: e.target.value })} aria-label="Urutkan">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label className="mp-check"><input type="checkbox" checked={f.mine} onChange={e => set({ mine: e.target.checked })} /> Case saya</label>
      </div>
      {d && <div className="mp-meta muted"><span>{d.total} pasien{f.status || f.q || f.ward || f.payer || f.mine ? ' sesuai filter' : ' rawat inap aktif'}{!d.full && ' · cakupan: tim perawatan & unit Anda'}</span><span className="mp-fresh"><i aria-hidden="true" />Sinkron {ago(d.synced_at)}</span></div>}

      {!d ? <Skel n={6} h={92} /> : d.items.length ? (
        <ul className="mp-census">
          {d.items.map((r, i) => (
            <li key={r.encounter_id} style={{ '--i': Math.min(i, 14) }} className={`s-${r.los_state}`}>
              <Link href={`/mpp/kasus/${r.encounter_id}`} className="mp-crow">
                <span className={`mp-los s-${r.los_state}`} aria-label={`LOS ${r.actual_los} hari`}><b>{r.actual_los}</b><small>/{r.expected_los} hr</small></span>
                <span className="mp-cmain">
                  <span className="mp-cname"><b>{r.full_name}</b><span className="mp-g">{r.gender_code === 'female' ? 'P' : r.gender_code === 'male' ? 'L' : '–'} · {r.age ?? '–'} th</span>{r.readmission && <span className="mp-tag t-warn" title="Rawat inap ulang ≤ 30 hari"><Repeat size={11} /> Readmisi</span>}</span>
                  <span className="mp-csub">{r.mrn} · {r.ward_name} <b>{r.bed_label}</b> · {CARE[r.care_type] || r.care_type}{r.class_code ? ` · Kelas ${r.class_code}` : ''}</span>
                  <span className="mp-csub">{r.dx_code ? <><code>{r.dx_code}</code> {r.dx_display}</> : <i className="muted">Diagnosis utama belum diisi</i>} · DPJP {r.dpjp_name || <i className="t-bad">belum ditetapkan</i>} · {r.payer_name || 'Penjamin –'}</span>
                  <LosBar actual={r.actual_los} expected={r.expected_los} state={r.los_state} />
                  <span className="mp-csrc" title={r.target_source}>Target: {r.target_source}{!r.target_verified && ' · belum disahkan'}</span>
                </span>
                <span className="mp-cside">
                  <span className="mp-crow-badges"><LosBadge s={r.los_state} /><CaseBadge s={r.case_status} /></span>
                  <span className="mp-crow-badges"><RiskBadge l={r.screen_level || r.auto_level} score={r.screen_level ? r.screen_score : r.auto_score} />{!r.screened_at && <span className="mp-tag">Skor otomatis</span>}</span>
                  <span className="mp-cfacts">
                    <span title="Rencana pulang"><Clock size={12} /> {r.edd ? <span className={r.edd_passed ? 't-bad' : ''}>EDD {fmtD(r.edd)}</span> : DISCHARGE[r.discharge_state]}</span>
                    {r.barriers_open > 0 && <span className="t-warn" title="Hambatan terbuka"><Ban size={12} /> {r.barriers_open} hambatan</span>}
                    {r.tasks_open > 0 && <span className={r.tasks_overdue ? 't-bad' : ''} title="Tugas terbuka"><ListFilter size={12} /> {r.tasks_open} tugas{r.tasks_overdue ? ` (${r.tasks_overdue} terlambat)` : ''}</span>}
                    {r.cp_code && <span title={r.cp_name}><Route size={12} /> {r.cp_code} {r.cp_progress ?? 0}%</span>}
                    <span className={r.claim.pct >= 100 ? 't-ok' : r.claim.pct < 60 ? 't-bad' : ''} title="Claim readiness"><ClipboardCheck size={12} /> {r.claim.pct}%</span>
                  </span>
                  {r.mpp_name && <span className="mp-cmpp">MPP: {r.mpp_name}{r.assigned_mpp_id === me?.id ? ' (Anda)' : ''}</span>}
                </span>
                <ChevronRight className="mp-chev" size={18} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ) : <Empty icon={Users} title="Tidak ada pasien">{f.status || f.q ? 'Tidak ada pasien yang sesuai filter.' : 'Belum ada pasien rawat inap aktif. Episode muncul otomatis setelah pasien ditempatkan di bed rawat inap (Bed Management).'}</Empty>}

      {d && d.total > d.limit && (
        <div className="kp-pager">
          <span className="muted small">Halaman {d.page} dari {pages}</span>
          <div className="row"><button className="btn" disabled={d.page <= 1} onClick={() => setF(x => ({ ...x, page: x.page - 1 }))} aria-label="Sebelumnya"><ChevronLeft size={16} /></button>
            <button className="btn" disabled={d.page >= pages} onClick={() => setF(x => ({ ...x, page: x.page + 1 }))} aria-label="Berikutnya"><ChevronRight size={16} /></button></div>
        </div>
      )}
    </div>
  );
}
