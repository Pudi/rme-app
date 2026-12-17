'use client';
import { useMemo, useState } from 'react';
import { Building2, ExternalLink, Layers, MapPin, Search, UserCog, Stethoscope } from 'lucide-react';

/* Lokasi unit alat (v0.100.0): ruangan dari Register Ruangan (gedung › lantai › ruangan) + unit layanan + detail bebas.
   Ruangan terdaftar otomatis membawa unit layanannya; teks "lokasi detail" tetap untuk posisi spesifik (bed, troli, rak). */
const floorLabel = (name, level) => name || (level != null ? `Lantai ${level}` : '');
/* Ringkasan satu baris untuk tabel & judul: baris utama + baris pendukung */
export function locParts(r) {
  const unit = r.unit_name || r.space_unit_name || '';
  const place = [r.building_name, floorLabel(r.floor_name, r.floor_level)].filter(Boolean).join(' › ');
  if (r.space_name) return { main: r.space_name, sub: [place, unit, r.location].filter(Boolean).join(' · ') };
  return { main: unit || r.location || '', sub: unit && r.location ? r.location : '' };
}
export const locPath = r => [r.building_name, floorLabel(r.floor_name, r.floor_level), r.space_name].filter(Boolean).join(' › ');

export default function LocationTab({ ed, setMany, set, units, spaces, canWrite }) {
  const [filter, setFilter] = useState('');
  const sp = spaces?.find(s => s.space_id === ed.space_id) || null;
  const unit = units.find(u => String(u.id) === String(ed.unit_id)) || null;
  const groups = useMemo(() => {
    const t = filter.trim().toLowerCase(); const g = new Map();
    for (const s of spaces || []) {
      if (t && !`${s.code} ${s.name} ${s.building_name} ${s.floor_name || ''} ${s.unit_name || ''}`.toLowerCase().includes(t) && s.space_id !== ed.space_id) continue;
      const k = `${s.building_name} · ${floorLabel(s.floor_name, s.floor_level)}`;
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(s);
    }
    return [...g.entries()];
  }, [spaces, filter, ed.space_id]);
  const pick = e => { const s = spaces.find(x => x.space_id === e.target.value); setMany({ space_id: e.target.value || null, ...(s?.unit_id ? { unit_id: s.unit_id } : {}) }); };
  const empty = spaces && !spaces.length;
  const rows = [
    [Building2, 'Gedung', sp ? `${sp.building_name} (${sp.building_code})` : null],
    [Layers, 'Lantai', sp ? floorLabel(sp.floor_name, sp.floor_level) : null],
    [MapPin, 'Ruangan', sp ? `${sp.name} · ${sp.code}` : null],
    [UserCog, 'Penanggung jawab ruangan', sp?.pj_title || null],
    [Stethoscope, 'Unit layanan', unit ? `${unit.instalasi ? `${unit.instalasi} / ` : ''}${unit.nama}` : null],
  ];
  return <div className="ul">
    {empty && <p className="nc-callout warn small"><MapPin size={15} /><span>Register ruangan belum diisi, jadi gedung dan lantai belum bisa dipilih. Impor di <a href="/master/lokasi" target="_blank" rel="noreferrer">Master › Lokasi & Ruangan <ExternalLink size={11} /></a>. Sementara itu pilih <b>Unit layanan</b> dan tulis <b>Lokasi detail</b>.</span></p>}
    <fieldset disabled={!canWrite} className="ul-form">
      {!empty && <div className="ul-pick">
        <label className="span2">Ruangan (Register Ruangan)
          {(spaces?.length || 0) > 25 && <span className="search-box ul-find"><Search size={14} /><input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Ketik untuk menyaring: nama, kode, gedung…" aria-label="Saring ruangan" /></span>}
          <select value={ed.space_id || ''} onChange={pick}>
            <option value="">{spaces ? '— belum dipilih —' : 'Memuat…'}</option>
            {groups.map(([g, list]) => <optgroup key={g} label={g}>{list.map(s => <option key={s.space_id} value={s.space_id}>{s.name} · {s.code}</option>)}</optgroup>)}
          </select>
          {filter && !groups.length && <small className="muted">Tidak ada ruangan yang cocok.</small>}
        </label>
      </div>}
      <div className="form-grid">
        <label>Unit layanan<select value={ed.unit_id || ''} onChange={set('unit_id')}><option value="">—</option>{units.map(u => <option key={u.id} value={u.id}>{u.instalasi ? `${u.instalasi} / ` : ''}{u.nama}</option>)}</select>
          {sp?.unit_id && String(sp.unit_id) !== String(ed.unit_id) && <small className="muted">Unit ruangan ini: {sp.unit_name}.</small>}</label>
        <label>Lokasi detail<input value={ed.location ?? ''} onChange={set('location')} maxLength={160} placeholder="mis. Bed 3, troli emergency, rak B" /></label>
      </div>
    </fieldset>
    <div className={`ul-card${sp || unit || ed.location ? '' : ' off'}`} aria-live="polite">
      <b className="ul-card-h"><MapPin size={15} /> Informasi lokasi</b>
      {sp || unit || ed.location ? <dl>
        {rows.map(([I, k, v]) => <div key={k} className={v ? '' : 'na'}><dt><I size={14} aria-hidden="true" /> {k}</dt><dd>{v || '–'}</dd></div>)}
        {ed.location && <div><dt><MapPin size={14} aria-hidden="true" /> Lokasi detail</dt><dd>{ed.location}</dd></div>}
      </dl> : <p className="muted small">Pilih ruangan atau unit layanan untuk menampilkan gedung, lantai, dan penanggung jawab. Informasi ini ikut terkirim sebagai lokasi pada resource Device SATUSEHAT.</p>}
    </div>
  </div>;
}
