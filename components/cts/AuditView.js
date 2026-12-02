'use client';
import { useEffect, useState } from 'react';
import { Activity, CheckCircle2, Database, FileUp, GitCompareArrows, Layers, ListTree, Loader2, Settings2, Tag, XCircle, Zap } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Chips, nf } from './hubkit';

/* Audit & Monitoring CTS (FR-011/013): KPI, filter aktivitas, linimasa aktivitas yang mudah dibaca */
const ACTIONS = [['', 'Semua'], ['IMPORT', 'Import'], ['RELEASE', 'Rilis'], ['MAPPING', 'Mapping'], ['VALUESET', 'ValueSet'], ['CLINICAL_DX', 'Diagnosa klinis'], ['FLAG', 'Flag ICD'], ['SYSTEM', 'Sistem']];
const LABEL = {
  IMPORT_DONE: ['Import selesai', CheckCircle2, 'ok'], IMPORT_START: ['Import dimulai', FileUp, 'info'], IMPORT_FAILED: ['Import gagal', XCircle, 'bad'], IMPORT_NOTE: ['Catatan import', FileUp, 'info'],
  RELEASE_ACTIVATE: ['Rilis diaktifkan', Zap, 'violet'], MAPPING_CREATE: ['Mapping dibuat', GitCompareArrows, 'info'], MAPPING_APPROVE: ['Mapping disetujui', GitCompareArrows, 'ok'],
  MAPPING_REJECT: ['Mapping ditolak', GitCompareArrows, 'bad'], MAPPING_SUBMIT: ['Mapping diajukan', GitCompareArrows, 'warn'], MAPPING_RETIRE: ['Mapping dipensiunkan', GitCompareArrows, 'gray'],
  VALUESET_CREATE: ['ValueSet dibuat', Layers, 'info'], VALUESET_UPDATE: ['ValueSet diubah', Layers, 'info'], SYSTEM_UPDATE: ['Metadata sistem diubah', Settings2, 'violet'],
  CLINICAL_DX_CREATE: ['Diagnosa klinis dibuat', ListTree, 'ok'], CLINICAL_DX_UPDATE: ['Diagnosa klinis diubah', ListTree, 'info'], CLINICAL_DX_ICD_ADD: ['Kode ICD ditambahkan', ListTree, 'info'],
  CLINICAL_DX_ICD_REMOVE: ['Kode ICD dilepas', ListTree, 'warn'], FLAG_SET: ['Flag ICD ditetapkan', Tag, 'warn'], FLAG_REMOVE: ['Flag ICD dihapus', Tag, 'gray'],
};
const LBL = { loinc: 'LOINC', kemkesLab: 'Kode lokal lab', answers: 'Answer', snomed: 'SNOMED CT', kemkesClinical: 'Terminologi Kemkes', usage: 'Pemakaian', usecases: 'Use case' };
const ago = t => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'baru saja' : m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.round(m / 60)} jam lalu` : `${Math.round(m / 1440)} hari lalu`; };

// Detail berformat "Judul: {json}" dipecah menjadi chip angka
function Detail({ text }) {
  const m = String(text || '').match(/^(.*?)(\{.*\})\s*$/);
  if (m) { try { const o = JSON.parse(m[2]); return <><span>{m[1].replace(/:\s*$/, '')}</span><span className="au-chips">{Object.entries(o).map(([k, v]) => <span key={k} className="au-chip"><b>{typeof v === 'number' ? nf(v) : String(v)}</b> {LBL[k] || k}</span>)}</span></>; } catch { /* teks biasa */ } }
  return <span>{text}</span>;
}

export default function AuditView() {
  const [action, setAction] = useState('');
  const [d, setD] = useState(null);
  useEffect(() => { api(`/api/cts/audit?action=${action}`).then(setD).catch(() => setD({ events: [], jobs: [] })); }, [action]);
  const job = s => d?.jobs.find(j => j.status === s)?.n || 0;
  const kpi = [
    ['Import selesai', job('DONE'), CheckCircle2, 'a'], ['Import berjalan', job('RUNNING'), Loader2, 'b'], ['Import gagal', job('FAILED'), XCircle, 'd'],
    ['Konsep tersimpan', d?.summary?.concepts, Database, 'c'],
  ];
  return (
    <div className="term-hub">
      <div className="top"><h2 style={{ margin: 0 }}>Audit & Monitoring CTS</h2>
        {d?.summary?.last && <span className="au-live"><Activity size={14} /> Aktivitas terakhir {ago(d.summary.last)}</span>}</div>
      <div className="au-kpis">
        {kpi.map(([l, v, Icon, tone]) => (
          <div key={l} className={`au-kpi th-tab tone-${tone}`}>
            <span className="th-ic" aria-hidden="true"><Icon size={20} className={l === 'Import berjalan' && v ? 'spin' : ''} /></span>
            <span className="th-txt"><small>{l}</small><b className="au-num">{v == null ? '…' : nf(v)}</b></span>
          </div>))}
      </div>
      <div className="kp-filters"><Chips items={ACTIONS.map(([k, l]) => [k, l])} value={action} onChange={setAction} /></div>
      <div className="au-list">
        {!d && <p className="muted">Memuat…</p>}
        {d?.events.length === 0 && <div className="card muted" style={{ textAlign: 'center', padding: 28 }}>Belum ada aktivitas.</div>}
        {d?.events.map(e => {
          const [label, Icon, tone] = LABEL[e.action] || [e.action.replace(/_/g, ' ').toLowerCase(), Activity, 'gray'];
          return (
            <article key={e.id} className={`au-item t-${tone}`}>
              <span className="au-ic" aria-hidden="true"><Icon size={17} /></span>
              <div className="au-body">
                <header><b>{label}</b><span className="au-ent">{e.entity}{e.entity_id ? ` #${e.entity_id}` : ''}</span></header>
                {e.detail && <div className="au-detail"><Detail text={e.detail} /></div>}
                <footer><time title={fmtTime(e.created_at)}>{ago(e.created_at)} · {fmtTime(e.created_at)}</time><span>{e.oleh || 'Sistem (build otomatis)'}</span></footer>
              </div>
            </article>);
        })}
      </div>
    </div>
  );
}
