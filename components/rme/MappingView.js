'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, UserMinus } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { TYPE, dmy } from './common';

/* Mapping pengguna–unit (FR-001, BR-01/02): masa berlaku, cakupan shift, histori (diakhiri, tidak dihapus) */
export default function MappingView() {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [term, setTerm] = useState('');
  const [form, setForm] = useState(null);
  const load = useCallback(() => api('/api/rme/mapping').then(setD).catch(e => setD({ error: e.message })), []);
  useEffect(() => { load(); }, [load]);
  const unitName = useMemo(() => Object.fromEntries((d?.units || []).map(u => [u.key, u])), [d]);
  if (!d) return <p className="muted">Memuat…</p>;
  if (d.error) return <p className="nc-callout warn">{d.error}</p>;
  const users = d.users.filter(u => !term || `${u.nama} ${u.username} ${u.group_name}`.toLowerCase().includes(term.toLowerCase()));
  const memOf = id => d.memberships.filter(m => m.user_id === id);
  const today = new Date().toISOString().slice(0, 10);
  const isActive = m => m.status === 'active' && (!m.valid_to || m.valid_to.slice(0, 10) >= today);
  async function save() {
    try { await api('/api/rme/mapping', 'POST', form); toast('Mapping disimpan'); setForm(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  async function endIt(m) {
    if (!confirm(`Akhiri mapping ${unitName[m.unit_key]?.name || m.unit_key}?`)) return;
    try { await api(`/api/rme/mapping/${m.membership_id}`, 'DELETE'); toast('Mapping diakhiri'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <div className="wl">
      <div className="rg-head"><div><h2>Mapping Unit Pengguna</h2><p className="muted">Unit yang tampil di Pilih Layanan = mapping aktif di sini ∪ Unit Kerja pada data pengguna. Mapping tidak otomatis membuka seluruh rekam medis.</p></div></div>
      <label className="wl-search" style={{ maxWidth: 420, marginBottom: 12 }}><Search size={16} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari pengguna / golongan…" aria-label="Cari pengguna" /></label>
      <div className="wl-list">
        <div className="wl-tr wl-th c-MAP"><span>Pengguna</span><span>Unit kerja (data user)</span><span>Mapping worklist</span><span /></div>
        {users.map(u => (
          <div key={u.id} className="wl-tr c-MAP static">
            <span data-label="Pengguna"><b>{u.nama}</b><small className="muted"> {u.group_name}</small></span>
            <span data-label="Unit kerja">{u.unit_kerja || <span className="muted">–</span>}</span>
            <span data-label="Mapping" className="wl-mapchips">{memOf(u.id).length ? memOf(u.id).map(m => (
              <span key={m.membership_id} className={`wl-mapchip ${TYPE[m.service_type]?.cls}${isActive(m) ? '' : ' off'}`} title={m.reason || ''}>
                {unitName[m.unit_key]?.name || m.unit_key} <small>{dmy(m.valid_from)}{m.valid_to ? ` – ${dmy(m.valid_to)}` : ''}{m.shift_scope ? ` • ${m.shift_scope}` : ''}</small>
                {isActive(m) && <button className="icon-btn" aria-label="Akhiri mapping" onClick={() => endIt(m)}><UserMinus size={13} /></button>}</span>)) : <span className="muted small">Belum ada</span>}</span>
            <span><button className="btn sm" onClick={() => setForm({ user_id: u.id, nama: u.nama, unit_key: '', valid_from: today, valid_to: '', shift_scope: '', reason: '' })}><Plus size={13} /> Unit</button></span>
          </div>))}
      </div>
      {form && <Modal title={`Tambah unit untuk ${form.nama}`} onClose={() => setForm(null)} footer={<><button className="btn" onClick={() => setForm(null)}>Batal</button><button className="btn primary" disabled={!form.unit_key} onClick={save}>Simpan</button></>}>
        <div className="rg-form">
          <div className="rg-field wide"><label htmlFor="mp-u">Unit</label><select id="mp-u" value={form.unit_key} onChange={e => setForm({ ...form, unit_key: e.target.value })}><option value="">Pilih unit…</option>
            {['IGD', 'RJ', 'RI'].map(t => <optgroup key={t} label={TYPE[t].label}>{d.units.filter(u => u.type === t).map(u => <option key={u.key} value={u.key}>{u.name}</option>)}</optgroup>)}</select></div>
          <div className="rg-field"><label htmlFor="mp-f">Berlaku mulai</label><input id="mp-f" type="date" value={form.valid_from} onChange={e => setForm({ ...form, valid_from: e.target.value })} /></div>
          <div className="rg-field"><label htmlFor="mp-t">Sampai (opsional)</label><input id="mp-t" type="date" value={form.valid_to} onChange={e => setForm({ ...form, valid_to: e.target.value })} /></div>
          <div className="rg-field"><label htmlFor="mp-s">Cakupan shift</label><select id="mp-s" value={form.shift_scope} onChange={e => setForm({ ...form, shift_scope: e.target.value })}><option value="">Semua shift</option><option>Pagi</option><option>Siang</option><option>Malam</option></select></div>
          <div className="rg-field wide"><label htmlFor="mp-r">Dasar penugasan</label><input id="mp-r" value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} placeholder="mis. SK penempatan, jadwal rotasi" /></div>
        </div></Modal>}
    </div>
  );
}
