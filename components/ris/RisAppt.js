'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, BellRing, CalendarClock, CheckCircle2, ClipboardCheck, Droplets, Play, Printer, ShieldAlert, ShieldCheck, Siren, UserCheck, XCircle } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { evaluateScreening, questionsFor, APPT_STATUS, PRIORITY } from '@/lib/ris-logic';
import { T, DAYFMT, SCR, sexAge, encOf, mins, typeLabel } from './util';

const STEPS = [['booked', 'Terjadwal'], ['arrived', 'Hadir'], ['in_progress', 'Diperiksa'], ['completed', 'Selesai']];
const stepOf = s => ({ booked: 0, arrived: 1, in_progress: 2, completed: 3 }[s] ?? -1);

/* Panel satu jadwal: status IHE SWF (terjadwal → hadir → diperiksa → selesai), persiapan, check-in 2 identitas, skrining, dan aksi petugas. */
export default function RisAppt({ id, now, canWrite, canOverride, onClose, onChanged, onReschedule, onOrder }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [idc, setIdc] = useState({ name: false, dob: false });
  const [sub, setSub] = useState(null); // 'screen' | { reason: aksi } | 'complete'
  const load = () => api(`/api/ris/appt/${id}`).then(setD).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (action, extra = {}, ok = '') => {
    setBusy(true);
    try { const r = await api(`/api/ris/appt/${id}`, 'POST', { action, ...extra }); if (r.consent_warnings?.length) toast('Consent Gate', r.consent_warnings.join(' • '), 'warn'); if (ok) toast(ok); setSub(null); await load(); onChanged(); return r; }
    catch (e) { toast('Gagal', e.message, 'danger'); await load(); return null; } finally { setBusy(false); }
  };
  if (!d) return <Modal title="Jadwal pemeriksaan" onClose={onClose}>{err ? <p className="nc-callout warn">{err}</p> : <p className="muted">Memuat…</p>}</Modal>;
  const a = d.appointment; const s = d.screening; const scr = s ? SCR[s.result] : null; const at = stepOf(a.status); const active = ['booked', 'arrived', 'in_progress'].includes(a.status);
  const wait = a.status === 'arrived' && a.arrived_at ? mins(a.arrived_at, now) : null;
  return (
    <Modal wide title={<span className="pj-title"><span>{a.queue_label}</span>{a.full_name}</span>} onClose={onClose} footer={canWrite && active ? <>
      {a.status === 'booked' && <button className="btn" disabled={busy} onClick={() => setSub({ reason: 'noshow' })}><XCircle size={14} /> Tidak hadir</button>}
      {['booked', 'arrived'].includes(a.status) && <button className="btn" disabled={busy} onClick={() => onReschedule(a)}><CalendarClock size={14} /> Jadwal ulang</button>}
      {['booked', 'arrived'].includes(a.status) && <button className="btn danger" disabled={busy} onClick={() => setSub({ reason: 'cancel' })}>Batalkan</button>}
      {['arrived', 'in_progress'].includes(a.status) && <button className="btn danger" disabled={busy} onClick={() => setSub({ reason: 'discontinue' })}>Hentikan</button>}
      {a.status === 'arrived' && <button className="btn" disabled={busy} onClick={() => act('call', {}, 'Pasien dipanggil')}><BellRing size={14} /> Panggil</button>}
      {a.status === 'arrived' && <button className="btn primary" disabled={busy} onClick={() => act('start', {}, 'Pemeriksaan dimulai')}><Play size={14} /> Mulai pemeriksaan</button>}
      {a.status === 'in_progress' && <button className="btn primary" disabled={busy} onClick={() => setSub('complete')}><CheckCircle2 size={14} /> Selesai</button>}</> : undefined}>
      <div className="pj-hd">
        <div className="pj-pt"><span>{a.mrn || 'Tanpa RM'} · {sexAge(a)} · {encOf(a.encounter_class)}</span><span>Peminta {a.requester_name} · Order {a.order_number}</span></div>
        <span className={`pj-prio p-${a.priority}`}>{PRIORITY[a.priority]}</span>
      </div>
      <ol className="pj-steps" aria-label="Tahap pemeriksaan">{a.status === 'noshow' || a.status === 'cancelled' || a.status === 'discontinued'
        ? <li className="on"><i><XCircle size={13} /></i><span>{APPT_STATUS[a.status]}{a.status_reason ? ` — ${a.status_reason}` : ''}</span></li>
        : STEPS.map(([k, l], n) => <li key={k} className={n < at || a.status === 'completed' ? 'done' : n === at ? 'on' : ''}><i>{n < at || a.status === 'completed' ? <CheckCircle2 size={13} /> : n + 1}</i><span>{l}</span></li>)}</ol>
      <div className="ris-kv">
        <div><small>Pemeriksaan</small><b>{a.exams}</b></div>
        <div><small>Modalitas</small><b>{a.modality_name}{a.room ? ` · ${a.room}` : ''}</b></div>
        <div><small>Jadwal</small><b>{DAYFMT(a.scheduled_start)} · {T(a.scheduled_start)}–{T(a.scheduled_end)}</b></div>
        <div><small>Indikasi klinis</small><b>{a.clinical_indication || '—'}</b></div>
        {a.arrived_at && <div><small>Hadir</small><b>{T(a.arrived_at)}{wait != null ? ` · menunggu ${wait} m` : ''}</b></div>}
        {a.started_at && <div><small>Mulai–selesai</small><b>{T(a.started_at)}–{a.ended_at ? T(a.ended_at) : '…'}</b></div>}
      </div>
      <div className="ris-chips">{a.contrast && <span className="ris-chip warn"><Droplets size={12} /> Dengan kontras</span>}{a.sedation && <span className="ris-chip warn">Sedasi</span>}{a.overbooked && <span className="ris-chip bad"><Siren size={12} /> CITO disisipkan</span>}{a.walk_in && <span className="ris-chip">Antrian langsung</span>}{a.note && <span className="ris-chip">{a.note}</span>}</div>
      {(d.exam.prep || d.exam.fasting_hours > 0) && <details className="ris-prep"><summary>Persiapan pasien{d.exam.fasting_hours > 0 ? ` · puasa ${d.exam.fasting_hours} jam` : ''}</summary><p>{d.exam.prep}</p></details>}

      {a.status === 'booked' && canWrite && <section className="ris-sec"><h4><UserCheck size={15} /> Check-in pasien</h4>
        <p className="muted small">Verifikasi identitas dengan 2 penanda: minta pasien/keluarga menyebut nama lengkap dan tanggal lahir, lalu cocokkan dengan gelang/kartu dan order. Jangan membacakan data kepada pasien.</p>
        <label className="ris-ck"><input type="checkbox" checked={idc.name} onChange={e => setIdc(x => ({ ...x, name: e.target.checked }))} /> Nama lengkap sesuai ({a.full_name})</label>
        <label className="ris-ck"><input type="checkbox" checked={idc.dob} onChange={e => setIdc(x => ({ ...x, dob: e.target.checked }))} /> Tanggal lahir / No. RM sesuai</label>
        <button className="btn primary" disabled={busy || !idc.name || !idc.dob} onClick={() => act('checkin', { id_check: idc }, 'Pasien hadir')}>Pasien hadir (check-in)</button></section>}

      {(d.required || s) && <section className="ris-sec"><h4><ShieldCheck size={15} /> Skrining keselamatan {typeLabel(a.mod_type)}{d.required ? '' : ' (opsional)'}</h4>
        {!s && <p className="nc-callout warn"><ShieldAlert size={14} /> Skrining belum dilakukan. Pemeriksaan tidak dapat dimulai sebelum skrining lengkap.</p>}
        {s && <div className={`ris-scr ${scr[1]}`}><b>{scr[0]}</b>{s.override_at && <span className="ris-chip warn">Di-override {s.override_by_name}</span>}{s.ack_at && !s.override_at && <span className="ris-chip">Ditinjau {s.ack_by_name}</span>}
          <small className="muted">oleh {s.screened_by_name || '-'} · {T(s.screened_at)}{s.egfr != null ? ` · eGFR ${Math.round(s.egfr)}` : ''}{s.weight_kg != null ? ` · ${s.weight_kg} kg` : ''}</small></div>}
        {s?.flags?.filter(f => f.level !== 'info').map((f, i) => <p key={i} className={`ris-flag ${f.level}`}>{f.level === 'block' ? <ShieldAlert size={14} /> : <AlertTriangle size={14} />}<span>{f.text}</span></p>)}
        {s?.override_reason && <p className="muted small">Alasan override: {s.override_reason}</p>}
        {canWrite && ['booked', 'arrived'].includes(a.status) && <div className="row"><button className="btn" onClick={() => setSub('screen')}><ClipboardCheck size={14} /> {s ? 'Ubah skrining' : 'Isi skrining'}</button>
          {s?.result === 'blocked' && !s.override_at && canOverride && <button className="btn danger" onClick={() => setSub({ reason: 'override' })}>Override (radiolog)</button>}</div>}
        {s?.result === 'blocked' && !s.override_at && !canOverride && <p className="muted small">Hanya dokter spesialis radiologi / pejabat berwenang yang dapat meng-override hambatan skrining.</p>}
      </section>}

      {a.status === 'completed' && <section className="ris-sec"><h4>Pemeriksaan selesai</h4>
        <p className="muted small">Citra tiba di PACS lewat gateway ({a.studies ? `${a.studies} studi tercatat` : 'belum ada studi tercatat'}). Ekspertise ditulis & divalidasi di Order & Hasil.{a.tech_note ? ` Catatan teknis: ${a.tech_note}` : ''}{a.contrast_ml != null ? ` · kontras ${a.contrast_ml} mL` : ''}</p>
        <button className="btn primary" onClick={() => onOrder(a.order_id)}>Buka order & tulis ekspertise</button></section>}
      <p className="ris-foot"><Link className="link" href={`/cetak/jadwal-rad/${a.id}`} target="_blank"><Printer size={13} /> Cetak jadwal & persiapan</Link></p>

      {sub === 'screen' && <Screening d={d} onClose={() => setSub(null)} onSaved={async () => { setSub(null); await load(); onChanged(); }} toast={toast} id={id} />}
      {sub?.reason && <ReasonDialog kind={sub.reason} busy={busy} onClose={() => setSub(null)} onSubmit={reason => act(sub.reason, { reason }, { noshow: 'Ditandai tidak hadir', cancel: 'Jadwal dibatalkan', discontinue: 'Pemeriksaan dihentikan', override: 'Override tercatat' }[sub.reason])} />}
      {sub === 'complete' && <CompleteDialog contrast={a.contrast} busy={busy} onClose={() => setSub(null)} onSubmit={b => act('complete', b, 'Pemeriksaan selesai')} />}
    </Modal>
  );
}

const REASON = { noshow: ['Tandai tidak hadir', 'Alasan / keterangan (mis. tidak dapat dihubungi)', 5], cancel: ['Batalkan jadwal', 'Alasan pembatalan (dikirim ke dokter peminta)', 5], discontinue: ['Hentikan pemeriksaan', 'Alasan (mis. pasien gelisah, implan tidak aman, kontras ditolak)', 5], override: ['Override hambatan skrining', 'Alasan klinis & dasar keputusan radiolog (min. 15 karakter)', 15] };
function ReasonDialog({ kind, busy, onClose, onSubmit }) {
  const [r, setR] = useState(''); const [t, ph, min] = REASON[kind];
  return <Modal title={t} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className={`btn ${kind === 'override' ? 'danger' : 'primary'}`} disabled={busy || r.trim().length < min} onClick={() => onSubmit(r.trim())}>{t}</button></>}>
    {kind === 'override' && <p className="nc-callout warn"><ShieldAlert size={14} /> Override dicatat bersama nama Anda pada jejak audit. Lakukan hanya setelah memverifikasi dokumen implan/kondisi pasien.</p>}
    <label className="ris-f"><span>{ph}</span><textarea rows={3} value={r} onChange={e => setR(e.target.value)} autoFocus /></label></Modal>;
}
function CompleteDialog({ contrast, busy, onClose, onSubmit }) {
  const [note, setNote] = useState(''); const [ml, setMl] = useState('');
  return <Modal title="Selesaikan pemeriksaan" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={() => onSubmit({ tech_note: note, contrast_ml: ml })}>Selesai</button></>}>
    <p className="muted small">Citra yang tiba di PACS akan menutup jadwal otomatis; langkah ini mencatat selesainya pemeriksaan di meja modalitas (MPPS completed).</p>
    {contrast && <label className="ris-f"><span>Volume kontras (mL)</span><input inputMode="decimal" value={ml} onChange={e => setMl(e.target.value)} /></label>}
    <label className="ris-f"><span>Catatan teknis (opsional)</span><textarea rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="mis. artefak gerak pada sekuens T2, ulang 1 seri" /></label></Modal>;
}

const OPT = { imp: [['no', 'Tidak'], ['ok', 'Ada · dokumen MR-Conditional tersedia'], ['unknown', 'Ada · tipe tidak diketahui']], yn: [['no', 'Tidak'], ['yes', 'Ya']], sev: [['no', 'Tidak'], ['mild', 'Ya, ringan'], ['severe', 'Ya, berat']], preg: [['no', 'Tidak hamil'], ['unsure', 'Mungkin hamil'], ['yes', 'Hamil']] };
function Screening({ d, id, onClose, onSaved, toast }) {
  const a = d.appointment; const s = d.screening;
  const [ans, setAns] = useState(s?.answers || {});
  const [contrast, setContrast] = useState(!!a.contrast);
  const [weight, setWeight] = useState(s?.weight_kg ?? d.patient.weight ?? '');
  const [crea, setCrea] = useState(s?.creatinine ?? '');
  const [egfr, setEgfr] = useState(s?.egfr != null && s?.creatinine == null ? Math.round(s.egfr) : '');
  const [prep, setPrep] = useState({ fasted: !!s?.prep?.fasted, bladder_ok: !!s?.prep?.bladder_ok });
  const [ack, setAck] = useState(!!s?.ack_at);
  const [note, setNote] = useState(s?.note || '');
  const [busy, setBusy] = useState(false);
  const ctx = { sex: d.patient.sex, age: d.patient.age };
  const groups = useMemo(() => {
    // pertanyaan bergantung pada pilihan kontras: hitung ulang di klien dengan fungsi yang sama dengan server
    return questionsFor(a.mod_type, { contrast, ...ctx });
  }, [a.mod_type, contrast, ctx.sex, ctx.age]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = useMemo(() => evaluateScreening({ mod_type: a.mod_type, answers: ans, contrast, ...ctx, egfr: egfr === '' ? (crea === '' ? d.patient.egfr : null) : Number(egfr), creatinine: crea === '' ? null : Number(crea), weight_kg: weight === '' ? null : Number(weight),
    weight_limit_kg: d.modality.weight_limit_kg, field_tesla: d.modality.field_tesla, prep: { fasting_hours: d.exam.fasting_hours, fasted: prep.fasted, full_bladder: d.exam.full_bladder, bladder_ok: prep.bladder_ok } }), [ans, contrast, weight, crea, egfr, prep]); // eslint-disable-line react-hooks/exhaustive-deps
  const needRenal = contrast && ans.renal_risk === 'yes';
  const save = async () => {
    setBusy(true);
    try { const r = await api(`/api/ris/appt/${id}`, 'POST', { action: 'screen', answers: ans, contrast, weight_kg: weight, creatinine: crea, egfr, prep, note, acknowledge: ack }); toast('Skrining tersimpan', SCR[r.result][0], r.result === 'blocked' ? 'danger' : r.result === 'caution' ? 'warn' : 'ok'); onSaved(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  };
  const [rc, rl] = SCR[live.result];
  return (
    <Modal wide title={`Skrining keselamatan ${typeLabel(a.mod_type)} · ${a.full_name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}>Simpan skrining</button></>}>
      <p className="muted small">Semua pertanyaan wajib dijawab — pertanyaan yang kosong tidak dianggap aman. Tanyakan langsung kepada pasien/keluarga, periksa kartu implan atau laporan operasi bila ada. Aturan ini adalah default konservatif yang menunggu pengesahan Instalasi Radiologi.</p>
      <div className={`ris-scr live ${rl}`} aria-live="polite"><b>{rc}</b><small>{live.result === 'incomplete' ? `${live.missing.length} isian belum lengkap` : live.flags.filter(f => f.level !== 'info').length ? `${live.flags.filter(f => f.level !== 'info').length} catatan` : 'tidak ada hambatan'}</small></div>
      <div className="ris-bio">
        <label className="ris-f"><span>Berat badan (kg)</span><input inputMode="decimal" value={weight} onChange={e => setWeight(e.target.value)} className={['MR', 'CT'].includes(a.mod_type) && weight === '' ? 'need' : ''} /></label>
        {d.exam.contrast_mode === 'optional' && <label className="ris-ck"><input type="checkbox" checked={contrast} onChange={e => setContrast(e.target.checked)} /> Dengan kontras</label>}
        {d.exam.contrast_mode === 'required' && <span className="ris-chip warn"><Droplets size={12} /> Kontras wajib</span>}
      </div>
      {groups.map(g => <fieldset key={g.group} className="ris-fs"><legend>{g.group}</legend>
        {g.items.map(q => <div key={q.id} className={`ris-q${live.missing.includes(q.id) ? ' need' : ''}`}><div className="ris-q-t"><b>{q.label}</b>{q.hint && <small>{q.hint}</small>}</div>
          <div className="ris-opts" role="radiogroup" aria-label={q.label}>{OPT[q.type].map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={ans[q.id] === v} className={`${ans[q.id] === v ? 'on' : ''} v-${v}`} onClick={() => setAns(x => ({ ...x, [q.id]: v }))}>{l}</button>)}</div></div>)}
      </fieldset>)}
      {needRenal && <fieldset className="ris-fs"><legend>Fungsi ginjal</legend>
        <p className="muted small">{d.patient.egfr_src ? `Terakhir dari lab: eGFR ${d.patient.egfr} (${d.patient.egfr_src}). ` : 'Belum ada kreatinin terbaru di rekam medis. '}Isi kreatinin baru atau eGFR dari laboratorium; eGFR dihitung otomatis (CKD-EPI 2021, dewasa).</p>
        <div className="ris-bio"><label className="ris-f"><span>Kreatinin (mg/dL)</span><input inputMode="decimal" value={crea} onChange={e => { setCrea(e.target.value); setEgfr(''); }} /></label>
          <label className="ris-f"><span>atau eGFR (mL/mnt/1,73 m²)</span><input inputMode="decimal" value={egfr} onChange={e => { setEgfr(e.target.value); setCrea(''); }} /></label>
          <span className="ris-egfr">{live.egfr != null ? <>eGFR <b>{live.egfr}</b></> : <small className="muted">eGFR belum diketahui</small>}</span></div></fieldset>}
      {(d.exam.fasting_hours > 0 || d.exam.full_bladder) && <fieldset className="ris-fs"><legend>Persiapan</legend>
        {d.exam.fasting_hours > 0 && <label className="ris-ck"><input type="checkbox" checked={prep.fasted} onChange={e => setPrep(x => ({ ...x, fasted: e.target.checked }))} /> Pasien sudah puasa ≥ {d.exam.fasting_hours} jam</label>}
        {d.exam.full_bladder && <label className="ris-ck"><input type="checkbox" checked={prep.bladder_ok} onChange={e => setPrep(x => ({ ...x, bladder_ok: e.target.checked }))} /> Kandung kemih sudah penuh</label>}</fieldset>}
      {live.flags.length > 0 && <div className="ris-flags">{live.flags.map((f, i) => <p key={i} className={`ris-flag ${f.level}`}>{f.level === 'block' ? <ShieldAlert size={14} /> : f.level === 'caution' ? <AlertTriangle size={14} /> : <ClipboardCheck size={14} />}<span>{f.text}</span></p>)}</div>}
      {live.result === 'caution' && <label className="ris-ck"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} /> Peringatan di atas telah saya tinjau dan ditindaklanjuti</label>}
      {live.result === 'blocked' && <p className="nc-callout warn"><ShieldAlert size={14} /> Ada hambatan. Pemeriksaan tidak dapat dimulai kecuali radiolog meng-override dengan alasan.</p>}
      <label className="ris-f"><span>Catatan skrining (mis. model implan, nomor seri)</span><input value={note} onChange={e => setNote(e.target.value)} maxLength={500} /></label>
    </Modal>
  );
}
