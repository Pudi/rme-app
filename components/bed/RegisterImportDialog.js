'use client';
import { useEffect, useMemo, useState } from 'react';
import { BedDouble, Building2, CheckCircle2, ChevronDown, CircleAlert, FileSpreadsheet, Layers, ShieldCheck, Upload, Users } from 'lucide-react';
import { api } from '@/lib/client';
import { applyChoices, buildRoomPlan, CATEGORY, extractRegister, readCsv, readXlsx } from '@/lib/room-register';
import { InfoTip, Modal, useToast } from '../ui';
import { CARE } from './common';

/* Impor register ruangan (xlsx/csv: Kode Ruangan, Nama Gedung, Lantai, Nama Ruangan, Penanggung Jawab)
   → Gedung & Lantai, Unit/Instalasi (dari jabatan PJ), register ruang, dan usulan bangsal/kamar/bed. */
const nf = n => (n ?? 0).toLocaleString('id-ID');
const NOTE = { kode_tidak_valid: 'Kode tidak sesuai format RTN-Gxx-Lxx-Rxxx', kode_ganda: 'Kode ganda (dilewati)', lantai_tidak_cocok: 'Kolom lantai berbeda dengan kode Lxx',
  nama_ganda: 'Nama ruang sama pada gedung & lantai yang sama (cek fisik)', tanpa_pj: 'Belum ada penanggung jawab', gedung_berbeda: 'Nama gedung berbeda untuk kode yang sama' };
const JENIS = { PELAYANAN: 'Pelayanan', PENUNJANG: 'Penunjang', ADMINISTRASI: 'Administrasi' };

export default function RegisterImportDialog({ onClose, onDone }) {
  const toast = useToast();
  const [src, setSrc] = useState(null);       // { name, size, rows, buildingNames }
  const [units, setUnits] = useState([]);
  const [wardC, setWardC] = useState({});
  const [unitC, setUnitC] = useState({});
  const [tab, setTab] = useState('ringkas');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api('/api/units').then(setUnits).catch(() => {}); }, []);
  const plan = useMemo(() => src ? applyChoices(buildRoomPlan(src, { existingUnits: units }), { wards: wardC, units: unitC }) : null, [src, units, wardC, unitC]);

  async function pick(file) {
    if (!file) return;
    setError(''); setDone(null); setWardC({}); setUnitC({});
    try {
      const sheets = /\.csv$/i.test(file.name) ? { CSV: readCsv(await file.text()) } : readXlsx(await file.arrayBuffer());
      const ex = extractRegister(sheets);
      if (!ex.rows.length) throw new Error('Tidak ada baris ruangan di berkas.');
      setSrc({ name: file.name, size: file.size, ...ex }); setTab('ringkas');
    } catch (e) { setSrc(null); setError(e.message || 'Berkas tidak dapat dibaca.'); }
  }
  async function run() {
    setBusy(true);
    try {
      const r = await api('/api/bed/register', 'POST', { rows: src.rows, buildingNames: src.buildingNames, fileName: src.name,
        choices: { wards: Object.fromEntries(plan.wards.map(w => [w.key, { include: w.include, beds: w.beds }])), units: unitC } });
      setDone(r);
      const s = r.summary;
      toast('Impor register ruangan selesai', `${nf(s.ruang_baru + s.ruang_diperbarui)} ruang · ${nf(s.unit_baru)} unit baru · ${nf(s.kamar_baru)} kamar · ${nf(s.bed_baru)} bed`);
      onDone?.();
    } catch (e) { toast('Impor gagal', e.message, 'danger'); }
    setBusy(false);
  }
  const sum = plan?.summary;
  const incl = plan?.wards.filter(w => w.include) || [];
  const bedsPlanned = incl.reduce((a, w) => a + w.rooms.length * w.beds, 0);
  const noteList = plan ? Object.entries(plan.notes).filter(([, v]) => v.length) : [];
  const setW = (key, patch) => setWardC(c => ({ ...c, [key]: { ...c[key], ...patch } }));
  const setU = (key, patch) => setUnitC(c => ({ ...c, [key]: { ...c[key], ...patch } }));
  const TABS = plan ? [['ringkas', 'Ringkasan', Building2], ['unit', `Unit (${plan.units.length})`, Users], ['bed', `Kamar & Bed (${incl.length}/${plan.wards.length})`, BedDouble],
    ['mutu', `Catatan mutu (${noteList.reduce((a, [, v]) => a + v.length, 0)})`, ShieldCheck]] : [];
  return (
    <Modal wide title={<span className="row" style={{ gap: 8 }}><FileSpreadsheet size={20} /> Impor register ruangan
      <InfoTip>Unggah berkas register ruangan (.xlsx/.csv) berkolom <b>Kode Ruangan, Nama Gedung, Lantai, Nama Ruangan, Penanggung Jawab</b>. Kode format <code>RTN-Gxx-Lxx-Rxxx</code> menjadi dasar Gedung (Gxx) dan Lantai (Lxx). Jabatan PJ dipetakan ke Unit/Instalasi. Ruang rawat diusulkan menjadi bangsal → kamar → bed. Data yang sudah ada tidak ditimpa dan impor aman diulang.</InfoTip></span>}
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>{done ? 'Tutup' : 'Batal'}</button>
        {!done && <button className="btn primary" disabled={!plan || !sum?.spaces || busy} onClick={run}><Upload size={16} /> {busy ? 'Mengimpor…' : 'Impor sekarang'}</button>}</>}>
      {!done && <label className={`si-drop${drag ? ' on' : ''}`} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={e => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}>
        <input type="file" accept=".xlsx,.csv" hidden onChange={e => pick(e.target.files[0])} />
        {src ? <CheckCircle2 size={26} /> : <Upload size={26} />}
        <b>{src ? `${src.name} · ${nf(src.rows.length)} baris` : 'Pilih atau seret berkas register ruangan'}</b>
        <span className="muted small">{src ? 'Klik untuk mengganti berkas' : 'Excel (.xlsx) atau CSV · lembar "Kode Gedung" dipakai bila ada'}</span>
      </label>}
      {error && <p className="si-warn"><CircleAlert size={15} /><span>{error}</span></p>}
      {done && <>
        <h4 className="si-h">Hasil impor <span className="muted small">({(done.ms / 1000).toFixed(1)} dtk)</span></h4>
        <div className="si-stats">
          {[['Gedung baru', done.summary.gedung_baru], ['Lantai baru', done.summary.lantai_baru], ['Ruang baru', done.summary.ruang_baru], ['Ruang diperbarui', done.summary.ruang_diperbarui],
            ['Unit baru', done.summary.unit_baru], ['Unit dicocokkan', done.summary.unit_cocok], ['Bangsal baru', done.summary.bangsal_baru], ['Kamar baru', done.summary.kamar_baru], ['Bed baru', done.summary.bed_baru]]
            .map(([l, v]) => <div key={l}><b>{nf(v)}</b><small>{l}</small></div>)}
        </div>
        {done.summary.unit_dilewati > 0 && <p className="si-warn"><CircleAlert size={15} /><span>{done.summary.unit_dilewati} unit tidak dibuat karena Anda tidak memiliki hak ubah menu Unit/Instalasi. Ruang terkait tetap tercatat dengan jabatan PJ-nya.</span></p>}
        <p className="si-info"><ShieldCheck size={16} /><span>Bangsal hasil impor berstatus <b>belum diverifikasi fisik</b>. Cocokkan jumlah bed per kamar dengan IPSRS & Kepala Ruang, lalu verifikasi di tab Struktur Lokasi sebelum go-live.</span></p>
      </>}
      {plan && !done && <>
        <div className="rr-tabs" role="tablist">{TABS.map(([k, l, I]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><I size={15} /> {l}</button>)}</div>
        {tab === 'ringkas' && <>
          <div className="si-stats">
            {[['Ruang', sum.spaces], ['Gedung', sum.buildings], ['Lantai', sum.floors], ['Unit/Instalasi', sum.units], ['Bangsal usulan', incl.length], ['Kamar rawat', incl.reduce((a, w) => a + w.rooms.length, 0)], ['Bed usulan', bedsPlanned]]
              .map(([l, v]) => <div key={l}><b>{nf(v)}</b><small>{l}</small></div>)}
          </div>
          <h4 className="si-h">Kategori ruang</h4>
          <div className="rr-cats">{Object.entries(CATEGORY).map(([k, l]) => <span key={k} className={`rr-cat c-${k}`}><b>{nf(sum.categories[k] || 0)}</b> {l}</span>)}</div>
          <h4 className="si-h">Gedung</h4>
          <div className="rr-blds">{plan.buildings.map(b => <div key={b.code}><code>{b.code}</code><span>{b.name}</span><em>{nf(b.rooms)}</em></div>)}</div>
        </>}
        {tab === 'unit' && <>
          <p className="si-info"><Users size={16} /><span>Jabatan penanggung jawab dipetakan ke Unit/Instalasi. Unit dengan nama yang sama dengan unit yang sudah ada dipakai ulang; kode unit baru dapat diubah sebelum impor.</span></p>
          <div className="card tbl-wrap cards tbl-elegant rr-scroll"><table>
            <thead><tr><th>Unit / Instalasi</th><th>Kode</th><th>Jenis</th><th>Kelompok</th><th>Ruang</th></tr></thead>
            <tbody>{plan.units.map(u => (
              <tr key={u.key}>
                <td className="main-cell wrap"><b>{u.nama}</b><div className="muted small">PJ: {u.key}</div></td>
                <td data-label="Kode">{u.existing ? <span className="rr-ex"><code>{u.kode}</code> sudah ada</span>
                  : <input className="rr-in" value={unitC[u.key]?.kode ?? u.kode} maxLength={15} aria-label={`Kode ${u.nama}`} onChange={e => setU(u.key, { kode: e.target.value.toUpperCase() })} />}</td>
                <td data-label="Jenis">{u.existing ? JENIS[u.jenis] : <select className="rr-in" value={u.jenis} aria-label={`Jenis ${u.nama}`} onChange={e => setU(u.key, { jenis: e.target.value })}>{Object.entries(JENIS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}</td>
                <td data-label="Kelompok" className="small">{u.instalasi}</td>
                <td data-label="Ruang">{nf(u.rooms)}</td>
              </tr>))}</tbody>
          </table></div>
        </>}
        {tab === 'bed' && <>
          <p className="si-info"><BedDouble size={16} /><span>Berkas tidak memuat jumlah bed. Angka bed/kamar di bawah adalah <b>usulan</b> per jenis perawatan — sesuaikan dengan kondisi fisik. Isi 0 untuk membuat kamar tanpa bed. Bed hanya dibuat untuk kamar baru.</span></p>
          <div className="row rr-bulk"><button className="btn sm" onClick={() => plan.wards.forEach(w => setW(w.key, { include: true }))}>Pilih semua</button>
            <button className="btn sm" onClick={() => plan.wards.forEach(w => setW(w.key, { include: false }))}>Kosongkan</button>
            <span className="muted small">{nf(incl.length)} bangsal · {nf(incl.reduce((a, w) => a + w.rooms.length, 0))} kamar · <b>{nf(bedsPlanned)} bed</b></span></div>
          <div className="rr-wards">{plan.wards.map(w => (
            <div key={w.key} className={`rr-ward${w.include ? '' : ' off'}`}>
              <label className="rr-wh"><input type="checkbox" checked={w.include} onChange={e => setW(w.key, { include: e.target.checked })} />
                <span><b>{w.name}</b><small><code>{w.code}</code> · {w.building} · {CARE[w.care_type]}{w.class_code !== 'NONE' ? ` · ${w.class_code}` : ''}</small></span></label>
              <div className="rr-wbeds"><label>Bed/kamar<input type="number" min={0} max={12} value={w.beds} disabled={!w.include} onChange={e => setW(w.key, { beds: e.target.value })} /></label>
                <b>{nf(w.rooms.length)}</b><small>kamar</small><b>{nf(w.rooms.length * w.beds)}</b><small>bed</small></div>
              <div className="rr-rooms">{w.rooms.map(r => <span key={r.space} title={`${r.space} · ${r.name}`}>{r.code}</span>)}</div>
            </div>))}</div>
        </>}
        {tab === 'mutu' && (noteList.length ? <ul className="rr-notes">{noteList.map(([k, v]) => (
          <li key={k}><b>{NOTE[k] || k}</b> <span className="muted">({v.length})</span><div className="small muted">{v.slice(0, 12).join(' · ')}{v.length > 12 ? ' …' : ''}</div></li>))}</ul>
          : <p className="si-info"><CheckCircle2 size={16} /><span>Tidak ada catatan mutu: semua kode valid dan unik.</span></p>)}
        <details className="si-notes"><summary><ChevronDown size={15} /> <Layers size={14} /> Cara pemetaan</summary>
          <ul className="small">
            <li><b>Gedung</b> dari segmen <code>Gxx</code> (nama dari lembar Kode Gedung), <b>Lantai</b> dari <code>Lxx</code>.</li>
            <li><b>Unit</b> dari jabatan PJ: "Kepala Instalasi Rawat Inap Tulip" → unit "Instalasi Rawat Inap Tulip".</li>
            <li><b>Kamar rawat</b>: ruang milik instalasi rawat inap/intensif/IGD/peristi, selain nurse station, kantor, gudang, linen, dsb. Dikelompokkan per unit + gedung + lantai + jenis perawatan (ICU/HCU/NICU/PICU/Isolasi/VK/Observasi).</li>
            <li>Kode register <code>RTN-…</code> tetap tersimpan dan tertaut ke kamar, sehingga bisa ditelusuri ke KIR/BMD.</li>
          </ul>
        </details>
      </>}
    </Modal>
  );
}
