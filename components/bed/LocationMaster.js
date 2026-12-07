'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { BadgeCheck, BedDouble, Building2, ChevronDown, ChevronRight, Cloud, CloudOff, Code2, DoorOpen, Layers, LayoutGrid, Pencil, Plus, Search, Trash2, Users, Wand2 } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { LEVEL, LEVELS, toLocation } from '@/lib/location-fhir';
import { Modal, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import { Panel } from '../nursing/common';
import { CAP, CARE, CLASSES, ISO, STATUS } from './common';

const CODE = 'master.mdi.location';
const clean = ({ floors, wards, rooms, beds, b, f, stat, ...rest }) => rest;
const ICON = { building: Building2, floor: Layers, ward: LayoutGrid, room: DoorOpen, bed: BedDouble };
const CodeTag = ({ c }) => c ? <span className="lm-code" title="Kode">{c}</span> : null;
const Phys = ({ k }) => <span className={`lx-phys lx-p-${k}`} title={`SATUSEHAT physicalType: ${LEVEL[k].code} (${LEVEL[k].display})`}>{LEVEL[k].code}</span>;
const SsChip = ({ id }) => id ? <span className="lx-ss ok" title={`ID Location SATUSEHAT: ${id}`}><Cloud size={12} aria-hidden="true" /> SATUSEHAT</span>
  : <span className="lx-ss" title="ID Location SATUSEHAT belum diisi"><CloudOff size={12} aria-hidden="true" /> Belum ada ID</span>;
const inpatient = w => !['igd', 'observation'].includes(w.care_type);
const OCC = ['available', 'reserved', 'occupied', 'cleaning', 'maintenance', 'closed'];
const bedStat = beds => { const s = Object.fromEntries(OCC.map(k => [k, 0])); beds.forEach(b => { if (b.is_operational) s[b.status] = (s[b.status] || 0) + 1; else s.closed += 1; }); return s; };

function OccBar({ beds }) {
  const s = bedStat(beds); const n = beds.length;
  if (!n) return <div className="lx-occ empty"><span>Belum ada bed</span></div>;
  return (
    <div className="lx-occ" role="img" aria-label={`${s.available} tersedia, ${s.occupied} terisi dari ${n} bed`}>
      <div className="lx-bar">{OCC.filter(k => s[k]).map(k => <i key={k} className={STATUS[k].cls} style={{ flexGrow: s[k] }} title={`${STATUS[k].label}: ${s[k]}`} />)}</div>
      <span><b className="t-ok">{s.available}</b> tersedia · <b>{s.occupied}</b> terisi{s.reserved ? ` · ${s.reserved} reservasi` : ''}</span>
    </div>
  );
}

/* Master lokasi sesuai aturan RS & SATUSEHAT: Gedung (bu) → Lantai (lvl) → Ruangan (wa) → Kamar (ro) → Bed (bd).
   Ruangan dikelola satu unit (managingOrganization) dan terhubung ke Bed Management. Inventaris wajib diverifikasi fisik (go-live gate). */
export default function LocationMaster({ embedded = false }) {
  const toast = useToast();
  const { write } = useCan(CODE);
  const [tree, setTree] = useState(null);
  const [meta, setMeta] = useState({});
  const [form, setForm] = useState(null);
  const [ward, setWard] = useState(null);
  const [onlyWards, setOnlyWards] = useState(true);
  const [qText, setQ] = useState(''); const [care, setCare] = useState('');
  const [open, setOpen] = useState({});
  const load = useCallback(() => api('/api/bed/master').then(setTree).catch(() => setTree([])), []);
  useEffect(() => { load(); api('/api/bed/master?meta=1', 'GET', undefined, { background: true }).then(setMeta).catch(() => {}); }, [load]);
  async function save(f = form) {
    try { const r = await api('/api/bed/master', f.id ? 'PUT' : 'POST', clean(f)); toast('Tersimpan', r.code ? `Kode ${r.code}` : ''); setForm(null); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  async function del(f) {
    try { const r = await api('/api/bed/master', 'DELETE', { type: f.type, id: f.id }); toast('Dihapus permanen', `${f.name || f.code || ''}${r.beds ? ` · ${r.wards} ruangan, ${r.rooms} kamar, ${r.beds} bed` : ''}`); setForm(null); load(); }
    catch (e) { toast('Tidak dapat dihapus', e.message, 'danger'); }
  }
  const stats = useMemo(() => {
    const t = tree || []; const fl = t.flatMap(b => b.floors); const wa = fl.flatMap(f => f.wards); const ro = wa.flatMap(w => w.rooms); const bd = ro.flatMap(r => r.beds);
    const all = [...t, ...fl, ...wa, ...ro, ...bd];
    return { building: t.length, floor: fl.length, ward: wa.length, room: ro.length, bed: bd.length, ss: all.filter(x => x.satusehat_id).length, total: all.length,
      noUnit: wa.filter(w => !w.unit_id && w.is_active).length, unverified: wa.filter(w => !w.verified_at && w.is_active).length };
  }, [tree]);
  if (!tree) return <p className="muted">Memuat…</p>;
  const term = qText.trim().toLowerCase();
  const matchW = (w, b, f) => (!care || w.care_type === care) && (!term || `${w.name} ${w.code} ${w.unit_nama || ''} ${b.name} ${b.code} ${f.name}`.toLowerCase().includes(term));
  const filtering = !!(term || care);
  const big = tree.length > 6;
  const shown = tree.map(b => ({ ...b, floors: b.floors.map(f => ({ ...f, wards: f.wards.filter(w => matchW(w, b, f)) }))
    .filter(f => (filtering || (big && onlyWards) ? f.wards.length : true)) }))
    .filter(b => (filtering ? b.floors.length || `${b.name} ${b.code}`.toLowerCase().includes(term) && !care : (big && onlyWards ? b.floors.length : true)));
  const isOpen = b => open[b.building_id] ?? (filtering || shown.length <= 3);
  const wardObj = ward && tree.flatMap(b => b.floors.flatMap(f => f.wards.map(w => ({ ...w, b, f })))).find(w => w.ward_id === ward);
  return (
    <div className="bm lx">
      <div className="rg-head">{embedded ? <p className="muted small lm-sub">Struktur lokasi mengikuti hierarki <b>Location SATUSEHAT</b>. Ruangan berisi kamar & bed yang dipakai Bed Management; inventaris wajib diverifikasi fisik oleh IPSRS & Kepala Ruang sebelum go-live.</p>
        : <div><h2>Lokasi & Ruangan</h2><p className="muted">Struktur lokasi mengikuti hierarki Location SATUSEHAT.</p></div>}
        <div className="row">{!embedded && <ReadOnlyBadge code={CODE} />}{write && <button className="btn primary" onClick={() => setForm({ type: 'building', code: '', name: '', _auto: true })}><Plus size={16} /> Gedung</button>}</div></div>

      <ol className="lx-chain" aria-label="Hierarki lokasi">
        {LEVELS.map((l, i) => { const I = ICON[l.key]; return (
          <li key={l.key} className={`lx-step lx-s-${l.key}`} title={l.hint}>
            <span className="lx-ic" aria-hidden="true"><I size={18} /></span>
            <span className="lx-st"><b>{l.label}</b><small>{stats[l.key].toLocaleString('id-ID')} · <code>{l.code}</code></small></span>
            {i < LEVELS.length - 1 && <ChevronRight className="lx-arrow" size={16} aria-hidden="true" />}
          </li>); })}
      </ol>
      <div className="lx-health">
        <span className={`lx-pill ${stats.total && stats.ss === stats.total ? 'ok' : ''}`}><Cloud size={14} aria-hidden="true" /> ID SATUSEHAT {stats.ss}/{stats.total} lokasi
          {meta.org_id ? <> · Org <code>{meta.org_id}</code></> : <> · Organization ID RS belum diset</>}</span>
        {stats.noUnit > 0 && <span className="lx-pill warn"><Users size={14} aria-hidden="true" /> {stats.noUnit} ruangan tanpa unit pengelola</span>}
        {stats.unverified > 0 && <span className="lx-pill warn"><BadgeCheck size={14} aria-hidden="true" /> {stats.unverified} ruangan belum diverifikasi fisik</span>}
        <Link className="lx-pill link" href="/bed/denah"><BedDouble size={14} aria-hidden="true" /> Buka Denah Bed</Link>
      </div>
      <div className="lx-tools">
        <div className="field kp-search"><Search size={18} aria-hidden="true" /><input value={qText} onChange={e => setQ(e.target.value)} placeholder="Cari gedung, ruangan, kode, atau unit…" aria-label="Cari lokasi" /></div>
        <select value={care} onChange={e => setCare(e.target.value)} aria-label="Jenis perawatan"><option value="">Semua jenis ruangan</option>{Object.entries(CARE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {big && !filtering && <label className="lm-only"><input type="checkbox" checked={onlyWards} onChange={e => setOnlyWards(e.target.checked)} /> Hanya gedung yang memiliki ruangan <span className="muted">({shown.length}/{tree.length})</span></label>}
      </div>

      {!tree.length && <section className="bm-empty"><Building2 size={40} aria-hidden="true" /><h3>Belum ada gedung</h3><p>Mulai dengan menambahkan gedung, lalu lantai dan ruangan. Gunakan <b>Generator kamar & bed</b> untuk mengisi kamar sekaligus.</p></section>}
      {tree.length > 0 && !shown.length && <p className="muted">Tidak ada lokasi yang cocok dengan pencarian.</p>}
      {shown.map(b => {
        const allW = b.floors.flatMap(f => f.wards); const beds = allW.flatMap(w => w.rooms.flatMap(r => r.beds)); const op = isOpen(b);
        return (
          <section key={b.building_id} className={`lx-bld${b.is_active ? '' : ' off'}`}>
            <header>
              <button className="lx-toggle" aria-expanded={op} onClick={() => setOpen(o => ({ ...o, [b.building_id]: !op }))}>
                {op ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
                <span className="lx-bic" aria-hidden="true"><Building2 size={20} /></span>
                <span className="lx-bt"><b>{b.name}</b><small><CodeTag c={b.code} /> <Phys k="building" /> {b.floors.length} lantai · {allW.length} ruangan · {beds.length} bed{!b.is_active && ' · nonaktif'}</small></span>
              </button>
              <div className="lx-bact"><SsChip id={b.satusehat_id} />
                {write && <><button className="icon-btn" aria-label={`Ubah gedung ${b.name}`} title="Ubah gedung" onClick={() => setForm({ ...b, type: 'building', id: b.building_id })}><Pencil size={15} /></button>
                  <button className="btn sm" onClick={() => setForm({ type: 'floor', building_id: b.building_id, level: (Math.max(0, ...b.floors.map(f => f.level)) + 1), name: '' })}><Plus size={14} /> Lantai</button></>}</div>
            </header>
            {op && <div className="lx-floors">
              {!b.floors.length && <p className="muted small">Belum ada lantai.</p>}
              {b.floors.map(f => (
                <div key={f.floor_id} className={`lx-floor${f.is_active ? '' : ' off'}`}>
                  <div className="lx-fh">
                    <span className="lx-lv" aria-hidden="true">Lt {f.level}</span>
                    <span className="lx-ft"><b>{f.name || `Lantai ${f.level}`}</b><small><Phys k="floor" /> {f.wards.length} ruangan{!f.is_active && ' · nonaktif'}</small></span>
                    <SsChip id={f.satusehat_id} />
                    {write && <span className="lx-fact"><button className="icon-btn" aria-label={`Ubah lantai ${f.level}`} title="Ubah lantai" onClick={() => setForm({ ...f, type: 'floor', id: f.floor_id })}><Pencil size={14} /></button>
                      <button className="btn sm" onClick={() => setForm({ type: 'ward', floor_id: f.floor_id, code: '', name: '', care_type: 'inpatient', class_code: 'III', gender_policy: 'mixed', _auto: true })}><Plus size={14} /> Ruangan</button></span>}
                  </div>
                  <div className="lx-wards">{f.wards.map(w => {
                    const wb = w.rooms.flatMap(r => r.beds);
                    return (
                      <article key={w.ward_id} className={`lx-ward care-${w.care_type}${w.is_active ? '' : ' off'}`}>
                        <button className="lx-wmain" onClick={() => setWard(w.ward_id)} aria-label={`Detail ruangan ${w.name}`}>
                          <span className="lx-wh"><b>{w.name}</b><CodeTag c={w.code} /></span>
                          <span className="lx-tags"><span className="lx-care">{CARE[w.care_type]}</span>{w.class_code !== 'NONE' && <span className="lx-cls">Kelas {w.class_code}</span>}<Phys k="ward" /></span>
                          <span className={`lx-unit${w.unit_id ? '' : ' miss'}`}><Users size={13} aria-hidden="true" /> {w.unit_nama || 'Unit pengelola belum diisi'}</span>
                          <span className="small"><b>{w.rooms.length}</b> kamar · <b>{wb.length}</b> bed</span>
                          <OccBar beds={wb} />
                          <span className="lx-wf">{w.verified_at ? <span className="nc-ok"><BadgeCheck size={13} /> terverifikasi</span> : <span className="nc-warn-t">belum diverifikasi fisik</span>}<SsChip id={w.satusehat_id} /></span>
                        </button>
                        <div className="lx-wact">
                          <Link className="btn sm" href={`/bed/denah?ward=${w.ward_id}`} title="Buka di Bed Management"><BedDouble size={14} /> Denah bed</Link>
                          {write && <button className="icon-btn" aria-label={`Ubah ruangan ${w.name}`} title="Ubah ruangan" onClick={() => setForm({ ...w, type: 'ward', id: w.ward_id })}><Pencil size={14} /></button>}
                        </div>
                      </article>);
                  })}{!f.wards.length && <span className="muted small">Belum ada ruangan.</span>}</div>
                </div>))}
            </div>}
          </section>);
      })}

      {form && <EntityForm form={form} setForm={setForm} onSave={() => save()} onDelete={() => del(form)} onClose={() => setForm(null)} />}
      {wardObj && <WardPanel w={wardObj} orgId={meta.org_id} canWrite={write} onClose={() => setWard(null)} onChanged={load} onEdit={() => setForm({ ...wardObj, type: 'ward', id: wardObj.ward_id })} />}
    </div>
  );
}

function EntityForm({ form, setForm, onSave, onDelete, onClose }) {
  const [sure, setSure] = useState(false);
  const set = p => setForm(f => ({ ...f, ...p }));
  const hasCode = ['building', 'ward', 'room', 'bed'].includes(form.type);
  const parent = { room: form.ward_id, bed: form.room_id, floor: form.building_id }[form.type];
  const seq = useRef(0);
  const [units, setUnits] = useState([]);
  useEffect(() => { if (form.type === 'ward') api('/api/units', 'GET', undefined, { background: true }).then(r => setUnits(r.filter(u => u.is_active || u.id === form.unit_id))).catch(() => {}); }, [form.type, form.unit_id]);
  // Kode otomatis: diisi dari server saat tambah (dan saat jenis ruangan berganti) selama belum diketik manual
  useEffect(() => {
    if (form.id || !form._auto || !hasCode) return;
    const n = ++seq.current;
    api(`/api/bed/master?next=${form.type}${parent ? `&parent=${parent}` : ''}${form.type === 'ward' ? `&care_type=${form.care_type}` : ''}`, 'GET', undefined, { background: true })
      .then(r => { if (n === seq.current) setForm(f => (f && f._auto ? { ...f, code: r.code } : f)); }).catch(() => {});
  }, [form.type, form.id, form._auto, form.care_type, parent, hasCode, setForm]);
  const L = LEVEL[form.type];
  return (
    <Modal title={`${form.id ? 'Ubah' : 'Tambah'} ${L.label.toLowerCase()}`} onClose={onClose} footer={<>{form.id && onDelete && <button className={`btn lx-del${sure ? ' on' : ''}`} onClick={() => (sure ? onDelete() : setSure(true))}><Trash2 size={15} /> {sure ? 'Ya, hapus permanen' : 'Hapus'}</button>}<button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={onSave}>Simpan</button></>}>
      <p className="lx-fhint"><Phys k={form.type} /> {L.hint}.</p>
      {sure && <p className="lx-delwarn" role="alert"><Trash2 size={15} aria-hidden="true" /> <span><b>Hapus permanen {L.label.toLowerCase()} ini beserta seluruh isinya</b> (lantai, ruangan, kamar, bed di bawahnya). Hanya untuk data uji/duplikat yang belum pernah dipakai pasien; bila sudah dipakai, sistem akan menolak — gunakan Nonaktif. Klik <b>Ya, hapus permanen</b> untuk melanjutkan.</span></p>}
      <div className="rg-form">
        {hasCode && <div className="rg-field"><label htmlFor="lm-c">Kode {!form.id && form._auto && <span className="lm-auto">otomatis</span>}</label>
          <input id="lm-c" value={form.code || ''} placeholder="Dibuat otomatis" onChange={e => set({ code: e.target.value.toUpperCase(), _auto: false })} />
          <small className="muted">{form.id ? 'Kode dapat diubah selama belum dipakai data lain.' : 'Terisi otomatis; boleh diganti sesuai penomoran RS.'} Dipakai sebagai identifier Location.</small></div>}
        {form.type === 'floor' && <div className="rg-field"><label htmlFor="lm-l">Nomor lantai</label><input id="lm-l" type="number" value={form.level ?? ''} onChange={e => set({ level: e.target.value })} /></div>}
        {form.type !== 'bed' && <div className="rg-field"><label htmlFor="lm-n">Nama{form.type === 'floor' || form.type === 'room' ? ' (opsional)' : ''}</label><input id="lm-n" value={form.name || ''} onChange={e => set({ name: e.target.value })}
          placeholder={{ building: 'mis. Gedung A', floor: `Lantai ${form.level ?? ''}`, ward: 'mis. Ruang Mawar', room: '' }[form.type]} /></div>}
        {form.type === 'bed' && <div className="rg-field"><label htmlFor="lm-lb">Label (opsional)</label><input id="lm-lb" value={form.label || ''} onChange={e => set({ label: e.target.value })} placeholder="Otomatis: <kamar>-<kode bed>" /></div>}
        {form.type === 'ward' && <>
          <div className="rg-field"><label htmlFor="lm-ct">Jenis ruangan</label><select id="lm-ct" value={form.care_type} onChange={e => set({ care_type: e.target.value })}>{Object.entries(CARE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="lm-u">Unit pengelola</label><select id="lm-u" value={form.unit_id || ''} onChange={e => set({ unit_id: e.target.value ? Number(e.target.value) : null })}><option value="">— Pilih unit —</option>{units.map(u => <option key={u.id} value={u.id}>{u.nama} ({u.kode})</option>)}</select>
            <small className="muted">Menjadi managingOrganization di SATUSEHAT dan unit worklist rawat inap.</small></div>
          <div className="rg-field"><label htmlFor="lm-cl">Kelas</label><select id="lm-cl" value={form.class_code} onChange={e => set({ class_code: e.target.value })}><option value="NONE">Tanpa kelas</option>{CLASSES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="lm-g">Kebijakan gender</label><select id="lm-g" value={form.gender_policy} onChange={e => set({ gender_policy: e.target.value })}><option value="mixed">Campur</option><option value="male">Laki-laki</option><option value="female">Perempuan</option></select></div>
          {form.care_type === 'igd' && <div className="rg-field"><label htmlFor="lm-z">Zona ESI (disahkan IGD/Komite Medik)</label><input id="lm-z" value={form.esi_zone || ''} onChange={e => set({ esi_zone: e.target.value })} placeholder="mis. Merah (ESI 1–2)" /></div>}
        </>}
        {form.type === 'room' && <>
          <div className="rg-field"><label htmlFor="lm-rc">Kelas kamar</label><select id="lm-rc" value={form.class_code || ''} onChange={e => set({ class_code: e.target.value || null })}><option value="">Ikut ruangan</option>{CLASSES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="lm-is">Isolasi</label><select id="lm-is" value={form.isolation || 'none'} onChange={e => set({ isolation: e.target.value, negative_pressure: e.target.value === 'airborne' })}>{Object.entries(ISO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        </>}
        {form.type === 'bed' && <div className="rg-field wide"><label>Kemampuan alat</label><div className="bm-choices">{Object.entries(CAP).map(([k, v]) => <button key={k} type="button" className={(form.capabilities || []).includes(k) ? 'on' : ''} onClick={() => set({ capabilities: (form.capabilities || []).includes(k) ? form.capabilities.filter(x => x !== k) : [...(form.capabilities || []), k] })}>{v.label}</button>)}</div></div>}
        <div className="rg-field wide"><label htmlFor="lm-ss">ID Location SATUSEHAT (opsional)</label><input id="lm-ss" value={form.satusehat_id || ''} onChange={e => set({ satusehat_id: e.target.value.trim() })} placeholder="Diisi setelah Location terdaftar di SATUSEHAT" />
          <small className="muted">UUID dari SATUSEHAT. Tingkat induk sebaiknya terdaftar lebih dulu (partOf).</small></div>
        {form.id && form.type !== 'bed' && <label className="rg-check wide"><input type="checkbox" checked={form.is_active !== false} onChange={e => set({ is_active: e.target.checked })} /> Aktif</label>}
        {form.type === 'bed' && form.id && <label className="rg-check wide"><input type="checkbox" checked={form.is_operational !== false} onChange={e => set({ is_operational: e.target.checked })} /> Operasional</label>}
      </div>
    </Modal>
  );
}

function WardPanel({ w, orgId, canWrite, onClose, onChanged, onEdit }) {
  const toast = useToast();
  const [gen, setGen] = useState(null);
  const [form, setForm] = useState(null);
  const [fhir, setFhir] = useState(false);
  async function post(body, method = 'POST', msg = 'Tersimpan') {
    try { const r = await api('/api/bed/master', method, clean(body)); toast(msg, r.rooms ? `${r.rooms} kamar · ${r.beds} bed` : ''); setGen(null); setForm(null); onChanged(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const beds = w.rooms.flatMap(r => r.beds);
  const nextRoom = Math.max(Math.max(0, w.f.level) * 100, ...w.rooms.map(r => Number(r.code)).filter(Number.isFinite)) + 1;
  const ip = inpatient(w);
  const chain = [[LEVEL.building.label, w.b], [LEVEL.floor.label, w.f], [LEVEL.ward.label, w]];
  const json = useMemo(() => fhir ? JSON.stringify(toLocation('ward', w, { orgId, managingOrg: w.org_satusehat_id, parentId: w.f.satusehat_id, description: `${CARE[w.care_type]}${w.class_code !== 'NONE' ? ` · Kelas ${w.class_code}` : ''}` }), null, 2) : '', [fhir, w, orgId]);
  return (
    <Panel wide onClose={onClose} title={w.name} sub={<span>{w.b.name} / Lantai {w.f.level} · {CARE[w.care_type]}{w.class_code !== 'NONE' ? ` · Kelas ${w.class_code}` : ''} · {w.rooms.length} kamar · {beds.length} bed</span>}
      footer={canWrite && <><button className="btn" onClick={onEdit}><Pencil size={15} /> Ubah ruangan</button>
        <button className="btn" onClick={() => setForm({ type: 'room', ward_id: w.ward_id, code: '', _auto: true })}><Plus size={15} /> Kamar</button>
        <button className="btn primary" onClick={() => setGen({ type: 'generate', ward_id: w.ward_id, prefix: '', room_from: nextRoom, room_to: nextRoom + 3, beds_per_room: 2, bed_style: 'letter', class_code: w.class_code !== 'NONE' ? w.class_code : '', isolation: 'none', capabilities: ['oxygen'] })}><Wand2 size={15} /> Generator kamar & bed</button></>}>
      <div className={`nc-callout${w.verified_at ? '' : ' warn'}`}>{w.verified_at ? <><BadgeCheck size={16} /> Terverifikasi fisik oleh {w.verified_by_nama} · {fmtTime(w.verified_at)}</>
        : <><span>Belum diverifikasi fisik. Cocokkan kamar & bed dengan kondisi nyata bersama IPSRS & Kepala Ruang.</span>{canWrite && beds.length > 0 && <button className="btn sm" onClick={() => post({ type: 'ward', id: w.ward_id, verify: true }, 'PUT', 'Ruangan ditandai terverifikasi')}>Tandai terverifikasi</button>}</>}</div>

      <section className="lx-ssbox">
        <header><b><Cloud size={15} aria-hidden="true" /> SATUSEHAT Location</b><button className="btn sm" onClick={() => setFhir(v => !v)}><Code2 size={14} /> {fhir ? 'Tutup' : 'Pratinjau'} FHIR</button></header>
        <ol className="lx-path">{chain.map(([lbl, n], i) => <li key={i}><Phys k={LEVELS[i].key} /><span><small>{lbl}</small><b>{n.name || `Lantai ${n.level}`}</b></span><SsChip id={n.satusehat_id} /></li>)}</ol>
        <dl className="lx-dl">
          <div><dt>Unit pengelola</dt><dd>{w.unit_nama ? <>{w.unit_nama} <span className="muted">({w.unit_kode})</span></> : <span className="nc-warn-t">Belum diisi</span>}</dd></div>
          <div><dt>managingOrganization</dt><dd>{w.org_satusehat_id ? <code>{w.org_satusehat_id}</code> : <span className="muted">Organization unit belum punya ID SATUSEHAT{orgId ? ' — sementara memakai ID RS' : ''}</span>}</dd></div>
          <div><dt>Kelas layanan kamar</dt><dd>{ip ? 'LocationServiceClass (rawat inap) dikirim per kamar' : 'Tidak berlaku (bukan rawat inap)'}</dd></div>
        </dl>
        {fhir && <pre className="lx-json" tabIndex={0} aria-label="Pratinjau FHIR Location">{json}</pre>}
      </section>

      <div className="lx-phead"><b>Kamar & bed</b><OccBar beds={beds} /><Link className="btn sm" href={`/bed/denah?ward=${w.ward_id}`}><BedDouble size={14} /> Buka di Bed Management</Link></div>
      {!w.rooms.length && <p className="muted">Belum ada kamar. Gunakan generator untuk membuat kamar & bed sekaligus.</p>}
      <div className="lm-rooms">{w.rooms.map(r => (
        <div key={r.room_id} className={`lm-room${r.is_active ? '' : ' off'}`}>
          <div className="lm-room-h"><Phys k="room" /><b>Kamar {r.code}</b>{r.name && <span className="small">{r.name}</span>}<span className="muted small">{(r.class_code || (w.class_code !== 'NONE' && w.class_code)) ? `Kelas ${r.class_code || w.class_code}` : ''}{r.isolation !== 'none' ? ` · ${ISO[r.isolation]}` : ''}</span>
            <SsChip id={r.satusehat_id} />
            {canWrite && <><button className="icon-btn" aria-label={`Ubah kamar ${r.code}`} title="Ubah kamar" onClick={() => setForm({ ...r, type: 'room', id: r.room_id })}><Pencil size={14} /></button>
              <button className="btn sm" onClick={() => setForm({ type: 'bed', room_id: r.room_id, code: '', _auto: true, capabilities: ['oxygen'] })}><Plus size={13} /> Bed</button></>}</div>
          <div className="lm-beds">{r.beds.map(b => (
            <button key={b.bed_id} disabled={!canWrite} className={`lm-bed ${STATUS[b.status]?.cls}${b.is_operational ? '' : ' off'}`} onClick={() => setForm({ ...b, type: 'bed', id: b.bed_id })}>
              <b>{b.label} <Pencil size={11} aria-hidden="true" /></b><span>{STATUS[b.status]?.label}{b.is_operational ? '' : ' · nonaktif'}</span><small>{b.capabilities.map(c => CAP[c]?.label).join(', ')}</small>
              {b.satusehat_id && <small className="t-ok">SATUSEHAT ✓</small>}</button>))}</div>
        </div>))}</div>

      {gen && <Modal title="Generator kamar & bed" onClose={() => setGen(null)} footer={<><button className="btn" onClick={() => setGen(null)}>Batal</button><button className="btn primary" onClick={() => post(gen)}>Buat {Math.max(0, gen.room_to - gen.room_from + 1)} kamar × {gen.beds_per_room} bed</button></>}>
        <div className="rg-form">
          <div className="rg-field"><label htmlFor="g-p">Awalan kode kamar</label><input id="g-p" value={gen.prefix} onChange={e => setGen({ ...gen, prefix: e.target.value })} placeholder="mis. ICU-0 (opsional)" /></div>
          <div className="rg-field"><label htmlFor="g-f">Nomor kamar dari</label><input id="g-f" type="number" value={gen.room_from} onChange={e => setGen({ ...gen, room_from: Number(e.target.value) })} /></div>
          <div className="rg-field"><label htmlFor="g-t">sampai</label><input id="g-t" type="number" value={gen.room_to} onChange={e => setGen({ ...gen, room_to: Number(e.target.value) })} /></div>
          <div className="rg-field"><label htmlFor="g-b">Bed per kamar</label><input id="g-b" type="number" min="1" max="12" value={gen.beds_per_room} onChange={e => setGen({ ...gen, beds_per_room: Number(e.target.value) })} /></div>
          <div className="rg-field"><label>Penamaan bed</label><div className="rg-seg"><button type="button" className={gen.bed_style === 'letter' ? 'on' : ''} onClick={() => setGen({ ...gen, bed_style: 'letter' })}>A, B, C</button><button type="button" className={gen.bed_style === 'number' ? 'on' : ''} onClick={() => setGen({ ...gen, bed_style: 'number' })}>1, 2, 3</button></div></div>
          <div className="rg-field"><label htmlFor="g-c">Kelas kamar</label><select id="g-c" value={gen.class_code} onChange={e => setGen({ ...gen, class_code: e.target.value })}><option value="">Ikut ruangan</option>{CLASSES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="g-i">Isolasi</label><select id="g-i" value={gen.isolation} onChange={e => setGen({ ...gen, isolation: e.target.value })}>{Object.entries(ISO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="rg-field wide"><label>Kemampuan alat setiap bed</label><div className="bm-choices">{Object.entries(CAP).map(([k, v]) => <button key={k} type="button" className={gen.capabilities.includes(k) ? 'on' : ''} onClick={() => setGen({ ...gen, capabilities: gen.capabilities.includes(k) ? gen.capabilities.filter(x => x !== k) : [...gen.capabilities, k] })}>{v.label}</button>)}</div></div>
        </div>
        <p className="muted small">Contoh: kamar {gen.prefix}{gen.room_from}–{gen.prefix}{gen.room_to}, bed {gen.prefix}{gen.room_from}-{gen.bed_style === 'number' ? '1' : 'A'}. Nomor kamar yang sudah ada dilewati.</p>
      </Modal>}
      {form && <EntityForm form={form} setForm={setForm} onSave={() => post(form, form.id ? 'PUT' : 'POST')} onDelete={() => post({ type: form.type, id: form.id }, 'DELETE', 'Dihapus permanen')} onClose={() => setForm(null)} />}
    </Panel>
  );
}
