'use client';
import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Badge, Modal, useToast } from '../ui';
import { useCan, useMe, ReadOnlyBadge } from '../Shell';
import { ConceptDetail, ConceptPicker, useSystems } from './common';

const ST = { DRAFT: 'gray', IN_REVIEW: 'warn', APPROVED: 'ok', REJECTED: 'bad', RETIRED: 'gray' };
const REL = { equivalent: 'Setara', 'source-is-broader-than-target': 'Sumber lebih luas', 'source-is-narrower-than-target': 'Sumber lebih sempit', 'related-to': 'Berkaitan', 'not-related-to': 'Tidak berkaitan' };

// Mapping Workbench (FR-007): sistem sumber/target, kode, jenis relasi, reviewer, status
export default function MappingView() {
  const toast = useToast();
  const me = useMe();
  const { write } = useCan('master.cts.mapping');
  const [rows, setRows] = useState(null);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [detail, setDetail] = useState(null);
  const load = useCallback(() => api(`/api/cts/mappings?status=${status}&q=${encodeURIComponent(q)}`).then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [status, q, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  async function act(m, action) {
    let note = '';
    if (action === 'reject') { note = prompt('Alasan penolakan:') || ''; if (!note) return; }
    if (action === 'approve') note = prompt('Catatan review (opsional):') || '';
    try { await api(`/api/cts/mappings/${m.id}`, 'PUT', { action, note }); toast('Status mapping diperbarui'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }

  return (
    <>
      <div className="top"><div><h2 style={{ margin: 0 }}>Mapping Workbench</h2><div className="muted small">Mapping antar-standar wajib direview petugas lain sebelum disetujui (clinical governance). Hanya mapping APPROVED yang dipakai API/FHIR $translate.</div></div>
        <div className="row"><ReadOnlyBadge code="master.cts.mapping" />{write && <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> Mapping baru</button>}</div></div>
      <div className="toolbar">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari kode / tujuan / catatan" aria-label="Cari mapping" />
        <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Status"><option value="">Semua status</option>{Object.keys(ST).map(s => <option key={s}>{s}</option>)}</select>
      </div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Sumber</th><th>Relasi</th><th>Target</th><th>Tujuan</th><th>Status</th><th>Pembuat / reviewer</th><th></th></tr></thead>
          <tbody>
            {rows?.length === 0 && <tr><td colSpan={7} className="muted">Belum ada mapping.</td></tr>}
            {rows?.map(m => (
              <tr key={m.id}>
                <td className="main-cell"><button className="btn-ghost" style={{ color: 'var(--ink)', textAlign: 'left' }} onClick={() => setDetail({ system: m.source_system, code: m.source_code })}><Badge>{m.source_system}</Badge> <code>{m.source_code}</code> {m.source_display}</button></td>
                <td data-label="Relasi" className="small">{REL[m.relationship]}</td>
                <td data-label="Target" className="wrap"><button className="btn-ghost" style={{ color: 'var(--ink)', textAlign: 'left' }} onClick={() => setDetail({ system: m.target_system, code: m.target_code })}><Badge>{m.target_system}</Badge> <code>{m.target_code}</code> {m.target_display}</button></td>
                <td data-label="Tujuan" className="small wrap"><span>{m.purpose}{m.note && <div className="muted">{m.note}</div>}</span></td>
                <td data-label="Status"><Badge kind={ST[m.status]}>{m.status}</Badge></td>
                <td data-label="Petugas" className="small">{m.created_by_nama}{m.reviewed_by_nama && <div className="muted">review: {m.reviewed_by_nama}, {fmtTime(m.reviewed_at)}{m.review_note ? ` — ${m.review_note}` : ''}</div>}</td>
                <td className="actions">{write && <span className="row" style={{ justifyContent: 'flex-end' }}>
                  {['DRAFT', 'REJECTED'].includes(m.status) && <button className="btn sm" onClick={() => act(m, 'submit')}>Ajukan review</button>}
                  {m.status === 'IN_REVIEW' && m.created_by !== me.id && <><button className="btn sm primary" onClick={() => act(m, 'approve')}>Setujui</button><button className="btn sm danger" onClick={() => act(m, 'reject')}>Tolak</button></>}
                  {m.status === 'IN_REVIEW' && m.created_by === me.id && <span className="muted small">Menunggu reviewer lain</span>}
                  {m.status === 'APPROVED' && <button className="btn sm" onClick={() => act(m, 'retire')}>Pensiunkan</button>}
                </span>}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
      {adding && <MappingForm onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
      {detail && <ConceptDetail system={detail.system} code={detail.code} onClose={() => setDetail(null)} />}
    </>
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
