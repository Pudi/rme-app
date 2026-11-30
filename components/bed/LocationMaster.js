'use client';
import { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Building2, Layers, Pencil, Plus, Wand2 } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import { Panel } from '../nursing/common';
import { CAP, CARE, CLASSES, ISO, STATUS } from './common';

const CODE = 'master.mdi.location';

/* Master lokasi: Gedung → Lantai → Bangsal → Kamar → Bed. Inventaris wajib diverifikasi fisik (go-live gate). */
export default function LocationMaster() {
  const toast = useToast();
  const { write } = useCan(CODE);
  const [tree, setTree] = useState(null);
  const [form, setForm] = useState(null);
  const [ward, setWard] = useState(null);
  const load = useCallback(() => api('/api/bed/master').then(setTree).catch(() => setTree([])), []);
  useEffect(() => { load(); }, [load]);
  async function save(f = form) {
    try { await api('/api/bed/master', f.id ? 'PUT' : 'POST', f); toast('Tersimpan'); setForm(null); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  if (!tree) return <p className="muted">Memuat…</p>;
  const wardObj = ward && tree.flatMap(b => b.floors.flatMap(f => f.wards.map(w => ({ ...w, b, f })))).find(w => w.ward_id === ward);
  return (
    <div className="bm">
      <div className="rg-head"><div><h2>Lokasi & Ruangan</h2><p className="muted">Gedung → Lantai → Bangsal → Kamar → Bed. Inventaris wajib diverifikasi fisik oleh IPSRS & Kepala Ruang sebelum go-live.</p></div>
        <div className="row"><ReadOnlyBadge code={CODE} />{write && <button className="btn primary" onClick={() => setForm({ type: 'building', code: '', name: '' })}><Plus size={16} /> Gedung</button>}</div></div>
      {!tree.length && <section className="bm-empty"><Building2 size={40} aria-hidden="true" /><h3>Belum ada gedung</h3><p>Mulai dengan menambahkan gedung, lalu lantai, bangsal, dan gunakan <b>Generator kamar & bed</b> untuk mengisi kamar sekaligus.</p></section>}
      {tree.map(b => (
        <section key={b.building_id} className={`bm-card lm-bld${b.is_active ? '' : ' off'}`}>
          <header><h3><Building2 size={18} /> {b.name} <code className="muted">{b.code}</code></h3>
            {write && <div className="row"><button className="btn sm" onClick={() => setForm({ type: 'floor', building_id: b.building_id, level: (Math.max(0, ...b.floors.map(f => f.level)) + 1) })}><Plus size={14} /> Lantai</button>
              <button className="icon-btn" aria-label="Ubah gedung" onClick={() => setForm({ ...b, type: 'building', id: b.building_id })}><Pencil size={15} /></button></div>}</header>
          {!b.floors.length && <p className="muted small">Belum ada lantai.</p>}
          {b.floors.map(f => (
            <div key={f.floor_id} className="lm-floor">
              <div className="lm-floor-h"><b><Layers size={15} /> Lantai {f.level}</b><span className="muted small">{f.name}</span>
                {write && <button className="btn sm" onClick={() => setForm({ type: 'ward', floor_id: f.floor_id, code: '', name: '', care_type: 'inpatient', class_code: 'III', gender_policy: 'mixed' })}><Plus size={14} /> Bangsal</button>}</div>
              <div className="lm-wards">{f.wards.map(w => {
                const beds = w.rooms.flatMap(r => r.beds);
                return (
                  <button key={w.ward_id} className={`lm-ward${w.is_active ? '' : ' off'}`} onClick={() => setWard(w.ward_id)}>
                    <b>{w.name}</b><span className="muted small">{CARE[w.care_type]}{w.class_code !== 'NONE' ? ` · Kelas ${w.class_code}` : ''}{w.esi_zone ? ` · ${w.esi_zone}` : ''}</span>
                    <span className="small">{w.rooms.length} kamar · {beds.length} bed</span>
                    {w.verified_at ? <span className="nc-ok"><BadgeCheck size={13} /> terverifikasi</span> : <span className="nc-warn-t">belum diverifikasi fisik</span>}
                  </button>);
              })}{!f.wards.length && <span className="muted small">Belum ada bangsal.</span>}</div>
            </div>))}
        </section>))}

      {form && <EntityForm form={form} setForm={setForm} onSave={() => save()} onClose={() => setForm(null)} />}
      {wardObj && <WardPanel w={wardObj} canWrite={write} onClose={() => setWard(null)} onChanged={load} onEdit={() => setForm({ ...wardObj, type: 'ward', id: wardObj.ward_id })} />}
    </div>
  );
}

function EntityForm({ form, setForm, onSave, onClose }) {
  const set = p => setForm({ ...form, ...p });
  const T = { building: 'gedung', floor: 'lantai', ward: 'bangsal', room: 'kamar', bed: 'bed' }[form.type];
  return (
    <Modal title={`${form.id ? 'Ubah' : 'Tambah'} ${T}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={onSave}>Simpan</button></>}>
      <div className="rg-form">
        {['building', 'ward', 'room', 'bed'].includes(form.type) && <div className="rg-field"><label htmlFor="lm-c">Kode</label><input id="lm-c" value={form.code || ''} disabled={!!form.id} onChange={e => set({ code: e.target.value.toUpperCase() })} /></div>}
        {form.type === 'floor' && <div className="rg-field"><label htmlFor="lm-l">Nomor lantai</label><input id="lm-l" type="number" value={form.level} disabled={!!form.id} onChange={e => set({ level: e.target.value })} /></div>}
        {form.type !== 'bed' && <div className="rg-field"><label htmlFor="lm-n">Nama</label><input id="lm-n" value={form.name || ''} onChange={e => set({ name: e.target.value })} placeholder={form.type === 'ward' ? 'mis. Bangsal Mawar' : ''} /></div>}
        {form.type === 'bed' && <div className="rg-field"><label htmlFor="lm-lb">Label</label><input id="lm-lb" value={form.label || ''} onChange={e => set({ label: e.target.value })} /></div>}
        {form.type === 'ward' && <>
          <div className="rg-field"><label htmlFor="lm-ct">Jenis perawatan</label><select id="lm-ct" value={form.care_type} onChange={e => set({ care_type: e.target.value })}>{Object.entries(CARE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="lm-cl">Kelas</label><select id="lm-cl" value={form.class_code} onChange={e => set({ class_code: e.target.value })}><option value="NONE">Tanpa kelas</option>{CLASSES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="lm-g">Kebijakan gender</label><select id="lm-g" value={form.gender_policy} onChange={e => set({ gender_policy: e.target.value })}><option value="mixed">Campur</option><option value="male">Laki-laki</option><option value="female">Perempuan</option></select></div>
          {form.care_type === 'igd' && <div className="rg-field"><label htmlFor="lm-z">Zona ESI (disahkan IGD/Komite Medik)</label><input id="lm-z" value={form.esi_zone || ''} onChange={e => set({ esi_zone: e.target.value })} placeholder="mis. Merah (ESI 1–2)" /></div>}
        </>}
        {form.type === 'room' && <>
          <div className="rg-field"><label htmlFor="lm-rc">Kelas kamar</label><select id="lm-rc" value={form.class_code || ''} onChange={e => set({ class_code: e.target.value || null })}><option value="">Ikut bangsal</option>{CLASSES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="lm-is">Isolasi</label><select id="lm-is" value={form.isolation || 'none'} onChange={e => set({ isolation: e.target.value, negative_pressure: e.target.value === 'airborne' })}>{Object.entries(ISO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        </>}
        {form.type === 'bed' && <div className="rg-field wide"><label>Kemampuan alat</label><div className="bm-choices">{Object.entries(CAP).map(([k, v]) => <button key={k} type="button" className={(form.capabilities || []).includes(k) ? 'on' : ''} onClick={() => set({ capabilities: (form.capabilities || []).includes(k) ? form.capabilities.filter(x => x !== k) : [...(form.capabilities || []), k] })}>{v.label}</button>)}</div></div>}
        {form.id && form.type !== 'bed' && <label className="rg-check wide"><input type="checkbox" checked={form.is_active !== false} onChange={e => set({ is_active: e.target.checked })} /> Aktif</label>}
        {form.type === 'bed' && form.id && <label className="rg-check wide"><input type="checkbox" checked={form.is_operational !== false} onChange={e => set({ is_operational: e.target.checked })} /> Operasional</label>}
      </div>
    </Modal>
  );
}

function WardPanel({ w, canWrite, onClose, onChanged, onEdit }) {
  const toast = useToast();
  const [gen, setGen] = useState(null);
  const [form, setForm] = useState(null);
  async function post(body, method = 'POST', msg = 'Tersimpan') {
    try { const r = await api('/api/bed/master', method, body); toast(msg, r.rooms ? `${r.rooms} kamar · ${r.beds} bed` : ''); setGen(null); setForm(null); onChanged(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const beds = w.rooms.flatMap(r => r.beds);
  return (
    <Panel wide onClose={onClose} title={w.name} sub={<span>{w.b.name} / Lantai {w.f.level} · {CARE[w.care_type]}{w.class_code !== 'NONE' ? ` · Kelas ${w.class_code}` : ''} · {w.rooms.length} kamar · {beds.length} bed</span>}
      footer={canWrite && <><button className="btn" onClick={onEdit}><Pencil size={15} /> Ubah bangsal</button>
        <button className="btn" onClick={() => setForm({ type: 'room', ward_id: w.ward_id, code: '' })}><Plus size={15} /> Kamar</button>
        <button className="btn primary" onClick={() => setGen({ type: 'generate', ward_id: w.ward_id, prefix: '', room_from: 1, room_to: 4, beds_per_room: 2, bed_style: 'letter', class_code: w.class_code !== 'NONE' ? w.class_code : '', isolation: 'none', capabilities: ['oxygen'] })}><Wand2 size={15} /> Generator kamar & bed</button></>}>
      <div className={`nc-callout${w.verified_at ? '' : ' warn'}`}>{w.verified_at ? <><BadgeCheck size={16} /> Terverifikasi fisik oleh {w.verified_by_nama} · {fmtTime(w.verified_at)}</>
        : <><span>Belum diverifikasi fisik. Cocokkan kamar & bed dengan kondisi nyata bersama IPSRS & Kepala Ruang.</span>{canWrite && beds.length > 0 && <button className="btn sm" onClick={() => post({ type: 'ward', id: w.ward_id, verify: true }, 'PUT', 'Bangsal ditandai terverifikasi')}>Tandai terverifikasi</button>}</>}</div>
      {!w.rooms.length && <p className="muted">Belum ada kamar. Gunakan generator untuk membuat kamar & bed sekaligus.</p>}
      <div className="lm-rooms">{w.rooms.map(r => (
        <div key={r.room_id} className={`lm-room${r.is_active ? '' : ' off'}`}>
          <div className="lm-room-h"><b>Kamar {r.code}</b><span className="muted small">{r.class_code ? `Kelas ${r.class_code}` : ''}{r.isolation !== 'none' ? ` · ${ISO[r.isolation]}` : ''}</span>
            {canWrite && <><button className="icon-btn" aria-label={`Ubah kamar ${r.code}`} onClick={() => setForm({ ...r, type: 'room', id: r.room_id })}><Pencil size={14} /></button>
              <button className="btn sm" onClick={() => setForm({ type: 'bed', room_id: r.room_id, code: String.fromCharCode(65 + r.beds.length), capabilities: ['oxygen'] })}><Plus size={13} /> Bed</button></>}</div>
          <div className="lm-beds">{r.beds.map(b => (
            <button key={b.bed_id} disabled={!canWrite} className={`lm-bed ${STATUS[b.status]?.cls}${b.is_operational ? '' : ' off'}`} onClick={() => setForm({ ...b, type: 'bed', id: b.bed_id })}>
              <b>{b.label}</b><span>{STATUS[b.status]?.label}{b.is_operational ? '' : ' · nonaktif'}</span><small>{b.capabilities.map(c => CAP[c]?.label).join(', ')}</small></button>))}</div>
        </div>))}</div>

      {gen && <Modal title="Generator kamar & bed" onClose={() => setGen(null)} footer={<><button className="btn" onClick={() => setGen(null)}>Batal</button><button className="btn primary" onClick={() => post(gen)}>Buat {Math.max(0, gen.room_to - gen.room_from + 1)} kamar × {gen.beds_per_room} bed</button></>}>
        <div className="rg-form">
          <div className="rg-field"><label htmlFor="g-p">Awalan kode kamar</label><input id="g-p" value={gen.prefix} onChange={e => setGen({ ...gen, prefix: e.target.value })} placeholder="mis. ICU-0 (opsional)" /></div>
          <div className="rg-field"><label htmlFor="g-f">Nomor kamar dari</label><input id="g-f" type="number" value={gen.room_from} onChange={e => setGen({ ...gen, room_from: Number(e.target.value) })} /></div>
          <div className="rg-field"><label htmlFor="g-t">sampai</label><input id="g-t" type="number" value={gen.room_to} onChange={e => setGen({ ...gen, room_to: Number(e.target.value) })} /></div>
          <div className="rg-field"><label htmlFor="g-b">Bed per kamar</label><input id="g-b" type="number" min="1" max="12" value={gen.beds_per_room} onChange={e => setGen({ ...gen, beds_per_room: Number(e.target.value) })} /></div>
          <div className="rg-field"><label>Penamaan bed</label><div className="rg-seg"><button type="button" className={gen.bed_style === 'letter' ? 'on' : ''} onClick={() => setGen({ ...gen, bed_style: 'letter' })}>A, B, C</button><button type="button" className={gen.bed_style === 'number' ? 'on' : ''} onClick={() => setGen({ ...gen, bed_style: 'number' })}>1, 2, 3</button></div></div>
          <div className="rg-field"><label htmlFor="g-c">Kelas kamar</label><select id="g-c" value={gen.class_code} onChange={e => setGen({ ...gen, class_code: e.target.value })}><option value="">Ikut bangsal</option>{CLASSES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="g-i">Isolasi</label><select id="g-i" value={gen.isolation} onChange={e => setGen({ ...gen, isolation: e.target.value })}>{Object.entries(ISO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="rg-field wide"><label>Kemampuan alat setiap bed</label><div className="bm-choices">{Object.entries(CAP).map(([k, v]) => <button key={k} type="button" className={gen.capabilities.includes(k) ? 'on' : ''} onClick={() => setGen({ ...gen, capabilities: gen.capabilities.includes(k) ? gen.capabilities.filter(x => x !== k) : [...gen.capabilities, k] })}>{v.label}</button>)}</div></div>
        </div>
        <p className="muted small">Contoh: kamar {gen.prefix}{gen.room_from}–{gen.prefix}{gen.room_to}, bed {gen.prefix}{gen.room_from}-{gen.bed_style === 'number' ? '1' : 'A'}. Nomor kamar yang sudah ada dilewati.</p>
      </Modal>}
      {form && <EntityForm form={form} setForm={setForm} onSave={() => post(form, form.id ? 'PUT' : 'POST')} onClose={() => setForm(null)} />}
    </Panel>
  );
}
