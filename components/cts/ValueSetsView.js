'use client';
import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Badge, Modal, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import { ConceptPicker, useSystems } from './common';

const ST = { draft: 'gray', active: 'ok', retired: 'bad' };

// ValueSet (FR-008): subset kode per tujuan/use case dan versi + pratinjau ekspansi
export default function ValueSetsView() {
  const toast = useToast();
  const { write } = useCan('master.cts.valueset');
  const [rows, setRows] = useState(null);
  const [edit, setEdit] = useState(null);
  const [preview, setPreview] = useState(null);
  const load = useCallback(() => api('/api/cts/valuesets').then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  async function expand(v) { try { setPreview({ v, ...(await api(`/api/cts/valuesets/${v.id}/expand`)) }); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  return (
    <>
      <div className="top"><div><h2 style={{ margin: 0 }}>ValueSet</h2><div className="muted small">Kumpulan kode yang boleh dipakai pada konteks tertentu. Tersedia untuk modul lain melalui <code>/fhir/ValueSet/$expand?url=…</code></div></div>
        <div className="row"><ReadOnlyBadge code="master.cts.valueset" />{write && <button className="btn primary" onClick={() => setEdit({})}><Plus size={16} /> ValueSet baru</button>}</div></div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>ValueSet</th><th>URL kanonis</th><th>Versi</th><th>Status</th><th>Aturan</th><th></th></tr></thead>
          <tbody>
            {rows?.length === 0 && <tr><td colSpan={6} className="muted">Belum ada ValueSet.</td></tr>}
            {rows?.map(v => (
              <tr key={v.id}>
                <td className="main-cell"><b>{v.title}</b> <span className="muted small">{v.name}</span><div className="muted small">{v.purpose}</div></td>
                <td data-label="URL" className="small wrap"><code style={{ wordBreak: 'break-all' }}>{v.url}</code></td>
                <td data-label="Versi">{v.version}</td>
                <td data-label="Status"><Badge kind={ST[v.status]}>{v.status}</Badge></td>
                <td data-label="Aturan" className="small wrap"><span>{v.compose.map((c, i) => <div key={i}>{c.system}: {c.descendantOf ? `turunan ${c.descendantOf}` : ''}{c.codes?.length ? `${c.descendantOf ? ' + ' : ''}${c.codes.length} kode` : ''}</div>)}</span></td>
                <td className="actions"><span className="row" style={{ justifyContent: 'flex-end' }}><button className="btn sm" onClick={() => expand(v)}>Ekspansi</button>{write && <button className="btn sm" onClick={() => setEdit(v)}>Ubah</button>}</span></td>
              </tr>))}
          </tbody>
        </table>
      </div>
      {edit && <ValueSetForm v={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      {preview && (
        <Modal title={`Ekspansi: ${preview.v.title}`} onClose={() => setPreview(null)} footer={<button className="btn primary" onClick={() => setPreview(null)}>Tutup</button>}>
          <p className="small">{preview.total} kode (maks. 500 ditampilkan) · {fmtTime(new Date())}</p>
          <ul className="concept-list" style={{ maxHeight: 400 }}>{preview.items.map(i => <li key={i.system_code + i.code}><Badge>{i.system_code}</Badge> <code>{i.code}</code> {i.display}</li>)}</ul>
        </Modal>
      )}
    </>
  );
}

function ValueSetForm({ v, onClose, onSaved }) {
  const toast = useToast();
  const systems = useSystems().filter(s => s.concepts);
  const [f, setF] = useState({ url: v.url || 'http://rsud-notopuro.id/fhir/ValueSet/', name: v.name || '', title: v.title || '', version: v.version || '1.0.0', status: v.status || 'draft', purpose: v.purpose || '' });
  const [rules, setRules] = useState((v.compose || []).map(c => ({ system: c.system, codes: (c.codes || []).join(', '), parent: c.descendantOf ? { system: c.system, code: c.descendantOf, display: '' } : null })));
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const upd = (i, patch) => setRules(rs => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  async function save() {
    const compose = rules.map(r => ({ system: r.parent?.system || r.system, codes: r.codes, descendantOf: r.parent?.code || '' }));
    try { v.id ? await api(`/api/cts/valuesets/${v.id}`, 'PUT', { ...f, compose }) : await api('/api/cts/valuesets', 'POST', { ...f, compose }); toast('ValueSet disimpan'); onSaved(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <Modal title={v.id ? 'Ubah ValueSet' : 'ValueSet baru'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <label htmlFor="vu">URL kanonis</label><input id="vu" value={f.url} onChange={set('url')} />
      <div className="form-grid">
        <div><label htmlFor="vn">Name (tanpa spasi)</label><input id="vn" value={f.name} onChange={set('name')} placeholder="DiagnosisIGD" /></div>
        <div><label htmlFor="vt">Judul</label><input id="vt" value={f.title} onChange={set('title')} /></div>
        <div><label htmlFor="vv">Versi</label><input id="vv" value={f.version} onChange={set('version')} /></div>
        <div><label htmlFor="vs">Status</label><select id="vs" value={f.status} onChange={set('status')}><option value="draft">draft</option><option value="active">active</option><option value="retired">retired</option></select></div>
      </div>
      <label htmlFor="vp">Tujuan / use case</label><input id="vp" value={f.purpose} onChange={set('purpose')} />
      <h4>Aturan include</h4>
      {rules.map((r, i) => (
        <div key={i} className="card" style={{ padding: 10, marginBottom: 8 }}>
          <ConceptPicker systems={systems} value={r.parent} onChange={p => upd(i, { parent: p, system: p?.system || r.system })} label="Semua turunan dari (opsional)" />
          <label>Dan/atau daftar kode {r.parent ? `(${r.parent.system})` : ''}</label>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            {!r.parent && <select value={r.system || systems[0]?.code} onChange={e => upd(i, { system: e.target.value })} style={{ width: 120 }}>{systems.map(s => <option key={s.code}>{s.code}</option>)}</select>}
            <input value={r.codes} onChange={e => upd(i, { codes: e.target.value })} placeholder="kode dipisah koma, mis. I10, I11.9" />
            <button className="btn sm danger" onClick={() => setRules(rs => rs.filter((_, j) => j !== i))} aria-label="Hapus aturan"><Trash2 size={14} /></button>
          </div>
        </div>
      ))}
      <button className="btn sm" onClick={() => setRules(rs => [...rs, { system: systems[0]?.code, codes: '', parent: null }])}><Plus size={14} /> Aturan</button>
    </Modal>
  );
}
