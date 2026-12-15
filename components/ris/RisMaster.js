'use client';
import { useCallback, useEffect, useState } from 'react';
import { Cable, Clock, Pencil, Plus, RotateCcw, Trash2, Wrench } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { MOD_TYPES, MOD_KEYS, DAYS, DAYS_SHORT } from '@/lib/ris-logic';
import { dur, typeLabel } from './util';

const MST = { active: ['Aktif', 'ok'], maintenance: ['Perawatan', 'warn'], inactive: ['Nonaktif', 'muted'] };
const CONTRAST = { none: 'Tanpa kontras', optional: 'Kontras opsional', required: 'Kontras wajib' };
const CLO = { maintenance: 'Perawatan alat', qa: 'QA / kalibrasi', holiday: 'Libur', other: 'Lainnya' };
const blank = () => ({ code: '', name: '', mod_type: 'MR', room: '', device_unit_id: '', mode: 'SLOT', status: 'inactive', hours: Object.fromEntries([1, 2, 3, 4, 5, 6].map(d => [d, [['07:00', '15:00']]])), slot_minutes: 30, buffer_minutes: 10, capacity: 1,
  max_days_ahead: 60, stat_overbook: true, stat_24h: false, field_tesla: '', weight_limit_kg: '', contrast_capable: false, notes: '' });

/* Master RIS: modalitas (jam operasional, slot, kapasitas, tautan alat DICOM), protokol/durasi pemeriksaan, penutupan jadwal */
export default function RisMaster({ canWrite }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const [proc, setProc] = useState(null);
  const [clo, setClo] = useState(false);
  const [q, setQ] = useState('');
  const load = useCallback(() => api('/api/ris/master').then(setD).catch(e => setD({ error: e.message })), []);
  useEffect(() => { load(); }, [load]);
  const post = async (body, ok) => { try { const r = await api('/api/ris/master', 'POST', body); if (ok) toast(ok, r.future_booked ? `${r.future_booked} jadwal mendatang masih tercatat pada modalitas ini — jadwalkan ulang.` : r.affected ? `${r.affected} jadwal bentrok dengan penutupan — jadwalkan ulang.` : '', r.future_booked || r.affected ? 'warn' : 'ok'); await load(); return true; } catch (e) { toast('Gagal', e.message, 'danger'); return false; } };
  if (!d) return <p className="muted">Memuat…</p>;
  if (d.error) return <p className="nc-callout warn">{d.error}</p>;
  const procs = d.procedures.filter(p => !q || `${p.name} ${p.code} ${p.group_name}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="ris-master">
      <p className="nc-callout"><Wrench size={14} /><span>Modalitas contoh dibuat sebagai <b>DRAF nonaktif</b>. Sesuaikan jumlah alat, jam, dan slot dengan Instalasi Radiologi lalu aktifkan. Tautkan ke alat DICOM di <i>Master Alkes › Konektivitas Alat</i> agar jadwal yang sudah hadir muncul di Modality Worklist.</span></p>
      <section className="ris-msec"><header><h3>Modalitas</h3>{canWrite && <button className="btn sm primary" onClick={() => setEdit(blank())}><Plus size={14} /> Modalitas</button>}</header>
        <div className="ris-mlist">{d.modalities.map(m => <article key={m.id} className={`ris-mcard ${m.status}`}>
          <div className="ris-mc-h"><b>{m.name}</b><span className="ris-chip">{m.code}</span><span className={`ris-pill ${MST[m.status][1]}`}>{MST[m.status][0]}</span></div>
          <small className="muted">{typeLabel(m.mod_type)}{m.room ? ` · ${m.room}` : ''} · {m.mode === 'QUEUE' ? 'antrian tanpa slot' : `slot ${m.slot_minutes} m, jeda ${m.buffer_minutes} m`} · kapasitas {m.capacity}{m.field_tesla ? ` · ${m.field_tesla} T` : ''}</small>
          <small className="muted"><Clock size={12} /> {Object.keys(m.hours || {}).length ? DAYS_SHORT.map((x, i) => (m.hours[i + 1] ? `${x} ${m.hours[i + 1].map(w => w.join('–')).join(', ')}` : null)).filter(Boolean).slice(0, 3).join(' · ') + (Object.keys(m.hours).length > 3 ? ' …' : '') : 'Belum ada jam operasional'}{m.stat_24h ? ' · CITO 24 jam' : ''}</small>
          <small className="muted"><Cable size={12} /> {m.device_name ? `${m.device_name} (${m.asset_code})${m.ae_title ? ` · AE ${m.ae_title}` : ''}` : 'Belum ditautkan ke alat DICOM'}</small>
          {canWrite && <div className="row"><button className="btn sm" onClick={() => setEdit({ ...m, device_unit_id: m.device_unit_id || '', field_tesla: m.field_tesla ?? '', weight_limit_kg: m.weight_limit_kg ?? '' })}><Pencil size={13} /> Ubah</button>
            {!m.appt_total && <button className="btn sm danger" onClick={() => confirm(`Hapus modalitas ${m.name}?`) && post({ op: 'modality_delete', id: m.id }, 'Modalitas dihapus')}><Trash2 size={13} /></button>}</div>}
        </article>)}{!d.modalities.length && <p className="muted">Belum ada modalitas.</p>}</div></section>

      <section className="ris-msec"><header><h3>Protokol & durasi pemeriksaan</h3><input className="ris-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Cari pemeriksaan…" aria-label="Cari pemeriksaan" /></header>
        <p className="muted small">Jenis modalitas, durasi, kontras, dan puasa diturunkan otomatis dari nama pemeriksaan. Ubah bila protokol RS berbeda; durasi menentukan panjang slot.</p>
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Pemeriksaan</th><th>Modalitas</th><th>Durasi</th><th>Kontras</th><th>Puasa</th><th /></tr></thead>
          <tbody>{procs.map(p => <tr key={p.code}><td><b>{p.name}</b><small className="muted block">{p.code}{p.loinc ? ` · LOINC ${p.loinc}` : ''}{p.customized ? ' · disesuaikan' : ''}</small></td><td>{typeLabel(p.mod_type)}</td><td>{dur(p.duration_min)}</td><td className="small">{CONTRAST[p.contrast]}</td><td>{p.fasting_hours ? `${p.fasting_hours} j` : '–'}{p.full_bladder ? ' · kandung kemih penuh' : ''}</td>
            <td>{canWrite && <button className="btn sm" onClick={() => setProc({ ...p })}><Pencil size={13} /> Ubah</button>}</td></tr>)}</tbody></table></div></section>

      <section className="ris-msec"><header><h3>Penutupan jadwal</h3>{canWrite && <button className="btn sm primary" onClick={() => setClo(true)}><Plus size={14} /> Penutupan</button>}</header>
        <p className="muted small">Perawatan alat, QA/kalibrasi, atau libur. Slot pada rentang ini tidak dapat dipesan; jadwal yang sudah ada tidak dibatalkan otomatis — jadwalkan ulang dan hubungi pasien.</p>
        <ul className="ris-clo">{d.closures.map(c => <li key={c.id}><span className="ris-chip">{CLO[c.kind]}</span><b>{c.modality_code || 'Semua modalitas'}</b><span>{new Date(c.starts_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' })} → {new Date(c.ends_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' })}</span><small className="muted">{c.reason}</small>
          {canWrite && <button className="icon-btn" onClick={() => post({ op: 'closure_delete', id: c.id }, 'Penutupan dihapus')} aria-label="Hapus penutupan"><Trash2 size={14} /></button>}</li>)}{!d.closures.length && <li className="muted">Tidak ada penutupan terjadwal.</li>}</ul></section>

      {edit && <ModalityForm m={edit} devices={d.devices} onClose={() => setEdit(null)} onSave={async m => { if (await post({ op: 'modality', ...m }, 'Modalitas tersimpan')) setEdit(null); }} />}
      {proc && <ProcForm p={proc} onClose={() => setProc(null)} onSave={async p => { if (await post({ op: 'procedure', service_code: p.code, ...p }, 'Protokol tersimpan')) setProc(null); }} onReset={async () => { if (await post({ op: 'procedure', service_code: proc.code, reset: true }, 'Dikembalikan ke default')) setProc(null); }} />}
      {clo && <ClosureForm mods={d.modalities} onClose={() => setClo(false)} onSave={async c => { if (await post({ op: 'closure', ...c }, 'Penutupan tersimpan')) setClo(false); }} />}
    </div>
  );
}

function ModalityForm({ m, devices, onClose, onSave }) {
  const [f, setF] = useState(m); const [busy, setBusy] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const setWin = (day, i, j, v) => setF(x => ({ ...x, hours: { ...x.hours, [day]: x.hours[day].map((w, n) => (n === i ? w.map((t, k) => (k === j ? v : t)) : w)) } }));
  const addWin = day => setF(x => ({ ...x, hours: { ...x.hours, [day]: [...(x.hours[day] || []), ['07:00', '15:00']] } }));
  const delWin = (day, i) => setF(x => { const w = x.hours[day].filter((_, n) => n !== i); const h = { ...x.hours }; if (w.length) h[day] = w; else delete h[day]; return { ...x, hours: h }; });
  const copyMon = () => setF(x => ({ ...x, hours: Object.fromEntries([1, 2, 3, 4, 5].map(d => [d, (x.hours[1] || []).map(w => [...w])])) }));
  return <Modal wide title={m.id ? `Ubah ${m.name}` : 'Modalitas baru'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); await onSave(f); setBusy(false); }}>Simpan</button></>}>
    <div className="ris-grid">
      <label className="ris-f"><span>Kode</span><input value={f.code} onChange={e => set('code', e.target.value.toUpperCase())} placeholder="MRI-1" maxLength={20} /></label>
      <label className="ris-f"><span>Nama</span><input value={f.name} onChange={e => set('name', e.target.value)} placeholder="MRI 1,5 Tesla" maxLength={80} /></label>
      <label className="ris-f"><span>Jenis (DICOM)</span><select value={f.mod_type} onChange={e => set('mod_type', e.target.value)}>{MOD_KEYS.map(k => <option key={k} value={k}>{k} · {MOD_TYPES[k].long}</option>)}</select></label>
      <label className="ris-f"><span>Ruangan</span><input value={f.room} onChange={e => set('room', e.target.value)} maxLength={80} /></label>
      <label className="ris-f"><span>Sistem</span><select value={f.mode} onChange={e => set('mode', e.target.value)}><option value="SLOT">Jadwal per slot (MRI, CT, USG)</option><option value="QUEUE">Antrian tanpa slot (X-Ray)</option></select></label>
      <label className="ris-f"><span>Status</span><select value={f.status} onChange={e => set('status', e.target.value)}><option value="active">Aktif</option><option value="maintenance">Perawatan</option><option value="inactive">Nonaktif</option></select></label>
      <label className="ris-f"><span>Interval slot (menit)</span><input inputMode="numeric" value={f.slot_minutes} onChange={e => set('slot_minutes', e.target.value)} /></label>
      <label className="ris-f"><span>Jeda antar pasien (menit)</span><input inputMode="numeric" value={f.buffer_minutes} onChange={e => set('buffer_minutes', e.target.value)} /></label>
      <label className="ris-f"><span>Kapasitas paralel (meja/ruang)</span><input inputMode="numeric" value={f.capacity} onChange={e => set('capacity', e.target.value)} /></label>
      <label className="ris-f"><span>Jadwal maksimal ke depan (hari)</span><input inputMode="numeric" value={f.max_days_ahead} onChange={e => set('max_days_ahead', e.target.value)} /></label>
      <label className="ris-f"><span>Alat DICOM (Master Alkes)</span><select value={f.device_unit_id || ''} onChange={e => set('device_unit_id', e.target.value)}><option value="">— belum ditautkan —</option>{devices.map(x => <option key={x.unit_id} value={x.unit_id}>{x.name} · {x.asset_code}{x.station_id ? ` · AE ${x.station_id}` : ''}</option>)}</select></label>
      {f.mod_type === 'MR' && <label className="ris-f"><span>Medan magnet (Tesla)</span><input inputMode="decimal" value={f.field_tesla} onChange={e => set('field_tesla', e.target.value)} placeholder="1.5" /></label>}
      <label className="ris-f"><span>Batas berat meja (kg)</span><input inputMode="numeric" value={f.weight_limit_kg} onChange={e => set('weight_limit_kg', e.target.value)} placeholder="mis. 150" /></label>
    </div>
    <label className="ris-ck"><input type="checkbox" checked={f.contrast_capable} onChange={e => set('contrast_capable', e.target.checked)} /> Mampu pemeriksaan dengan kontras (injektor tersedia)</label>
    <label className="ris-ck"><input type="checkbox" checked={f.stat_overbook} onChange={e => set('stat_overbook', e.target.checked)} /> CITO boleh disisipkan (overbook) pada slot penuh</label>
    <label className="ris-ck"><input type="checkbox" checked={f.stat_24h} onChange={e => set('stat_24h', e.target.checked)} /> CITO dapat dikerjakan 24 jam (di luar jam operasional, mis. CT untuk IGD)</label>
    <fieldset className="ris-fs"><legend>Jam operasional (WIB)</legend>
      <div className="row"><button type="button" className="btn sm" onClick={copyMon}>Salin Senin → Jumat</button></div>
      {DAYS.map((nm, i) => { const day = i + 1; const wins = f.hours[day] || []; return <div key={day} className="ris-hrs"><b>{nm}</b>
        <div className="ris-hw">{wins.map((w, n) => <span key={n} className="ris-win"><input type="time" value={w[0]} onChange={e => setWin(day, n, 0, e.target.value)} aria-label={`${nm} mulai`} />–<input type="time" value={w[1] === '24:00' ? '23:59' : w[1]} onChange={e => setWin(day, n, 1, e.target.value)} aria-label={`${nm} selesai`} />
          <button type="button" className="icon-btn" onClick={() => delWin(day, n)} aria-label="Hapus jam"><Trash2 size={13} /></button></span>)}
          {!wins.length && <span className="muted small">Tutup</span>}<button type="button" className="btn sm" onClick={() => addWin(day)}><Plus size={12} /> Jam</button></div></div>; })}
    </fieldset>
    <label className="ris-f"><span>Catatan</span><textarea rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} maxLength={1000} /></label>
  </Modal>;
}

function ProcForm({ p, onClose, onSave, onReset }) {
  const [f, setF] = useState(p); const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  return <Modal title={`Protokol: ${p.name}`} onClose={onClose} footer={<>{p.customized && <button className="btn" onClick={onReset}><RotateCcw size={14} /> Kembalikan default</button>}<button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={() => onSave(f)}>Simpan</button></>}>
    <div className="ris-grid">
      <label className="ris-f"><span>Jenis modalitas</span><select value={f.mod_type} onChange={e => set('mod_type', e.target.value)}>{MOD_KEYS.map(k => <option key={k} value={k}>{MOD_TYPES[k].label}</option>)}</select></label>
      <label className="ris-f"><span>Durasi (menit)</span><input inputMode="numeric" value={f.duration_min} onChange={e => set('duration_min', e.target.value)} /></label>
      <label className="ris-f"><span>Kontras</span><select value={f.contrast} onChange={e => set('contrast', e.target.value)}>{Object.entries(CONTRAST).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="ris-f"><span>Puasa (jam)</span><input inputMode="numeric" value={f.fasting_hours} onChange={e => set('fasting_hours', e.target.value)} /></label>
    </div>
    <label className="ris-ck"><input type="checkbox" checked={!!f.full_bladder} onChange={e => set('full_bladder', e.target.checked)} /> Kandung kemih harus penuh</label>
    <label className="ris-ck"><input type="checkbox" checked={!!f.sedation_possible} onChange={e => set('sedation_possible', e.target.checked)} /> Dapat memerlukan sedasi</label>
    <label className="ris-f"><span>Instruksi persiapan pasien</span><textarea rows={5} value={f.prep} onChange={e => set('prep', e.target.value)} maxLength={1500} /></label>
  </Modal>;
}

function ClosureForm({ mods, onClose, onSave }) {
  const nowL = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 16);
  const [f, setF] = useState({ modality_id: '', kind: 'maintenance', reason: '', from: nowL, to: nowL });
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const iso = v => new Date(`${v}:00+07:00`).toISOString();
  return <Modal title="Penutupan jadwal" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={!f.from || !f.to} onClick={() => onSave({ modality_id: f.modality_id || null, kind: f.kind, reason: f.reason, starts_at: iso(f.from), ends_at: iso(f.to) })}>Simpan</button></>}>
    <div className="ris-grid">
      <label className="ris-f"><span>Modalitas</span><select value={f.modality_id} onChange={e => set('modality_id', e.target.value)}><option value="">Semua modalitas</option>{mods.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <label className="ris-f"><span>Jenis</span><select value={f.kind} onChange={e => set('kind', e.target.value)}>{Object.entries(CLO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="ris-f"><span>Mulai (WIB)</span><input type="datetime-local" value={f.from} onChange={e => set('from', e.target.value)} /></label>
      <label className="ris-f"><span>Selesai (WIB)</span><input type="datetime-local" value={f.to} onChange={e => set('to', e.target.value)} /></label>
    </div>
    <label className="ris-f"><span>Alasan</span><input value={f.reason} onChange={e => set('reason', e.target.value)} maxLength={200} placeholder="mis. servis berkala vendor, quench test" /></label>
  </Modal>;
}
