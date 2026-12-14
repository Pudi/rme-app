'use client';
import { useCallback, useEffect, useState } from 'react';
import { Download, HeartPulse, Plus, Search } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { SERVICE_CATEGORIES, CARE_SETTINGS, STRATA, SERVICE_LINES, CHARGE_UNITS, SOURCES } from '@/scripts/hcs-const.mjs';
import { AssumptionNote, Kpis, csvDownload, useHcsSummary } from './common';

/* Master Layanan (HealthcareService): jenis pelayanan per unit, setting (RJ/IGD/RI/penunjang), lini reguler/eksekutif,
   dan kelompok pelayanan beserta strata kemampuan (Permenkes 6/2026 ps. 12: dasar/madya/utama/paripurna). */
const COLS = [['kode', 'code'], ['nama', 'name'], ['kategori', 'category'], ['setting', 'care_setting'], ['lini', 'service_line'], ['spesialisasi', 'specialty'],
  ['kelompok_pelayanan', 'service_group'], ['strata', 'strata'], ['poli', 'clinic_code'], ['unit', 'unit_kode'], ['satuan', 'charge_unit'], ['aktif', 'is_active'], ['terverifikasi', 'verified']];

export default function ServiceMaster({ canWrite }) {
  const toast = useToast();
  const [sum, reloadSum] = useHcsSummary();
  const [f, setF] = useState({ q: '', category: '', care: '', active: '' });
  const [rows, setRows] = useState(null); const [ed, setEd] = useState(null); const [refs, setRefs] = useState({ clinics: [], units: [] });
  const load = useCallback(() => api(`/api/hcs/services?${new URLSearchParams(f)}`).then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [f, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => { api('/api/hcs/services?refs=1', 'GET', undefined, { background: true }).then(setRefs).catch(() => {}); }, []);
  const set = k => e => setEd(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const save = async () => {
    try { await api('/api/hcs/services', 'POST', ed); toast('Tersimpan', ed.name); setEd(null); load(); reloadSum(); }
    catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
  };
  return <div className="wl">
    <div className="rg-head"><div><h2><HeartPulse size={22} /> Master Layanan</h2>
      <p className="muted">Jenis pelayanan rumah sakit (rawat jalan, IGD, rawat inap/intensif, bedah, penunjang, non-medis) yang menjadi induk tindakan dan tarif.
        Kelompok pelayanan & strata mengikuti <b>Permenkes 6/2026</b> (klasifikasi per kelompok pelayanan: Dasar, Madya, Utama, Paripurna; menggantikan kelas A–D dengan masa penyesuaian hingga Juni 2028).</p></div></div>
    <Kpis items={[['Layanan aktif', sum?.services, 'st-serve'], ['Perlu verifikasi', sum?.services_unverified, 'st-wait'], ['Tindakan aktif', sum?.procedures, 'st-done'], ['Daftar tarif berlaku', sum?.active_schedules, 'st-mon']]} />
    <AssumptionNote />
    <div className="row wl-filters">
      <div className="search-box grow"><Search size={15} /><input value={f.q} onChange={e => setF(x => ({ ...x, q: e.target.value }))} placeholder="Cari kode, nama, spesialisasi, kelompok pelayanan…" aria-label="Cari layanan" /></div>
      <select value={f.category} onChange={e => setF(x => ({ ...x, category: e.target.value }))} aria-label="Kategori"><option value="">Semua kategori</option>{Object.entries(SERVICE_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select value={f.care} onChange={e => setF(x => ({ ...x, care: e.target.value }))} aria-label="Setting"><option value="">Semua setting</option>{Object.entries(CARE_SETTINGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select value={f.active} onChange={e => setF(x => ({ ...x, active: e.target.value }))} aria-label="Status"><option value="">Aktif & nonaktif</option><option value="yes">Aktif</option><option value="no">Nonaktif</option></select>
    </div>
    <div className="row hcs-actions">
      {canWrite && <button className="btn primary" onClick={() => setEd({ category: 'RAWAT_JALAN', care_setting: 'RJ', service_line: 'reguler', charge_unit: 'KUNJUNGAN', is_active: true, source: 'RS' })}><Plus size={15} /> Layanan baru</button>}
      <button className="btn" onClick={() => csvDownload('master-layanan.csv', COLS, rows || [])}><Download size={15} /> Ekspor CSV</button>
    </div>
    <div className="tbl-wrap"><table className="tbl cardify"><thead><tr><th>Kode</th><th>Layanan</th><th>Kategori</th><th>Setting</th><th>Kelompok pelayanan</th><th>Tindakan</th><th>Status</th></tr></thead>
      <tbody>{rows?.map(r => <tr key={r.id} className={canWrite ? 'click' : ''} onClick={() => canWrite && setEd(r)}>
        <td><span className="code">{r.code}</span></td>
        <td><b>{r.name}</b><small className="muted block">{[r.specialty, r.clinic_name && `Poli: ${r.clinic_name}`, r.unit_name && `Unit: ${r.unit_name}`].filter(Boolean).join(' · ') || '—'}</small></td>
        <td className="small">{SERVICE_CATEGORIES[r.category] || r.category}</td>
        <td className="small">{CARE_SETTINGS[r.care_setting]}{r.service_line === 'eksekutif' && <span className="pill-mini warn hcs-ml">Eksekutif</span>}</td>
        <td className="small">{r.service_group || '—'}{r.strata && <span className="pill-mini hcs-ml">{STRATA[r.strata]}</span>}</td>
        <td>{r.procedures}</td>
        <td>{!r.is_active ? <span className="pill-mini">Nonaktif</span> : r.verified ? <span className="pill-mini ok">Terverifikasi</span> : <span className="pill-mini warn">{r.source === 'CONTOH' ? 'Contoh' : 'Perlu verifikasi'}</span>}</td></tr>)}
        {rows && !rows.length && <tr><td colSpan={7} className="muted">Tidak ada layanan.</td></tr>}{!rows && <tr><td colSpan={7} className="muted">Memuat…</td></tr>}</tbody></table></div>

    {ed && <Modal wide title={ed.id ? ed.name : 'Layanan baru'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="form-grid g3 hcs-form">
        <label>Kode<input value={ed.code || ''} onChange={set('code')} disabled={!!ed.id} placeholder="mis. RJ-PD" /></label>
        <label className="span2">Nama layanan<input value={ed.name || ''} onChange={set('name')} /></label>
        <label>Kategori<select value={ed.category} onChange={set('category')}>{Object.entries(SERVICE_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Setting pelayanan<select value={ed.care_setting} onChange={set('care_setting')}>{Object.entries(CARE_SETTINGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Lini<select value={ed.service_line} onChange={set('service_line')}>{Object.entries(SERVICE_LINES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Spesialisasi<input value={ed.specialty || ''} onChange={set('specialty')} /></label>
        <label>Kelompok pelayanan<input value={ed.service_group || ''} onChange={set('service_group')} placeholder="mis. Kardiovaskular, KIA, Kanker" /></label>
        <label>Strata (PMK 6/2026)<select value={ed.strata || ''} onChange={set('strata')}><option value="">— belum ditetapkan —</option>{Object.entries(STRATA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Poliklinik (pendaftaran)<select value={ed.clinic_code || ''} onChange={set('clinic_code')}><option value="">— tidak terkait —</option>{refs.clinics.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
        <label>Unit / instalasi<select value={ed.unit_kode || ''} onChange={set('unit_kode')}><option value="">— tidak terkait —</option>{refs.units.map(u => <option key={u.kode} value={u.kode}>{u.nama}</option>)}</select></label>
        <label>Satuan tarif<select value={ed.charge_unit} onChange={set('charge_unit')}>{Object.entries(CHARGE_UNITS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Sumber data<select value={ed.source || 'RS'} onChange={set('source')}>{Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Urutan<input inputMode="numeric" value={ed.sort_order ?? ''} onChange={set('sort_order')} /></label>
        <label className="span3">Keterangan<textarea rows={2} value={ed.description || ''} onChange={set('description')} /></label>
      </div>
      <div className="row hcs-checks">
        <label className="check"><input type="checkbox" checked={!!ed.needs_referral} onChange={set('needs_referral')} /> Wajib rujukan</label>
        <label className="check"><input type="checkbox" checked={ed.is_active !== false} onChange={set('is_active')} /> Aktif</label>
        <label className="check"><input type="checkbox" checked={!!ed.verified} onChange={set('verified')} /> Terverifikasi (Komite/Manajemen)</label>
      </div>
      {ed.updated_by_name && <small className="muted">Terakhir diubah oleh {ed.updated_by_name}.</small>}
    </Modal>}
  </div>;
}
