'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDate, fmtTime } from '@/lib/client';
import { Badge, Modal, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';

const REL = { ACTIVE: 'ok', INACTIVE: 'gray', IMPORTING: 'warn', FAILED: 'bad' };

// Sistem & Versi Terminologi (FR-001/002): URI kanonis, penerbit, lisensi, rilis & aktivasi versi
export default function SystemsView({ embedded = false }) {
  const toast = useToast();
  const { write } = useCan('master.cts.search.systems');
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api('/api/cts/systems').then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  async function activate(r) {
    if (!confirm(`Aktifkan rilis ${r.system_code} ${r.version}?`)) return;
    try { await api(`/api/cts/releases/${r.id}`, 'POST'); toast('Rilis diaktifkan'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  if (!d) return <p className="muted">Memuat…</p>;
  return (
    <>
      {!embedded && <div className="top"><div><h2 style={{ margin: 0 }}>Sistem & Versi Terminologi</h2><div className="muted small">Registri sistem kode, URI kanonis FHIR/SATUSEHAT, penerbit, lisensi, dan riwayat rilis.</div></div><ReadOnlyBadge code="master.cts.search.systems" /></div>}
      <div className="card tbl-wrap cards tbl-elegant" style={{ marginBottom: 18 }}>
        <table>
          <thead><tr><th>Sistem</th><th>URI kanonis</th><th>Penerbit</th><th>Lisensi</th><th>Konsep</th><th></th></tr></thead>
          <tbody>{d.systems.map(s => (
            <tr key={s.code}>
              <td className="main-cell"><b>{s.name}</b> <span className="muted small">({s.code}) · {s.domain}</span></td>
              <td data-label="URI" className="small wrap"><span><code>{s.canonical_uri}</code><br />{s.uri_status === 'TERVERIFIKASI' ? <Badge kind="ok">Terverifikasi</Badge> : <Badge kind="warn">Perlu verifikasi</Badge>}</span></td>
              <td data-label="Penerbit" className="small wrap"><span>{s.publisher}</span></td>
              <td data-label="Lisensi" className="small wrap"><span>{s.license_ref}</span></td>
              <td data-label="Konsep">{s.concepts.toLocaleString('id-ID')}</td>
              <td className="actions">{write && <button className="btn sm" onClick={() => setEdit(s)}>Ubah</button>}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <h3>Riwayat rilis</h3>
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Sistem / versi</th><th>Status</th><th>Konsep</th><th>Sumber & checksum</th><th>Diimpor</th><th></th></tr></thead>
          <tbody>
            {d.releases.length === 0 && <tr><td colSpan={6} className="muted">Belum ada rilis.</td></tr>}
            {d.releases.map(r => (
              <tr key={r.id}>
                <td className="main-cell"><b>{r.system_code}</b> {r.version}{r.effective_date && <span className="muted small"> · efektif {fmtDate(r.effective_date)}</span>}</td>
                <td data-label="Status"><Badge kind={REL[r.status]}>{r.status}</Badge></td>
                <td data-label="Konsep">{r.concept_count.toLocaleString('id-ID')}</td>
                <td data-label="Sumber" className="small wrap"><span style={{ wordBreak: 'break-all' }}>{r.source}{r.checksum && <div className="muted">sha256 {r.checksum.slice(0, 20)}…</div>}</span></td>
                <td data-label="Diimpor" className="small">{fmtTime(r.created_at)}<div className="muted">{r.oleh}</div></td>
                <td className="actions">{write && r.status === 'INACTIVE' && <button className="btn sm" onClick={() => activate(r)}>Aktifkan</button>}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
      {edit && <SystemForm s={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </>
  );
}

function SystemForm({ s, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ canonical_uri: s.canonical_uri, uri_status: s.uri_status, publisher: s.publisher, license_ref: s.license_ref, description: s.description });
  const set = k => e => setF({ ...f, [k]: e.target.value });
  async function save() { try { await api(`/api/cts/systems/${s.code}`, 'PUT', f); toast('Tersimpan'); onSaved(); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  return (
    <Modal title={`Ubah sistem ${s.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <label htmlFor="su">URI kanonis</label><input id="su" value={f.canonical_uri} onChange={set('canonical_uri')} />
      <label htmlFor="ss">Status verifikasi URI</label><select id="ss" value={f.uri_status} onChange={set('uri_status')}><option value="TERVERIFIKASI">Terverifikasi (sesuai dokumentasi SATUSEHAT/HL7)</option><option value="PERLU_VERIFIKASI">Perlu verifikasi</option></select>
      <label htmlFor="sp">Penerbit</label><input id="sp" value={f.publisher} onChange={set('publisher')} />
      <label htmlFor="sl">Referensi lisensi</label><input id="sl" value={f.license_ref} onChange={set('license_ref')} />
      <label htmlFor="sd">Deskripsi</label><input id="sd" value={f.description} onChange={set('description')} />
    </Modal>
  );
}
