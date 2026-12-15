'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, BadgeCheck, Download, Droplets, HeartPulse, RefreshCw, Search, Timer, Wind } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { UNIT_KIND, RESP_SHORT, fmtDur } from '@/lib/icu-const';
import { fmtDT, ageOf, Ring, useMinuteTick } from './common';

const norm = v => String(v ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function Hero({ title, sub, right, children }) {
  return <section className="ic-hero"><div className="ic-hero-t"><HeartPulse size={22} aria-hidden="true" /><div><h1>{title}</h1><p>{sub}</p></div>{right}</div>{children}</section>;
}

/* Monitor pasien intensif lintas unit: alat bantu napas berjalan, jam ventilator, validasi, TTV terakhir, balance hari ini */
export function IcuMonitor() {
  useMinuteTick();
  const toast = useToast();
  const [unit, setUnit] = useState('');
  const [d, setD] = useState(null);
  const [s, setS] = useState('');
  const load = useCallback(() => api(`/api/icu/monitor${unit ? `?unit=${unit}` : ''}`, 'GET', undefined, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [unit, toast]);
  useEffect(() => { load(); const t = setInterval(load, 120000); return () => clearInterval(t); }, [load]);
  const rows = useMemo(() => { const w = norm(s).split(/\s+/).filter(Boolean); return (d?.rows || []).filter(r => w.every(x => norm([r.name, r.mrn, r.bed, r.dpjp, r.dx].join(' ')).includes(x))); }, [d, s]);
  const vent = rows.filter(r => r.current?.kind === 'INVASIVE').length;
  return (
    <div className="ic-page">
      <Hero title="Monitor Pasien Intensif" sub={d ? `${rows.length} pasien · ${vent} dengan ventilator invasif` : 'Memuat…'} right={<button className="btn" onClick={load} aria-label="Muat ulang"><RefreshCw size={15} /></button>}>
        <div className="ic-filters">
          <div className="seg"><button className={!unit ? 'on' : ''} onClick={() => setUnit('')}>Semua</button>{Object.keys(UNIT_KIND).map(k => <button key={k} className={unit === k ? 'on' : ''} onClick={() => setUnit(k)}>{k}{d?.counts?.[k] ? ` ${d.counts[k]}` : ''}</button>)}</div>
          <span className="ic-search"><Search size={15} aria-hidden="true" /><input type="search" placeholder="Cari nama / RM / bed / DPJP" value={s} onChange={e => setS(e.target.value)} aria-label="Cari pasien" /></span>
        </div>
      </Hero>
      {d && !rows.length && <p className="card ic-empty">Tidak ada pasien dalam episode rawat intensif{unit ? ` ${unit}` : ''}. Episode dimulai dari EHR › Observasi Intensif › MULAI.</p>}
      <div className="ic-mon">
        {rows.map(r => { const c = r.current; const lateV = !r.last_vital || Date.now() - new Date(r.last_vital) > 4 * 3600e3; const ch = c ? c.hours + (Date.now() - new Date(d.at || Date.now())) / 3600e3 : 0; return (
          <Link key={r.id} href={`/rme/ehr/${r.encounter_id}#icu`} className={`card ic-mrow${c?.prolonged ? ' prol' : ''}`}>
            <div className="ic-mrow-h"><span className="ic-unit">{r.unit_kind}</span><div><b>{r.name}</b><small>RM {r.mrn} · {ageOf(r.birth_date)} · {r.bed || '—'}</small></div><span className="ic-day">Hari ke-{r.day_no}</span></div>
            <p className="ic-mrow-dx">{r.dx || <span className="muted">Belum ada diagnosa</span>}{r.dpjp ? <small> · DPJP {r.dpjp}</small> : null}</p>
            <div className="ic-mrow-g">
              <span className={c ? `ic-live${c.prolonged ? ' prol' : ''}` : 'ic-live off'}>{c ? <><Timer size={14} aria-hidden="true" /><b>{RESP_SHORT[c.kind]}</b> {fmtDur(ch)}</> : <><Wind size={14} aria-hidden="true" /> Tanpa alat napas</>}</span>
              {c?.mode && <span className="ic-chip"><small>Mode</small>{c.mode}{c.fio2 != null ? ` · FiO₂ ${c.fio2}%` : ''}{c.peep != null ? ` · PEEP ${c.peep}` : ''}</span>}
              {c && !c.setting_at && <span className="ic-flag warn"><AlertTriangle size={12} /> Belum ada setting</span>}
              {c?.prolonged && !c.eval && <span className="ic-flag bad"><AlertTriangle size={12} /> Evaluasi prolong</span>}
              {r.unvalidated > 0 && <span className="ic-flag warn"><BadgeCheck size={12} /> {r.unvalidated} menunggu validasi dokter</span>}
              <span className={`ic-flag ${lateV ? 'warn' : 'ok'}`}><HeartPulse size={12} /> TTV {r.last_vital ? fmtDT(r.last_vital) : 'belum ada'}{r.ews_level ? ` · EWS ${r.ews_level}` : ''}</span>
              <span className="ic-flag"><Droplets size={12} /> Hari ini +{Math.round(r.fluid_today.in)} / −{Math.round(r.fluid_today.out)} mL</span>
              {r.jkn && <span className="ic-flag">JKN</span>}
            </div>
          </Link>); })}
      </div>
    </div>
  );
}

/* Rekap klaim ICU & ventilator untuk casemix/verifikator internal */
export function IcuClaims() {
  const toast = useToast();
  const iso = d => d.toISOString().slice(0, 10);
  const [f, setF] = useState({ from: iso(new Date(Date.now() - 30 * 864e5)), to: iso(new Date()), unit: '', only: false });
  const [d, setD] = useState(null);
  const load = useCallback(() => { setD(null); return api(`/api/icu/claims?from=${f.from}&to=${f.to}&unit=${f.unit}`, 'GET', undefined, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')); }, [f.from, f.to, f.unit, toast]);
  useEffect(() => { load(); }, [load]);
  const rows = (d?.rows || []).filter(r => !f.only || r.missing > 0);
  const csv = () => {
    const H = ['No. kunjungan', 'Nama', 'No. RM', 'Penjamin', 'SEP', 'Unit', 'Masuk', 'Keluar', 'ICU', 'LOS ICU (hari)', 'Jam ventilator', 'Jam ventilator tepat', 'Kode ICD-9-CM', 'Kelengkapan %', 'Kekurangan'];
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [H, ...rows.map(r => [r.encounter_number, r.name, r.mrn, r.payer, r.sep, r.units.join('/'), fmtDT(r.admit_at), r.discharge_at ? fmtDT(r.discharge_at) : '', r.icu_indikator, r.icu_los, r.ventilator_hour, r.ventilator_hour_exact, r.procedures.map(p => p.code).join(' '), r.pct, r.gaps.join('; ')])].map(l => l.map(esc).join(','));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`﻿${lines.join('\n')}`], { type: 'text/csv' })); a.download = `rekap-klaim-icu-${f.from}_${f.to}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  const tot = rows.reduce((a, r) => ({ los: a.los + r.icu_los, vh: a.vh + r.ventilator_hour, ready: a.ready + (r.missing ? 0 : 1) }), { los: 0, vh: 0, ready: 0 });
  return (
    <div className="ic-page">
      <Hero title="Rekap Klaim ICU & Ventilator" sub="LOS intensif, jam ventilator, usulan kode ICD-9-CM & kelengkapan dokumentasi per kunjungan (aturan hitung = asumsi, verifikasi Tim Casemix)"
        right={<button className="btn" onClick={csv} disabled={!rows.length}><Download size={15} /> CSV</button>}>
        <div className="ic-filters">
          <label className="ic-inl">Dari <input type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></label>
          <label className="ic-inl">s.d. <input type="date" value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></label>
          <div className="seg"><button className={!f.unit ? 'on' : ''} onClick={() => setF({ ...f, unit: '' })}>Semua</button>{Object.keys(UNIT_KIND).map(k => <button key={k} className={f.unit === k ? 'on' : ''} onClick={() => setF({ ...f, unit: k })}>{k}</button>)}</div>
          <label className="check"><input type="checkbox" checked={f.only} onChange={e => setF({ ...f, only: e.target.checked })} /> Hanya yang belum lengkap</label>
        </div>
      </Hero>
      {d && <div className="ic-kpi">
        <div className="card"><small>Kunjungan</small><b>{rows.length}</b></div>
        <div className="card"><small>Siap klaim</small><b>{tot.ready}</b></div>
        <div className="card"><small>Total LOS intensif</small><b>{tot.los} hari</b></div>
        <div className="card"><small>Total jam ventilator</small><b>{tot.vh} jam</b></div>
      </div>}
      {d?.truncated && <p className="ic-note warn" role="alert">Hasil dibatasi {d.max} kunjungan pertama, jadi total & CSV belum mencakup semua kunjungan. Persempit periode atau pilih unit.</p>}
      {!d ? <p className="card ic-empty">Memuat…</p> : !rows.length ? <p className="card ic-empty">Tidak ada data pada periode ini.</p> :
        <div className="ic-claims">{rows.map(r => (
          <Link key={r.encounter_id} href={`/rme/ehr/${r.encounter_id}#icu`} className="card ic-crow">
            <Ring pct={r.pct} size={44} />
            <div className="ic-crow-m"><b>{r.name}</b><small>RM {r.mrn} · {r.encounter_number} · {r.payer || '—'}{r.sep ? ` · SEP ${r.sep}` : ''}</small>
              <small>{r.units.join('/') || 'Non-ICU'} · {fmtDT(r.admit_at)} – {r.discharge_at ? fmtDT(r.discharge_at) : 'dirawat'}</small>
              {r.gaps.length > 0 && <small className="ic-gaps"><AlertTriangle size={12} aria-hidden="true" /> {r.gaps.join(' · ')}</small>}</div>
            <dl className="ic-crow-k"><div><dt>LOS ICU</dt><dd>{r.icu_los} hr</dd></div><div><dt>Ventilator</dt><dd>{r.ventilator_hour} j</dd></div>
              <div><dt>Kode</dt><dd>{r.procedures.map(p => p.code).join(', ') || '—'}</dd></div></dl>
          </Link>))}</div>}
    </div>
  );
}
