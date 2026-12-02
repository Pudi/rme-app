'use client';
import { useEffect, useState } from 'react';
import { BedDouble, Link2, TriangleAlert, Upload } from 'lucide-react';
import { api } from '@/lib/client';
import { CATEGORY } from '@/lib/room-register';
import { useCan } from '../Shell';
import { Chips, Empty, Pager, SearchBox, nf, usePaged } from '../cts/hubkit';
import RegisterImportDialog from './RegisterImportDialog';

/* Register ruangan: semua ruang fisik ber-kode internal RTN-Gxx-Lxx-Rxxx, unit penanggung jawab, dan tautan ke kamar rawat (bed management) */
const CODE = 'master.mdi.location';
const FLAG = { nama_ganda: 'Nama ganda', tanpa_pj: 'Tanpa PJ' };

export function useRegisterSummary() {
  const [s, setS] = useState(null);
  const load = () => api('/api/bed/register?view=summary').then(setS).catch(() => setS({ spaces: 0 }));
  useEffect(() => { load(); }, []);
  return [s, load];
}

export default function RoomRegister({ s, onChange }) {
  const { write } = useCan(CODE);
  const [q, setQ] = useState(''), [building, setBuilding] = useState(''), [category, setCategory] = useState(''), [mapped, setMapped] = useState('');
  const [imp, setImp] = useState(false), [tick, setTick] = useState(0);
  const { d, setPage } = usePaged('/api/bed/register', 'list', { q, building, category, mapped, t: tick });
  const empty = s && !s.spaces;
  return (
    <>
      {empty ? (
        <section className="bm-empty"><BedDouble size={40} aria-hidden="true" /><h3>Register ruangan belum diimpor</h3>
          <p>Impor berkas register ruangan (Excel/CSV) untuk membuat gedung, lantai, unit penanggung jawab, dan usulan kamar/bed sekaligus.</p>
          {write && <button className="btn primary" onClick={() => setImp(true)}><Upload size={16} /> Impor register ruangan</button>}</section>
      ) : <>
        <div className="rr-kpi">
          {[['Ruang terdaftar', s?.spaces], ['Gedung', s?.buildings], ['Unit PJ', s?.units], ['Kamar rawat', s?.ward_rooms], ['Tertaut ke kamar', s?.mapped], ['Perlu cek', s?.flagged]]
            .map(([l, v], i) => <div key={l} style={{ '--i': i }}><b>{s ? nf(v) : '…'}</b><small>{l}</small></div>)}
          {write && <button className="btn primary rr-kpi-btn" onClick={() => setImp(true)}><Upload size={16} /> Impor / perbarui</button>}
        </div>
        {s?.last && <p className="muted small rr-last">Impor terakhir {new Date(s.last.created_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}{s.last.actor ? ` oleh ${s.last.actor}` : ''}{s.last.file_name ? ` · ${s.last.file_name}` : ''}</p>}
        <SearchBox value={q} onChange={setQ} placeholder="Cari kode RTN, nama ruang, jabatan PJ, atau unit…" />
        <div className="kp-filters rr-filters">
          <select value={building} onChange={e => setBuilding(e.target.value)} aria-label="Gedung"><option value="">Semua gedung</option>
            {s?.building_list?.map(b => <option key={b.code} value={b.code}>{b.code} · {b.name} ({b.n})</option>)}</select>
          <Chips items={[['', 'Semua', s?.spaces], ...Object.entries(CATEGORY).map(([k, l]) => [k, l, s?.categories?.[k] || 0])]} value={category} onChange={setCategory} />
          <Chips items={[['', 'Semua'], ['1', 'Tertaut kamar', s?.mapped], ['0', 'Kamar rawat belum tertaut', s?.unmapped]]} value={mapped} onChange={setMapped} />
        </div>
        <div className="card tbl-wrap cards tbl-elegant">
          <table>
            <thead><tr><th>Kode ruang</th><th>Nama ruang</th><th>Lokasi</th><th>Unit penanggung jawab</th><th>Kategori</th><th>Kamar / bed</th></tr></thead>
            <tbody>
              <Empty d={d} cols={6} />
              {d?.rows.map(r => (
                <tr key={r.space_id}>
                  <td className="main-cell"><code className="rr-code">{r.code}</code></td>
                  <td data-label="Nama ruang" className="wrap"><b>{r.name}</b>{r.flags?.map(f => <span key={f} className="rr-flag"><TriangleAlert size={12} /> {FLAG[f] || f}</span>)}</td>
                  <td data-label="Lokasi" className="small wrap">{r.building_name}<span className="muted"> · Lt {r.level}</span></td>
                  <td data-label="Unit PJ" className="small wrap">{r.unit_nama ? <><b>{r.unit_nama}</b> <code className="muted">{r.unit_kode}</code></> : <span className="muted">{r.pj_title || '—'}</span>}</td>
                  <td data-label="Kategori"><span className={`rr-cat c-${r.category}`}>{CATEGORY[r.category] || r.category}</span></td>
                  <td data-label="Kamar / bed" className="small">{r.room_code ? <span className="rr-link"><Link2 size={13} /> {r.ward_name} · <b>{r.room_code}</b> · {r.beds} bed</span>
                    : r.category === 'kamar_rawat' ? <span className="nc-warn-t">belum tertaut</span> : <span className="muted">—</span>}</td>
                </tr>))}
            </tbody>
          </table>
        </div>
        <Pager d={d} setPage={setPage} />
      </>}
      {imp && <RegisterImportDialog onClose={() => setImp(false)} onDone={() => { setTick(t => t + 1); onChange?.(); }} />}
    </>
  );
}
