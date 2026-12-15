'use client';
import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, ClipboardList, Droplets, Siren, Utensils } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { PRIORITY, MOD_TYPES, DAYS_SHORT, addDays, dowOf } from '@/lib/ris-logic';
import { T, DAYLONG, dur, typeLabel, todayWib } from './util';

/* Penjadwalan pemeriksaan radiologi: pilih order → modalitas → tanggal → slot (atau antrian langsung untuk modalitas tanpa slot).
   Mode: (a) dari tab "Belum dijadwalkan" (order sudah dipilih), (b) dari slot kosong di grid (modalitas & jam sudah dipilih, pilih order),
   (c) jadwal ulang (appt). Konflik slot ditolak server (RIS-CONFLICT) — daftar slot dimuat ulang otomatis. */
export default function RisBook({ unscheduled = [], mods = [], pick = null, appt = null, onClose, onDone }) {
  const toast = useToast();
  const [sel, setSel] = useState(pick?.order ? { order_id: pick.order.id, mod_type: pick.order.mod_type } : appt ? { order_id: appt.order_id, mod_type: appt.mod_type } : null);
  const [info, setInfo] = useState(null);
  const [modId, setModId] = useState(pick?.modality?.id || appt?.modality_id || '');
  const [date, setDate] = useState(pick?.start ? new Date(new Date(pick.start).getTime() + 7 * 3600e3).toISOString().slice(0, 10) : appt ? appt.queue_date : todayWib());
  const [slots, setSlots] = useState(null);
  const [start, setStart] = useState(pick?.start || '');
  const [contrast, setContrast] = useState(appt?.contrast || false);
  const [sedation, setSedation] = useState(appt?.sedation || false);
  const [note, setNote] = useState(appt?.note || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const g = info?.groups.find(x => x.mod_type === sel?.mod_type);
  const needsContrast = ['MR', 'CT', 'RF', 'XA'].includes(sel?.mod_type) && (g?.contrast === 'required' || (g?.contrast !== 'none' && contrast));
  const active = useMemo(() => mods.filter(m => m.status === 'active' && m.mod_type === sel?.mod_type), [mods, sel]);
  const eligible = useMemo(() => active.filter(m => !needsContrast || m.contrast_capable), [active, needsContrast]);
  const mod = mods.find(m => m.id === modId);
  const prio = info?.order.priority || 'routine';

  useEffect(() => { if (!sel) return; setInfo(null); api(`/api/ris/order/${sel.order_id}`).then(setInfo).catch(e => setErr(e.message)); }, [sel?.order_id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (sel && !modId && eligible.length === 1) setModId(eligible[0].id); }, [sel, eligible, modId]);
  useEffect(() => { if (modId && !eligible.some(m => m.id === modId)) { setModId(''); setStart(''); } }, [eligible]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadSlots = () => {
    if (!mod || mod.mode === 'QUEUE' || !g) return;
    setSlots(null);
    api(`/api/ris/slots?modality=${mod.id}&date=${date}&days=1&duration=${g.duration_min}&priority=${prio}`).then(r => setSlots(r.days[0])).catch(e => setErr(e.message));
  };
  useEffect(loadSlots, [modId, date, g?.duration_min, prio]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (walkIn = false) => {
    setBusy(true); setErr('');
    try {
      const body = { order_id: sel.order_id, mod_type: sel.mod_type, modality_id: modId, contrast, sedation, note, duration_min: g.duration_min, ...(walkIn ? {} : { start }) };
      const r = appt ? await api(`/api/ris/appt/${appt.id}`, 'POST', { action: 'reschedule', ...body }) : await api('/api/ris/appt', 'POST', body);
      toast(appt ? 'Jadwal diubah' : 'Terjadwal', `${r.queue_label}${r.overbooked ? ' · CITO disisipkan (overbook)' : ''}${walkIn ? ' · masuk antrian hari ini' : ''}${r.screening_reset ? ' · skrining perlu diulang (modalitas/kontras berubah)' : ''}`);
      onDone(r);
    } catch (e) { setErr(e.message); if (e.code === 'RIS-CONFLICT' || /terisi/.test(e.message)) { setStart(''); loadSlots(); } } finally { setBusy(false); }
  };
  const days = [...Array(7)].map((_, i) => addDays(todayWib(), i));
  const canSubmit = sel && g && modId && !busy && (mod?.mode === 'QUEUE' || start);

  return (
    <Modal wide title={<span className="pj-title"><span>{appt ? 'Jadwal ulang' : 'Jadwalkan'}</span>{info ? info.order.full_name : 'pemeriksaan radiologi'}</span>} onClose={onClose}
      footer={sel ? <><button className="btn" onClick={onClose}>Batal</button>
        {mod?.mode === 'QUEUE' && <button className="btn primary" disabled={!canSubmit} onClick={() => submit(true)}><ClipboardList size={15} /> Masukkan ke antrian</button>}
        {mod?.mode !== 'QUEUE' && <button className="btn primary" disabled={!canSubmit} onClick={() => submit(false)}><CalendarClock size={15} /> {appt ? 'Simpan jadwal baru' : 'Jadwalkan'}</button>}</> : undefined}>
      {!sel && <div className="ris-pick">
        <p className="muted small">Pilih pasien yang akan dijadwalkan{pick?.modality ? ` pada ${pick.modality.name} pukul ${T(pick.start)}` : ''}. Hanya pemeriksaan jenis {typeLabel(pick?.modality?.mod_type)} yang tampil.</p>
        {unscheduled.filter(u => !pick?.modality || u.mod_type === pick.modality.mod_type).map(u => <button key={`${u.id}${u.mod_type}`} className="ris-opt" onClick={() => setSel({ order_id: u.id, mod_type: u.mod_type })}>
          <span className={`pill-mini ${u.priority === 'stat' ? 'bad' : u.priority === 'urgent' ? 'warn' : ''}`}>{PRIORITY[u.priority]}</span>
          <span className="ris-opt-m"><b>{u.full_name}</b><small>{u.mrn || '-'} · {u.items.map(i => i.name).join(', ')}</small></span><small className="muted">{dur(u.duration_min)}</small></button>)}
        {!unscheduled.some(u => !pick?.modality || u.mod_type === pick.modality.mod_type) && <p className="muted">Tidak ada order yang menunggu jadwal untuk jenis ini.</p>}
      </div>}
      {sel && !info && !err && <p className="muted">Memuat…</p>}
      {sel && info && g && <div className="ris-book">
        <div className="ris-bk-hd">
          <div><b>{info.order.number}</b> <span className={`pill-mini ${prio === 'stat' ? 'bad' : prio === 'urgent' ? 'warn' : ''}`}>{PRIORITY[prio]}</span>
            <small className="muted block">{info.order.mrn || '-'} · {g.items.map(i => i.name).join(', ')}</small></div>
          <div className="ris-chips"><span className="ris-chip">{typeLabel(g.mod_type)}</span><span className="ris-chip">±{dur(g.duration_min)}</span>
            {g.contrast !== 'none' && <span className="ris-chip warn"><Droplets size={12} /> Kontras {g.contrast === 'required' ? 'wajib' : 'opsional'}</span>}
            {g.fasting_hours > 0 && <span className="ris-chip"><Utensils size={12} /> Puasa {g.fasting_hours} j</span>}</div>
        </div>
        {info.groups.length > 1 && <p className="nc-callout">Order ini berisi {info.groups.length} jenis pemeriksaan ({info.groups.map(x => typeLabel(x.mod_type)).join(', ')}). Masing-masing dijadwalkan terpisah.</p>}
        {prio === 'stat' && <p className="nc-callout warn"><Siren size={14} /> CITO: dapat disisipkan di slot yang sudah penuh{mod?.stat_24h ? ' dan di luar jam operasional' : ''}; pasien didahulukan di antrian.</p>}
        <label className="ris-f"><span>Modalitas</span>
          <select value={modId} onChange={e => { setModId(e.target.value); setStart(''); }}><option value="">— pilih —</option>{eligible.map(m => <option key={m.id} value={m.id}>{m.name}{m.room ? ` · ${m.room}` : ''}{m.mode === 'QUEUE' ? ' (antrian)' : ''}</option>)}</select></label>
        {!eligible.length && <p className="nc-callout warn">{active.length && needsContrast ? `Tidak ada modalitas ${MOD_TYPES[sel.mod_type]?.label} aktif yang mampu kontras. Tandai "Mampu kontras" di tab Modalitas & Slot atau batalkan kontras.` : `Belum ada modalitas ${MOD_TYPES[sel.mod_type]?.label} yang aktif. Aktifkan di tab Modalitas & Slot.`}</p>}
        {mod && mod.mode === 'QUEUE' && <p className="nc-callout">{mod.name} memakai sistem antrian (tanpa slot). Pasien masuk antrian hari ini dan dipanggil menurut prioritas & urutan hadir.</p>}
        {mod && mod.mode !== 'QUEUE' && <>
          <div className="ris-days" role="radiogroup" aria-label="Tanggal">{days.map(d => <button key={d} role="radio" aria-checked={date === d} className={date === d ? 'on' : ''} onClick={() => { setDate(d); setStart(''); }}>
            <small>{DAYS_SHORT[dowOf(d) - 1]}</small><b>{Number(d.slice(8))}</b></button>)}
            <input type="date" value={date} min={todayWib()} onChange={e => { setDate(e.target.value); setStart(''); }} aria-label="Tanggal lain" /></div>
          <small className="muted">{DAYLONG(date)}</small>
          <div className="ris-slots" role="radiogroup" aria-label="Jam">
            {!slots && <span className="muted">Memuat slot…</span>}
            {slots?.closed && <span className="muted">{slots.closed}.</span>}
            {slots && !slots.closed && !slots.slots.length && <span className="muted">Tidak ada slot pada tanggal ini.</span>}
            {slots?.slots.map(s => <button key={s.start} role="radio" aria-checked={start === s.start} disabled={s.full && !(prio === 'stat' && mod.stat_overbook)} className={`${start === s.start ? 'on' : ''}${s.full ? ' full' : ''}`} onClick={() => setStart(s.start)}>
              {T(s.start)}{s.full && prio === 'stat' ? <i title="Penuh — CITO disisipkan">!</i> : mod.capacity > 1 && !s.full ? <i>{s.free}</i> : null}</button>)}
          </div></>}
        {g.contrast === 'optional' && <label className="ris-ck"><input type="checkbox" checked={contrast} onChange={e => setContrast(e.target.checked)} /> Dengan kontras (menambah skrining ginjal & alergi)</label>}
        {g.sedation_possible && <label className="ris-ck"><input type="checkbox" checked={sedation} onChange={e => setSedation(e.target.checked)} /> Perlu sedasi / pendampingan anestesi (koordinasikan jadwal dengan tim anestesi)</label>}
        <label className="ris-f"><span>Catatan jadwal</span><input value={note} onChange={e => setNote(e.target.value)} placeholder="mis. pasien kursi roda, bawa hasil kreatinin" maxLength={500} /></label>
        {g.prep && <details className="ris-prep"><summary>Instruksi persiapan pasien</summary><p>{g.prep}{g.fasting_hours > 0 ? `\n\nPuasa ${g.fasting_hours} jam sebelum pemeriksaan.` : ''}</p></details>}
        <small className="muted">Jadwal dikirim sebagai notifikasi ke dokter peminta. Slot dikunci atomik — bila baru saja diambil petugas lain, Anda akan diminta memilih ulang.</small>
      </div>}
      {err && <p className="nc-callout warn" role="alert">{err}</p>}
    </Modal>
  );
}
