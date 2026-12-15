'use client';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BedDouble, CalendarDays, CheckCircle2, ClipboardCopy, Droplets, FileSignature, HeartPulse, Info, LogOut, MapPin, PillBottle, Play, ShieldCheck, Stethoscope, Timer, Wind } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { SignaturePad } from '../dcms/common';
import { UNIT_KIND, UNIT_KIND_LABEL, ADMIT_PRIORITY, DISCHARGE_TO, RESP_SHORT, fmtDur, BAL_STATUS } from '@/lib/icu-const';
import { fmtDT, fmtD, toLocal, nowLocal, StatusDot, Ring, useMinuteTick } from './common';
import RespTab from './RespTab';
import { TtvTab, MedTab, FluidTab } from './ObsTabs';

/* Tab EHR "Observasi Intensif" (v0.91.0) — journey pasien ICU/ICCU/PICU/NICU/HCU dalam satu episode:
   Mulai (ruang asal, hari ke-, diagnosa otomatis) → 1 Alat bantu napas → 2 TTV → 3 Obat & transfusi → 4 Balance cairan → 5 Klaim & selesai (TTD).
   Prefix CSS: ic- */
const TABS = [['alat', 'Alat bantu napas', Wind], ['ttv', 'TTV & observasi', HeartPulse], ['obat', 'Obat & transfusi', PillBottle], ['cairan', 'Balance cairan', Droplets], ['klaim', 'Klaim & selesai', ShieldCheck]];

export default function EhrIcu(ctx) {
  const { id, toast } = ctx;
  useMinuteTick();
  const [j, setJ] = useState(null);
  const [err, setErr] = useState(null);
  const [date, setDate] = useState(null);
  const [tab, setTab] = useState('alat');
  const [force, setForce] = useState(false);
  const load = useCallback(() => api(`/api/icu/encounters/${id}${date ? `?date=${date}` : ''}`, 'GET', undefined, { background: true }).then(x => { setJ(x); setErr(null); }).catch(setErr), [id, date]);
  useEffect(() => { load(); }, [load]);
  if (err) return <div className="card ic-empty"><AlertTriangle size={18} /> {err.message}</div>;
  if (!j) return <div className="card ic-empty">Memuat observasi intensif…</div>;
  const dxText = j.diagnoses.map(d => `${d.code ? `${d.code} ` : ''}${d.display}`).join('; ');
  const started = j.stays.length > 0 || j.resp.length > 0 || force;
  const cur = j.resp.find(r => r.running && r.status !== 'ENTERED_IN_ERROR');
  const curH = cur ? (Date.now() - new Date(cur.count_start).getTime()) / 3600e3 : null;
  const badge = {
    alat: j.resp.some(r => r.status === 'DRAFT') ? '!' : null,
    klaim: j.claim.applicable && j.claim.missing ? j.claim.missing : null,
  };
  const sub = { j, id, toast, reload: load, ctx, dxText };
  return (
    <div className="ic">
      <section className="card ic-head">
        <div className="ic-head-k">
          <div><small><MapPin size={12} aria-hidden="true" /> Ruang asal</small><b>{j.stay?.origin || j.suggest.origin || '—'}</b></div>
          <div><small><CalendarDays size={12} aria-hidden="true" /> Hari ke-</small><b>{j.day_no ? `${j.day_no}` : '—'}{j.stay && <em> {j.stay.unit_kind}{j.stay.status === 'CLOSED' ? ' · keluar' : ''}</em>}</b></div>
          <div className="wide"><small><Stethoscope size={12} aria-hidden="true" /> Diagnosa aktif</small><b>{dxText || <span className="muted">Belum ada diagnosa</span>}</b></div>
          <div><small><BedDouble size={12} aria-hidden="true" /> Lokasi</small><b>{j.location ? `${j.location.ward} · ${j.location.room}/${j.location.bed}` : '—'}</b></div>
        </div>
        <div className="ic-head-s">
          {cur ? <span className={`ic-live${curH > (j.config.prolong_hours || 72) ? ' prol' : ''}`}><Timer size={15} aria-hidden="true" /><b>{RESP_SHORT[cur.kind]}</b> {fmtDur(curH)}</span>
            : <span className="ic-live off"><Wind size={15} aria-hidden="true" /> Tanpa alat bantu napas</span>}
          {j.claim.applicable && <button type="button" className="ic-ringbtn" onClick={() => setTab('klaim')} title="Kesiapan klaim"><Ring pct={j.claim.pct} size={46} label={`Kesiapan klaim ${j.claim.pct}%`} /><small>Siap klaim</small></button>}
        </div>
      </section>

      {!started ? <StartPanel j={j} id={id} toast={toast} onDone={load} onSkip={() => setForce(true)} /> : <>
        {!j.stay && <p className="ic-note"><Info size={14} /> Belum ada episode rawat intensif. Alat bantu napas tetap tercatat (mis. di IGD); mulai episode intensif di tab <b>Klaim & selesai</b> saat pasien masuk ruang intensif.</p>}
        <nav className="ic-tabs" role="tablist" aria-label="Langkah observasi intensif">
          {TABS.map(([k, l, I], i) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            <span className="n">{i + 1}</span><I size={15} aria-hidden="true" /><span className="l">{l}</span>{badge[k] && <em>{badge[k]}</em>}</button>)}
        </nav>
        {tab === 'alat' && <RespTab {...sub} />}
        {tab === 'ttv' && <TtvTab {...sub} />}
        {tab === 'obat' && <MedTab {...sub} />}
        {tab === 'cairan' && <FluidTab {...sub} setDate={setDate} />}
        {tab === 'klaim' && <ClaimTab {...sub} setDate={setDate} />}
      </>}
    </div>
  );
}

/* MULAI: episode intensif dengan data otomatis dari Bed Management */
function StartPanel({ j, id, toast, onDone, onSkip, inline }) {
  const s = j.suggest;
  const [f, setF] = useState({ unit_kind: s.unit_kind || 'ICU', admit_at: toLocal(s.admit_at) || nowLocal(), origin: s.origin || '', admit_priority: '', admit_reason: '', ward_id: s.ward_id, ward_name: s.ward_name });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  const W = j.can.write;
  const go = async () => { setBusy(true); setErr(null); try { await api(`/api/icu/encounters/${id}`, 'POST', { action: 'stay_start', ...f }); toast('Observasi intensif dimulai', `${f.unit_kind} · hari ke-1`, 'ok'); onDone(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <section className={`card ic-start${inline ? ' inline' : ''}`}>
      {!inline && <h3><Play size={16} aria-hidden="true" /> Mulai observasi intensif</h3>}
      {s.from_bed ? <p className="ic-note ok"><CheckCircle2 size={14} /> Pasien menempati bed <b>{s.ward_name}</b> sejak {fmtDT(s.admit_at)} — data diisi otomatis dari Bed Management.</p>
        : <p className="muted small">Pasien belum tercatat di bed ruang intensif. Isi waktu masuk sesuai kondisi sebenarnya.</p>}
      <label>Ruang intensif</label>
      <div className="ic-pills">{Object.keys(UNIT_KIND).map(k => <button key={k} type="button" className={`ic-pill${f.unit_kind === k ? ' on' : ''}`} onClick={() => setF({ ...f, unit_kind: k })} title={UNIT_KIND_LABEL[k]}>{k}</button>)}</div>
      <div className="ic-grid2">
        <div><label>Waktu masuk</label><input type="datetime-local" value={f.admit_at} onChange={e => setF({ ...f, admit_at: e.target.value })} /></div>
        <div><label>Ruang asal</label><input value={f.origin} onChange={e => setF({ ...f, origin: e.target.value })} placeholder="IGD / rawat inap / IBS / rujukan" /></div>
      </div>
      <label>Prioritas masuk</label>
      <div className="ic-prio">{ADMIT_PRIORITY.map(([k, l, d]) => <button key={k} type="button" className={f.admit_priority === k ? 'on' : ''} aria-pressed={f.admit_priority === k} onClick={() => setF({ ...f, admit_priority: k })}><b>{l}</b><small>{d}</small></button>)}</div>
      <label>Indikasi / alasan masuk</label>
      <textarea rows={2} value={f.admit_reason} onChange={e => setF({ ...f, admit_reason: e.target.value })} placeholder="mis. gagal napas tipe II, butuh ventilasi mekanik" />
      {err && <p className="field-err">{err}</p>}
      {W ? <div className="ic-start-f">
        <button className="btn primary" disabled={busy || !f.admit_priority || f.admit_reason.trim().length < 5} onClick={go}><Play size={15} /> {busy ? 'Memulai…' : 'MULAI'}</button>
        {onSkip && <button className="btn" onClick={onSkip}><Wind size={15} /> Catat alat bantu napas saja (di luar ruang intensif)</button>}
      </div> : <p className="muted small">Anda tidak memiliki hak menulis observasi intensif.</p>}
    </section>
  );
}

/* Tab 5 — Klaim & selesai: isian E-Klaim, checklist claim protection, keluar ruang intensif, TTD harian */
function ClaimTab({ j, id, toast, reload }) {
  const c = j.claim;
  const [out, setOut] = useState(false);
  const [sign, setSign] = useState(false);
  const W = j.can.write;
  const e = c.eklaim;
  const copy = () => { const t = `ICU: ${e.icu_indikator ? 'Ya' : 'Tidak'}\nLOS ICU (hari): ${e.icu_los}\nJam ventilator: ${e.ventilator_hour}\nKode ICD-9-CM: ${e.procedures.map(p => p.code).join(', ') || '-'}`;
    navigator.clipboard?.writeText(t).then(() => toast('Disalin', 'Isian E-Klaim disalin ke clipboard.', 'ok')).catch(() => toast('Gagal menyalin', '', 'warn')); };
  return (
    <div className="ic-stack">
      {c.applicable ? <>
        <section className="card ic-ek">
          <div className="ic-sec-h"><h3><ShieldCheck size={16} aria-hidden="true" /> Isian E-Klaim INA-CBG</h3><button className="btn sm" onClick={copy}><ClipboardCopy size={14} /> Salin</button></div>
          <div className="ic-ek-g">
            <div><small>Rawat intensif</small><b>{e.icu_indikator ? 'Ya' : 'Tidak'}</b></div>
            <div><small>LOS intensif</small><b>{e.icu_los} hari</b><small>{e.icu_hours} jam</small></div>
            <div><small>Jam ventilator</small><b>{e.ventilator_hour} jam</b><small>{e.ventilator_hour_exact} jam tepat</small></div>
            <div><small>Kode ICD-9-CM</small><b>{e.procedures.map(p => <span key={p.code} className={`ic-code${p.assumed ? ' asm' : ''}`} title={p.display}>{p.code}{p.assumed ? '*' : ''}</span>)}{!e.procedures.length && '—'}</b></div>
          </div>
          <p className="muted small">Aturan hitung (ASUMSI — cocokkan dengan Tim Casemix): durasi ventilasi invasif dari intubasi (atau saat tiba bila diintubasi di RS perujuk) sampai ekstubasi; trakeostomi sampai ventilator dihentikan. &lt; 96 jam berturut-turut = 96.71, ≥ 96 jam = 96.72; tiap pemasangan ulang dihitung sebagai episode terpisah. LOS intensif dibulatkan ke atas per 24 jam. * 93.96 untuk HFNC = kode pendekatan.</p>
        </section>
        <section className="card ic-chk">
          <div className="ic-sec-h"><h3>Claim protection — kelengkapan dokumentasi</h3><Ring pct={c.pct} size={44} /></div>
          <ul>{c.items.map(i => <li key={i.code} className={`s-${i.status}`}><StatusDot s={i.status} /><div><b>{i.label}{!i.required && <small> · anjuran</small>}</b><small>{i.detail}</small></div></li>)}</ul>
        </section>
      </> : <p className="ic-note"><Info size={14} /> Belum ada data intensif untuk klaim.</p>}

      <section className="card ic-stays">
        <div className="ic-sec-h"><h3><LogOut size={16} aria-hidden="true" /> Episode rawat intensif</h3>
          {W && j.stay?.status === 'ACTIVE' && <button className="btn sm" onClick={() => setOut(true)}>Keluar dari ruang intensif</button>}</div>
        {j.stays.length === 0 ? (W ? <StartPanel j={j} id={id} toast={toast} onDone={reload} inline /> : <p className="muted">Belum ada.</p>) :
          <ul>{j.stays.map(s => <li key={s.id}><b>{s.unit_kind}</b><span>{fmtDT(s.admit_at)} – {s.discharge_at ? fmtDT(s.discharge_at) : 'sekarang'}</span>
            <span>Asal: {s.origin || '—'} · Prioritas {ADMIT_PRIORITY.find(p => p[0] === s.admit_priority)?.[1].replace('Prioritas ', '') || '—'}{s.discharge_to ? ` · Keluar ke ${DISCHARGE_TO.find(d => d[0] === s.discharge_to)?.[1]}` : ''}</span>
            <small className="muted">{s.admit_reason}</small></li>)}</ul>}
        {W && j.stay?.status === 'CLOSED' && <details className="ic-reopen"><summary>Pasien masuk ruang intensif lagi?</summary><StartPanel j={{ ...j, suggest: { ...j.suggest } }} id={id} toast={toast} onDone={reload} inline /></details>}
      </section>

      <section className="card ic-sign">
        <div className="ic-sec-h"><h3><FileSignature size={16} aria-hidden="true" /> Selesaikan lembar observasi harian</h3>
          {W && !j.signoffs.some(s => s.obs_date === j.fluid.date) && <button className="btn sm primary" onClick={() => setSign(true)}>Selesaikan {fmtD(j.fluid.date)}</button>}</div>
        <p className="muted small">Ringkasan hari observasi ({j.config.day_start} – {j.config.day_start}) ditandatangani pasien/keluarga; tanggal mengikuti pilihan di tab Balance cairan.</p>
        {j.signoffs.length ? <ul>{j.signoffs.map(s => { const b = s.summary?.balance; return <li key={s.id}><CheckCircle2 size={15} className="ok" aria-hidden="true" /><b>{fmtD(s.obs_date)}</b><span>{s.signer_name} ({s.signer_relation}) · {fmtDT(s.signed_at)} · petugas {s.nurse_name}</span>
          {b && <small className="muted">Balance {b.net ?? b.basic} mL · {BAL_STATUS[b.status]?.[0]}</small>}</li>; })}</ul> : <p className="muted">Belum ada lembar yang diselesaikan.</p>}
      </section>
      {out && <OutModal j={j} id={id} toast={toast} onClose={() => setOut(false)} onDone={() => { setOut(false); reload(); }} />}
      {sign && <SignModal j={j} id={id} toast={toast} onClose={() => setSign(false)} onDone={() => { setSign(false); reload(); }} />}
    </div>
  );
}

function OutModal({ j, id, toast, onClose, onDone }) {
  const [f, setF] = useState({ discharge_at: nowLocal(), discharge_to: '', discharge_note: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  const running = j.resp.filter(r => r.running && r.status !== 'ENTERED_IN_ERROR');
  const save = async () => { setBusy(true); try { const x = await api(`/api/icu/encounters/${id}`, 'POST', { action: 'stay_close', ...f }); toast('Keluar dari ruang intensif tercatat', x.warning || '', x.warning ? 'warn' : 'ok'); onDone(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <Modal title="Keluar dari ruang intensif" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !f.discharge_to} onClick={save}>Simpan</button></>}>
      <div className="ic-form">
        <label>Waktu keluar</label><input type="datetime-local" value={f.discharge_at} onChange={e => setF({ ...f, discharge_at: e.target.value })} />
        <label>Tujuan</label><div className="ic-pills">{DISCHARGE_TO.map(([k, l]) => <button key={k} type="button" className={`ic-pill${f.discharge_to === k ? ' on' : ''}`} onClick={() => setF({ ...f, discharge_to: k })}>{l}</button>)}</div>
        <label>Catatan (kriteria keluar terpenuhi, kondisi saat pindah)</label><textarea rows={3} value={f.discharge_note} onChange={e => setF({ ...f, discharge_note: e.target.value })} />
        {running.length > 0 && <p className="ic-note warn"><AlertTriangle size={14} /> {running.map(r => RESP_SHORT[r.kind]).join(', ')} masih tercatat berjalan. Lepas di tab Alat bantu napas bila sudah tidak dipakai.</p>}
        {err && <p className="field-err">{err}</p>}
      </div>
    </Modal>
  );
}

function SignModal({ j, id, toast, onClose, onDone }) {
  const [f, setF] = useState({ signer_name: '', signer_relation: '', signature: null });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  const B = j.fluid.balance;
  const save = async () => { setBusy(true); try { await api(`/api/icu/encounters/${id}`, 'POST', { action: 'signoff', date: j.fluid.date, ...f }); toast('Lembar observasi diselesaikan', fmtD(j.fluid.date), 'ok'); onDone(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <Modal title={`Selesaikan pengkajian · ${fmtD(j.fluid.date)}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !f.signature || f.signer_name.trim().length < 2 || !f.signer_relation} onClick={save}>Selesaikan pengkajian</button></>} wide>
      <div className="ic-form">
        <ul className="ic-sum">
          <li><small>Alat bantu napas</small><b>{j.resp.filter(r => r.status !== 'ENTERED_IN_ERROR').map(r => `${RESP_SHORT[r.kind]} ${fmtDur(r.hours)}${r.running ? ' (berjalan)' : ''}`).join(', ') || '—'}</b></li>
          <li><small>Balance cairan</small><b>{B.net ?? B.basic} mL · {BAL_STATUS[B.status][0]}</b></li>
          <li><small>Observasi</small><b>{j.vitals.length} TTV · {j.obs.length} observasi intensif (72 jam)</b></li>
        </ul>
        <div className="ic-grid2">
          <div><label>Nama pasien / keluarga</label><input value={f.signer_name} onChange={e => setF({ ...f, signer_name: e.target.value })} /></div>
          <div><label>Hubungan</label><select value={f.signer_relation} onChange={e => setF({ ...f, signer_relation: e.target.value })}><option value="">Pilih…</option>{['Pasien', 'Suami/istri', 'Anak', 'Orang tua', 'Saudara', 'Wali', 'Lainnya'].map(x => <option key={x}>{x}</option>)}</select></div>
        </div>
        <SignaturePad label="Tanda tangan pasien/keluarga" onChange={v => setF(x => ({ ...x, signature: v }))} height={160} />
        <p className="muted small">Waktu tanda tangan dicatat otomatis; dokumen disegel dengan hash SHA-256.</p>
        {err && <p className="field-err">{err}</p>}
      </div>
    </Modal>
  );
}
