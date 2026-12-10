'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Search, ShieldAlert, ExternalLink, RefreshCw } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { PpiHero, TypeChip, Pill, fmtD, fmtDT } from './common';
import EhrPpi from './EhrPpi';

/* Daftar pasien dalam surveilans lintas ruangan (IPCN/IPCLN). Detail memakai komponen yang sama dengan tab EHR — tanpa duplikasi. */
export default function Patients() {
  const toast = useToast();
  const sp = useSearchParams();
  const [f, setF] = useState({ type: sp.get('type') || '', status: 'ACTIVE', attention: sp.get('attention') === '1', q: '' });
  const [rows, setRows] = useState(null);
  const [types, setTypes] = useState([]);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => {
    const p = new URLSearchParams({ type: f.type, status: f.status, attention: f.attention ? '1' : '' });
    return api(`/api/ppi/patients?${p}`, 'GET', undefined, { background: true }).then(x => setRows(x.rows)).catch(e => toast('Gagal memuat', e.message, 'danger'));
  }, [f.type, f.status, f.attention, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api('/api/ppi/dashboard', 'GET', undefined, { background: true }).then(x => setTypes(x.types.filter(t => t.kind !== 'PROGRAM' && t.active))).catch(() => {}); }, []);
  const list = useMemo(() => { const s = f.q.trim().toLowerCase(); return (rows || []).filter(r => !s || `${r.full_name} ${r.mrn} ${r.unit_label} ${r.loc?.bed || ''}`.toLowerCase().includes(s)); }, [rows, f.q]);
  return (
    <div className="ppi-page">
      <PpiHero title="Pasien dalam Surveilans" active="svc.ppi.patients" sub={rows ? `${list.length} episode` : 'Memuat…'}
        right={<button className="btn ppi-ghost" onClick={load} aria-label="Muat ulang"><RefreshCw size={15} /></button>}>
        <div className="ppi-filters">
          <div className="seg ppi-seg"><button className={!f.type ? 'on' : ''} onClick={() => setF({ ...f, type: '' })}>Semua</button>{types.map(t => <button key={t.code} className={f.type === t.code ? 'on' : ''} onClick={() => setF({ ...f, type: t.code })}>{t.short}</button>)}</div>
          <div className="seg ppi-seg"><button className={f.status === 'ACTIVE' ? 'on' : ''} onClick={() => setF({ ...f, status: 'ACTIVE' })}>Aktif</button><button className={f.status === 'CLOSED' ? 'on' : ''} onClick={() => setF({ ...f, status: 'CLOSED' })}>Selesai</button></div>
          <label className="ppi-check"><input type="checkbox" checked={f.attention} onChange={e => setF({ ...f, attention: e.target.checked })} /> Perlu perhatian</label>
          <span className="ppi-search"><Search size={15} aria-hidden="true" /><input className="field" placeholder="Cari nama / RM / ruangan" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} /></span>
        </div>
      </PpiHero>
      <div className="card ppi-list">
        {rows && !list.length && <p className="ppi-empty">Tidak ada episode sesuai filter.</p>}
        {list.map(r => (
          <button key={r.id} type="button" className="ppi-row" onClick={() => setOpen(r)}>
            <TypeChip code={r.type_code} label={r.short} color={r.color} />
            <span className="ppi-row-m"><b>{r.full_name}</b><small>RM {r.mrn} · {r.loc ? `${r.loc.ward} · ${r.loc.room} · ${r.loc.bed}` : r.unit_label || '—'}</small></span>
            <span className="ppi-row-s">
              <small>{r.type_code === 'IDO' ? 'Pasca op' : 'Hari'} ke-{r.days}{r.status !== 'ACTIVE' ? ` · selesai ${fmtD(r.end_at)}` : ''}</small>
              {r.loc?.isolation && <Pill tone="danger"><ShieldAlert size={12} aria-hidden="true" /> Isolasi</Pill>}
              {r.overdue && <Pill tone="danger">Lewat batas</Pill>}
              {r.missing && <Pill tone="warn">Belum dimonitor</Pill>}
              {r.cand_open > 0 && <Pill tone="danger">{r.cand_open} kandidat</Pill>}
              {r.cand_confirmed > 0 && <Pill tone="danger">HAIs</Pill>}
            </span>
          </button>))}
      </div>
      {open && (
        <Modal wide title={`${open.full_name} · RM ${open.mrn}`} onClose={() => { setOpen(null); load(); }}
          footer={<><Link className="btn ghost" href={`/rme/ehr/${open.encounter_id}`}><ExternalLink size={14} aria-hidden="true" /> Buka EHR</Link><button className="btn" onClick={() => { setOpen(null); load(); }}>Tutup</button></>}>
          <p className="ppi-hint">Kunjungan {open.encounter_number} · mulai {fmtDT(open.start_at)}</p>
          <EhrPpi id={open.encounter_id} toast={toast} />
        </Modal>)}
    </div>
  );
}
