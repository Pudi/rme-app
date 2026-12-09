'use client';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, Search, ShieldAlert, X } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { URGENCY, REQ_STATUS, CASE_STATUS, PROC_STATUS, LATERALITY, DESTINATION, SOURCE, ANESTHESIA } from '@/lib/orms-const';

/* ORMS — elemen UI bersama (prefix CSS: or-) */
export const fmt = t => (t ? new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-');
export const hm = t => (t ? new Date(t).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) : '--:--');
export const dmy = t => (t ? new Date(t).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }) : '-');
export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
export const localInput = t => { const d = new Date(new Date(t).toLocaleString('en-US', { timeZone: 'Asia/Jakarta' })); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
export const nowInput = () => localInput(new Date());
export const mins = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000));

const P = (map, v) => { const [t, k] = map[v] || [v || '—', 'mute']; return <span className={`dc-pill ${k}`}>{t}</span>; };
export const ReqPill = ({ s }) => P(REQ_STATUS, s);
export const CasePill = ({ s }) => P(CASE_STATUS, s);
export const ProcPill = ({ s }) => P(PROC_STATUS, s);
export const UrgPill = ({ u, short }) => { const x = URGENCY[u] || URGENCY.ELECTIVE; return <span className={`or-urg ${u?.toLowerCase()}`}>{u === 'EMERGENCY' && <AlertTriangle size={12} aria-hidden="true" />}{short ? x.short : x.label}</span>; };
export const SrcPill = ({ s }) => <span className={`or-src ${s?.toLowerCase()}`}>{s}</span>;
export const Lat = ({ v }) => (v && v !== 'NA' ? <span className={`or-lat ${v.toLowerCase()}`} title="Lateralitas">{LATERALITY[v]}</span> : null);
export { URGENCY, LATERALITY, DESTINATION, SOURCE, ANESTHESIA };

/* Pilih dokter (operator / anestesi) dari master pengguna aktif */
export function DoctorPick({ value, label, onChange, placeholder = 'Cari nama dokter…', kind = 'doctor', prefer = '' }) {
  const [term, setTerm] = useState('');
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!open) return; const t = setTimeout(() => api(`/api/orms?view=doctors&kind=${kind}&prefer=${prefer}&q=${encodeURIComponent(term)}`, 'GET', undefined, { background: true }).then(r => setRows(r.rows || [])).catch(() => setRows([])), 220); return () => clearTimeout(t); }, [term, open, kind, prefer]);
  if (value && label) return <div className="or-pick-v"><span>{label}</span><button type="button" className="icon-btn" aria-label="Hapus pilihan" onClick={() => onChange(null, '')}><X size={15} /></button></div>;
  return (
    <div className="or-pick">
      <Search size={15} aria-hidden="true" />
      <input value={term} placeholder={placeholder} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 180)} onChange={e => setTerm(e.target.value)} />
      {open && rows.length > 0 && <div className="or-pick-list" role="listbox">{rows.map(r => <button type="button" role="option" aria-selected="false" key={r.id} onMouseDown={e => e.preventDefault()} onClick={() => { onChange(r.id, r.nama); setTerm(''); setOpen(false); }}>
        <b>{r.nama}</b><small>{r.group_name}</small></button>)}</div>}
    </div>
  );
}

/* Kolom teks + saran kode ICD otomatis saat mengetik (tanpa tombol Cari) */
export function CodeSearch({ system, text, code, onText, onPick, placeholder, label }) {
  const [term, setTerm] = useState(''); const [hits, setHits] = useState([]);
  useEffect(() => {
    if (term.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => api(`/api/cws/${system === 'ICD9' ? 'icd9' : 'icd'}?q=${encodeURIComponent(term.trim())}`, 'GET', undefined, { background: true })
      .then(r => setHits((Array.isArray(r) ? r : r?.rows || []).slice(0, 8))).catch(() => setHits([])), 250);
    return () => clearTimeout(t);
  }, [term, system]);
  return <div className="or-cs">
    <Search size={15} aria-hidden="true" />
    <input value={text} placeholder={placeholder} aria-label={label} autoComplete="off" onChange={e => { onText(e.target.value); setTerm(e.target.value); }} onBlur={() => setTimeout(() => setHits([]), 180)} />
    {code && <span className="or-chip">{system === 'ICD9' ? 'ICD-9' : 'ICD-10'} {code}</span>}
    {hits.length > 0 && <div className="or-pick-list" role="listbox">{hits.map((h, i) => <button type="button" role="option" aria-selected="false" key={h.code + i} onMouseDown={e => e.preventDefault()} onClick={() => { onPick(h); setHits([]); setTerm(''); }}><b>{h.code}</b><small>{h.display}</small></button>)}</div>}
  </div>;
}

/* Petugas tim operasi: dipilih dari user perawat/bidan terdaftar; peran menentukan golongan yang diprioritaskan */
const preferOf = role => (/anest/i.test(role || '') ? 'PERAWAT_ANESTESI' : /bidan/i.test(role || '') ? 'BIDAN' : 'PERAWAT_BEDAH');

export function ConflictList({ list }) {
  if (!list?.length) return null;
  return <ul className="or-conf">{list.map((c, i) => <li key={i} className={c.level}>{c.level === 'block' ? <ShieldAlert size={15} aria-hidden="true" /> : <AlertTriangle size={15} aria-hidden="true" />}<span>{c.text}</span></li>)}</ul>;
}

/* Modal penjadwalan / ubah jadwal — conflict check langsung saat input berubah */
export function ScheduleModal({ request, kase, rooms, preset = {}, canOverride, onClose, onDone }) {
  const toast = useToast();
  const procs = request?.procedures || kase?.procedures || [];
  const est = kase ? mins(kase.scheduled_start, kase.scheduled_end) : request?.est_minutes || 60;
  const [f, setF] = useState(() => ({
    room: preset.room || kase?.room_code || rooms.find(r => r.kind === 'OR' && r.status === 'ACTIVE' && (request?.urgency !== 'EMERGENCY' || r.emergency_ready))?.code || '',
    start: preset.start || (kase ? localInput(kase.scheduled_start) : request?.target_date ? `${request.target_date}T08:00` : nowInput()),
    minutes: est, anes: kase?.anesthesiologist_id || null, anesName: kase?.anesthesiologist_name || '',
    ops: procs.map(p => ({ id: p.operator_id || request?.operator_id || null, name: p.operator_name || (p.operator_id && p.operator_id === request?.operator_id ? request.operator_name : '') || '' })),
    destination: kase?.destination || (request?.needs?.icu ? 'ICU' : request?.source === 'RWI' ? 'RWI' : request?.pathway === 'ODC' ? 'ODC' : 'PACU'),
    team: kase?.team || [{ role: 'Perawat instrumen', name: '' }, { role: 'Perawat sirkuler', name: '' }, { role: 'Penata anestesi', name: '' }],
    reason: '', override: false, override_reason: '',
  }));
  const [conf, setConf] = useState([]);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const payload = useMemo(() => ({ room: f.room, start: f.start, minutes: f.minutes, anesthesiologist_id: f.anes, operators: f.ops.map(o => o.id), case_id: kase?.case_id }), [f.room, f.start, f.minutes, f.anes, f.ops, kase?.case_id]);
  useEffect(() => { if (!f.room || !f.start) return; const t = setTimeout(() => api('/api/orms', 'POST', { action: 'check', ...payload }, { background: true }).then(r => setConf(r.conflicts || [])).catch(() => {}), 350); return () => clearTimeout(t); }, [payload, f.room, f.start]);
  const blocks = conf.filter(c => c.level === 'block');
  async function save() {
    setBusy(true);
    try {
      const body = kase ? { action: 'reschedule', case_id: kase.case_id, version: kase.version, room: f.room, start: f.start, minutes: f.minutes, anesthesiologist_id: f.anes, reason: f.reason }
        : { action: 'schedule', request_id: request.request_id, ...payload, destination: f.destination, team: f.team.filter(t => t.name.trim()) };
      if (conf.length) Object.assign(body, { override: true, override_reason: f.override_reason });
      const r = await api('/api/orms', 'POST', body);
      toast(kase ? 'Jadwal diperbarui' : 'Operasi dijadwalkan', r.number ? `${r.number} · ${f.room} ${f.start.slice(11)}` : '', 'ok');
      onDone?.(r);
    } catch (e) { if (e.data?.conflicts) setConf(e.data.conflicts); toast('Belum dapat disimpan', e.message, 'warn'); }
    finally { setBusy(false); }
  }
  const okToSave = f.room && f.start && (!kase || f.reason.trim().length >= 5) && (!blocks.length || (canOverride && f.override_reason.trim().length >= 10)) && (!conf.length || blocks.length || f.override);
  return (
    <Modal wide title={<span className="or-mt"><CalendarClock size={18} aria-hidden="true" /> {kase ? `Ubah jadwal ${kase.number}` : 'Jadwalkan operasi'}</span>} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !okToSave} onClick={save}>{busy ? 'Menyimpan…' : blocks.length ? 'Override & simpan' : 'Simpan jadwal'}</button></>}>
      {request && <div className="or-sched-head"><UrgPill u={request.urgency} /><SrcPill s={request.source} /><b>{request.patient_name}</b><small>{request.number} · {procs.map(p => p.name).join(' + ')}</small></div>}
      <div className="or-grid">
        <label>Kamar operasi<select value={f.room} onChange={e => set('room', e.target.value)}>
          <option value="">— pilih —</option>{[...new Set(rooms.filter(r => r.kind === 'OR').map(r => r.facility_name || 'Lainnya'))].map(g => <optgroup key={g} label={g}>{rooms.filter(r => r.kind === 'OR' && (r.facility_name || 'Lainnya') === g).map(r => <option key={r.code} value={r.code} disabled={r.status === 'INACTIVE'}>{r.code} · {r.name}{r.status !== 'ACTIVE' ? ` (${r.status === 'MAINTENANCE' ? 'maintenance' : 'nonaktif'})` : ''}</option>)}</optgroup>)}</select></label>
        <label>Mulai<input type="datetime-local" step="900" value={f.start} onChange={e => set('start', e.target.value)} /></label>
        <label>Durasi (menit)<input type="number" min="15" step="15" value={f.minutes} onChange={e => set('minutes', Number(e.target.value) || 0)} /></label>
        {!kase && <label>Tujuan pascaoperasi<select value={f.destination} onChange={e => set('destination', e.target.value)}>{Object.entries(DESTINATION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
      </div>
      <label>Dokter anestesi</label>
      <DoctorPick value={f.anes} label={f.anesName} onChange={(id, n) => setF(x => ({ ...x, anes: id, anesName: n }))} placeholder="Cari dokter anestesi…" />
      {!kase && procs.length > 0 && <><label>Operator per prosedur</label>
        <div className="or-oplist">{procs.map((p, i) => <div key={i} className="or-op"><span className="or-op-n"><b>{i + 1}</b>{p.name} <Lat v={p.laterality} /></span>
          <DoctorPick value={f.ops[i]?.id} label={f.ops[i]?.name} onChange={(id, n) => setF(x => ({ ...x, ops: x.ops.map((o, j) => (j === i ? { id, name: n } : o)) }))} placeholder="Cari operator…" /></div>)}</div></>}
      {!kase && <><label>Tim kamar operasi</label>
        <div className="or-team">{f.team.map((t, i) => <div key={i} className="or-team-r"><input value={t.role} aria-label="Peran" onChange={e => set('team', f.team.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))} />
          <DoctorPick kind="nurse" prefer={preferOf(t.role)} value={t.user_id || (t.name ? -1 : null)} label={t.name} placeholder={`Cari ${t.role.toLowerCase() || 'petugas'}…`}
            onChange={(id, n) => set('team', f.team.map((x, j) => (j === i ? { ...x, user_id: id, name: n } : x)))} />
          {f.team.length > 1 && <button type="button" className="icon-btn" aria-label={`Hapus ${t.role}`} onClick={() => set('team', f.team.filter((_, j) => j !== i))}><X size={15} /></button>}</div>)}
          <button type="button" className="btn sm" onClick={() => set('team', [...f.team, { role: 'Asisten', name: '' }])}>+ Anggota tim</button></div></>}
      {kase && <label>Alasan perubahan jadwal<input value={f.reason} onChange={e => set('reason', e.target.value)} placeholder="mis. pasien belum puasa, alat belum steril, permintaan operator" /></label>}
      <div className="or-check-h">{conf.length ? <b>Hasil pemeriksaan jadwal</b> : f.room && f.start ? <span className="or-ok-line">✓ Tidak ada konflik kamar, operator, maupun anestesi.</span> : null}</div>
      <ConflictList list={conf} />
      {conf.length > 0 && !blocks.length && <label className="or-tick"><input type="checkbox" checked={f.override} onChange={e => set('override', e.target.checked)} /> Saya memahami peringatan di atas dan tetap menjadwalkan</label>}
      {blocks.length > 0 && (canOverride
        ? <label>Alasan override (Kepala IBS)<input value={f.override_reason} onChange={e => set('override_reason', e.target.value)} placeholder="Min. 10 karakter — tercatat di audit & notifikasi" /></label>
        : <p className="or-note bad">Konflik harus diselesaikan (ubah kamar/jam/operator) atau diminta override oleh Kepala IBS.</p>)}
    </Modal>
  );
}
