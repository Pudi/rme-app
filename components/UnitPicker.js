'use client';
import { useMemo, useState } from 'react';
import { Building2, ClipboardList, Search, Send, Star, Trash2, MonitorCheck } from 'lucide-react';
import { matchUnits } from '@/lib/unit-match';

/* Daftar ganda penempatan unit: kiri tersedia (tambah), kanan terpakai (hapus), satu pencarian untuk keduanya. */
export default function UnitPicker({ options, selected, onChange }) {
  const [term, setTerm] = useState('');
  const t = term.trim().toLowerCase();
  const match = o => !t || `${o.title} ${o.sub} ${o.group} ${o.hint || ''}`.toLowerCase().includes(t);
  const byKey = useMemo(() => new Map(options.map(o => [o.key, o])), [options]);
  const used = selected.map(k => byKey.get(k)).filter(Boolean);
  const free = options.filter(o => !selected.includes(o.key));
  const firstUnit = used.find(o => o.kind === 'unit')?.key;
  const Item = ({ o, add }) => (
    <li className="up-item">
      <span className="up-ic" aria-hidden="true">{o.kind === 'unit' ? <Building2 size={15} /> : <ClipboardList size={15} />}</span>
      <div className="up-t"><b>{o.title}</b><small>{o.sub}{o.kind === 'unit' && o.group.startsWith('Unit Kerja') ? ` · ${o.group.replace('Unit Kerja · ', '')}` : ''}</small></div>
      {!add && o.key === firstUnit && <span className="up-primary" title="Unit kerja utama (pertama dipilih)"><Star size={12} /> Utama</span>}
      {add ? <button type="button" className="up-btn add" onClick={() => onChange([...selected, o.key])} aria-label={`Tambahkan ${o.title} ${o.sub}`}><Send size={15} /></button>
        : <button type="button" className="up-btn del" onClick={() => onChange(selected.filter(k => k !== o.key))} aria-label={`Lepaskan ${o.title} ${o.sub}`}><Trash2 size={15} /></button>}
    </li>);
  const Panel = ({ title, list, add, cls }) => {
    const shown = list.filter(match);
    return (
      <section className={`up-panel ${cls}`}>
        <header><span className="up-h-ic"><Building2 size={16} /></span><b>{title}</b><span className="up-count">{list.length}</span></header>
        <ul>{shown.map(o => <Item key={o.key} o={o} add={add} />)}
          {!shown.length && <li className="up-empty">{list.length ? 'Tidak ada yang cocok dengan pencarian.' : add ? 'Semua unit sudah dipakai.' : 'Belum ada unit. Tambahkan dari daftar kiri.'}</li>}</ul>
      </section>);
  };
  return (
    <div className="up">
      <label className="up-search"><Search size={16} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari unit…" aria-label="Cari unit" /></label>
      <div className="up-cols">
        <Panel title="Unit Tersedia" list={free} add cls="avail" />
        <Panel title="Unit Terpakai" list={used} cls="used" />
      </div>
      <p className="muted small"><Building2 size={12} /> Unit kerja → atribut hak akses (ABAC) · <ClipboardList size={12} /> Poli/bangsal/IGD → unit worklist Rekam Medis (Pilih Layanan).</p>
      <ServicePreview options={options} used={used} />
    </div>
  );
}

/* Pratinjau: unit yang akan tampil di menu Pilih Layanan (aturan sama dengan server, lib/unit-match.js) */
const VIA = { mapping: 'dipilih langsung', unit_kerja: 'dari unit kerja', umum: 'kode unit umum' };
function ServicePreview({ options, used }) {
  const all = useMemo(() => options.filter(o => o.kind === 'care' && o.unit).map(o => o.unit), [options]);
  const res = matchUnits(all, used.filter(o => o.kind === 'unit'), used.filter(o => o.kind === 'care').map(o => o.unit?.key));
  const generic = res.some(u => u.via === 'umum');
  return (
    <div className="up-prev">
      <b><MonitorCheck size={15} /> Tampil di Pilih Layanan ({res.length})</b>
      {res.length ? <ul>{res.map(u => <li key={u.key} title={u.from ? `${VIA[u.via]}: ${u.from}` : VIA[u.via]}><span className={`up-tag ${u.type.toLowerCase()}`}>{u.type}</span>{u.name}<small>{u.from ? `${VIA[u.via]}: ${u.from}` : VIA[u.via]}</small></li>)}</ul>
        : <p className="muted small">Belum ada. User tidak dapat membuka worklist/EHR kecuali ditambahkan ke tim asuhan pasien. Tambahkan poli/bangsal/IGD (ikon <ClipboardList size={12} />) atau unit kerja yang namanya sama dengan bangsal/poli.</p>}
      {generic && <p className="small warn-t">Kode unit umum membuka <b>semua</b> bangsal/poli sejenis. Pilih bangsal/poli spesifik agar sesuai penempatan.</p>}
    </div>
  );
}
