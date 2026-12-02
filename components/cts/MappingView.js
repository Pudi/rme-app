'use client';
import { useCallback, useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { api } from '@/lib/client';
import { Badge, Modal, useToast } from '../ui';
import { useCan, useMe, ReadOnlyBadge } from '../Shell';
import { ConceptDetail, ConceptPicker, useSystems } from './common';
import { Chips, Pager } from './hubkit';

const ST = { DRAFT: 'gray', IN_REVIEW: 'warn', APPROVED: 'ok', REJECTED: 'bad', RETIRED: 'gray' };
const REL = { equivalent: 'Setara', 'source-is-broader-than-target': 'Sumber lebih luas', 'source-is-narrower-than-target': 'Sumber lebih sempit', 'related-to': 'Berkaitan', 'not-related-to': 'Tidak berkaitan' };

const STL = { DRAFT: 'Draft', IN_REVIEW: 'Menunggu review', APPROVED: 'Disetujui', REJECTED: 'Ditolak', RETIRED: 'Dipensiunkan' };
const REL_IC = { equivalent: '=', 'source-is-broader-than-target': '⊃', 'source-is-narrower-than-target': '⊂', 'related-to': '≈', 'not-related-to': '≠' };

// Mapping Workbench (FR-007): kartu "jembatan" sumber → relasi → target, filter status/sistem, halaman
export default function MappingView() {
  const toast = useToast();
  const me = useMe();
  const { write } = useCan('master.cts.mapping');
  const [d, setD] = useState(null);
  const [status, setStatus] = useState('');
  const [system, setSystem] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [detail, setDetail] = useState(null);
  useEffect(() => { setPage(1); }, [status, system, q]);
  const load = useCallback(() => api(`/api/cts/mappings?${new URLSearchParams({ status, system, q, page })}`).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [status, system, q, page, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  async function act(m, action) {
    let note = '';
    if (action === 'reject') { note = prompt('Alasan penolakan:') || ''; if (!note) return; }
    if (action === 'approve') note = prompt('Catatan review (opsional):') || '';
    try { await api(`/api/cts/mappings/${m.id}`, 'PUT', { action, note }); toast('Status mapping diperbarui'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const cnt = k => d?.counts.find(c => c.status === k)?.n || 0;
  const total = d?.counts.reduce((a, c) => a + c.n, 0);
  const systems = [...new Set((d?.systems || []).flatMap(x => [x.source_system, x.target_system]))].sort();
  const Side = ({ sys, code, display }) => (
    <button className="mw-side" onClick={() => setDetail({ system: sys, code })}>
      <span className="mw-sys">{sys}</span><code>{code}</code><span className="mw-disp">{display || <i className="muted">tidak ada di CTS</i>}</span>
    </button>);
  return (
    <div className="term-hub">
      <div className="top"><h2 style={{ margin: 0 }}>Mapping Workbench</h2>
        <div className="row"><ReadOnlyBadge code="master.cts.mapping" />{write && <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> Mapping baru</button>}</div></div>
      <div className="field kp-search"><Search size={18} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari kode, istilah, tujuan, atau catatan…" aria-label="Cari mapping" /></div>
      <div className="kp-filters">
        <Chips items={[['', 'Semua', total], ['IN_REVIEW', 'Menunggu review', cnt('IN_REVIEW')], ['DRAFT', 'Draft', cnt('DRAFT')], ['APPROVED', 'Disetujui', cnt('APPROVED')], ['REJECTED', 'Ditolak', cnt('REJECTED')], ['RETIRED', 'Dipensiunkan', cnt('RETIRED')]]} value={status} onChange={setStatus} />
        {systems.length > 1 && <select value={system} onChange={e => setSystem(e.target.value)} aria-label="Sistem"><option value="">Semua sistem</option>{systems.map(x => <option key={x}>{x}</option>)}</select>}
      </div>
      <div className="mw-list">
        {!d && <p className="muted">Memuat…</p>}
        {d?.rows.length === 0 && <div className="card muted" style={{ textAlign: 'center', padding: 28 }}>Belum ada mapping.</div>}
        {d?.rows.map(m => (
          <article key={m.id} className={`mw-card s-${m.status}`}>
            <div className="mw-bridge">
              <Side sys={m.source_system} code={m.source_code} display={m.source_display} />
              <span className="mw-rel" title={m.relationship}><i>{REL_IC[m.relationship] || '→'}</i><small>{REL[m.relationship]}</small></span>
              <Side sys={m.target_system} code={m.target_code} display={m.target_display} />
            </div>
            <footer className="mw-foot">
              <Badge kind={ST[m.status]}>{STL[m.status] || m.status}</Badge>
              <span className="mw-purpose">{m.purpose}{m.note && !m.note.startsWith('Padanan resmi SATUSEHAT') && <span className="muted"> · {m.note}</span>}</span>
              <span className="mw-who muted small">{m.created_by_nama || 'Impor sistem'}{m.reviewed_by_nama && m.reviewed_by_nama !== m.created_by_nama ? ` · review ${m.reviewed_by_nama}` : ''}{m.review_note ? ` — ${m.review_note}` : ''}</span>
              {write && <span className="mw-act">
                {['DRAFT', 'REJECTED'].includes(m.status) && <button className="btn sm" onClick={() => act(m, 'submit')}>Ajukan review</button>}
                {m.status === 'IN_REVIEW' && m.created_by !== me.id && <><button className="btn sm primary" onClick={() => act(m, 'approve')}>Setujui</button><button className="btn sm danger" onClick={() => act(m, 'reject')}>Tolak</button></>}
                {m.status === 'IN_REVIEW' && m.created_by === me.id && <span className="muted small">Menunggu reviewer lain</span>}
                {m.status === 'APPROVED' && <button className="btn sm ghost-danger" onClick={() => act(m, 'retire')}>Pensiunkan</button>}
              </span>}
            </footer>
          </article>))}
      </div>
      <Pager d={d} setPage={setPage} />
      {adding && <MappingForm onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
      {detail && <ConceptDetail system={detail.system} code={detail.code} onClose={() => setDetail(null)} />}
    </div>
  );
}

function MappingForm({ onClose, onSaved }) {
  const toast = useToast();
  const systems = useSystems().filter(s => s.concepts);
  const [src, setSrc] = useState(null);
  const [tgt, setTgt] = useState(null);
  const [f, setF] = useState({ relationship: 'equivalent', purpose: '', note: '' });
  async function save() {
    try {
      await api('/api/cts/mappings', 'POST', { source_system: src.system, source_code: src.code, target_system: tgt.system, target_code: tgt.code, ...f });
      toast('Mapping dibuat (DRAFT)', 'Ajukan review agar dapat disetujui petugas lain.'); onSaved();
    } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  if (!systems.length) return <Modal title="Mapping baru" onClose={onClose}><p className="muted">Belum ada sistem terminologi berisi data.</p></Modal>;
  return (
    <Modal title="Mapping baru" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={!src || !tgt || !f.purpose.trim()} onClick={save}>Simpan sebagai draft</button></>}>
      <ConceptPicker systems={systems} value={src} onChange={setSrc} label="Konsep sumber" />
      <label htmlFor="mr">Jenis relasi (FHIR ConceptMap)</label>
      <select id="mr" value={f.relationship} onChange={e => setF({ ...f, relationship: e.target.value })}>{Object.entries(REL).map(([k, l]) => <option key={k} value={k}>{l} ({k})</option>)}</select>
      <ConceptPicker systems={systems} value={tgt} onChange={setTgt} label="Konsep target" />
      <label htmlFor="mp">Tujuan / konteks</label><input id="mp" value={f.purpose} onChange={e => setF({ ...f, purpose: e.target.value })} placeholder="mis. SATUSEHAT Condition, klaim INA-CBG, pelaporan" />
      <label htmlFor="mn">Catatan / dasar mapping</label><input id="mn" value={f.note} onChange={e => setF({ ...f, note: e.target.value })} />
    </Modal>
  );
}
