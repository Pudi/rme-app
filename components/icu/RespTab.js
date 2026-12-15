'use client';
import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { AlertTriangle, BadgeCheck, Ban, ClipboardCheck, Clock, FileCode2, History, Pencil, Plus, RotateCcw, Square, Timer, Wind } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { RESP_KIND, RESP_SHORT, RESP_TONE, INDICATIONS, AIRWAY, AIRWAY_FACILITY, RESP_STATUS, MODES, PARAM, DEVICE_OF, modeParams, fmtDur, PROLONG_HOURS } from '@/lib/icu-const';
import { fmtDT, toLocal, nowLocal, fromLocal, hoursBetween, useMinuteTick } from './common';

/* Tab 1 — Jenis Alat Bantu (Form Pengkajian Penggunaan Alat Bantu Pernafasan + setting mode/submode berulang) */
export default function RespTab({ j, id, toast, reload, dxText }) {
  useMinuteTick();
  const [form, setForm] = useState(null); // { mode:'new'|'edit'|'reinstall', r }
  const [endR, setEndR] = useState(null);
  const [voidR, setVoidR] = useState(null);
  const [prolR, setProlR] = useState(null);
  const [setFor, setSetFor] = useState(null);
  const W = j.can.write, V = j.can.validate;
  const live = j.resp.filter(r => r.status !== 'ENTERED_IN_ERROR');
  const running = live.filter(r => r.running);
  const past = live.filter(r => !r.running).slice().reverse();
  const run = async (body, ok) => { try { const x = await api(`/api/icu/encounters/${id}`, 'POST', body); toast(ok, x?.warning || '', x?.warning ? 'warn' : 'ok'); reload(); return x; } catch (e) { toast('Gagal', e.message, 'warn'); return null; } };
  const code = async r => { const x = await run({ action: 'resp_code', id: r.id }, 'Kode tindakan dicatat'); if (x?.errors?.length) toast('Sebagian kode belum tercatat', x.errors.join(' · '), 'warn'); };
  const props = { j, W, V, onSetting: setSetFor, onEnd: setEndR, onEdit: r => setForm({ mode: 'edit', r }), onVoid: setVoidR, onProlong: setProlR,
    onValidate: r => run({ action: 'resp_validate', id: r.id }, 'Divalidasi & ditandatangani'), onReinstall: r => setForm({ mode: 'reinstall', r }), onCode: code };
  return (
    <div className="ic-stack">
      {running.length === 0 && <div className="ic-empty card"><Wind size={20} aria-hidden="true" /><div><b>Tidak ada alat bantu napas yang sedang berjalan.</b><span className="muted small">Catat saat ventilator, NIV, atau HFNC benar-benar dipasang. Setting dicatat berulang selama alat dipakai.</span></div>
        {W && <button className="btn primary" onClick={() => setForm({ mode: 'new' })}><Plus size={16} /> Pasang alat bantu napas</button>}</div>}
      {running.map(r => <SupportCard key={r.id} r={r} {...props} big />)}
      {running.length > 0 && W && <button className="btn ic-add-alt" onClick={() => setForm({ mode: 'new' })}><Plus size={15} /> Ganti / pasang alat lain (mis. NIV → ventilator)</button>}
      {past.length > 0 && <section className="ic-past">
        <h3><History size={16} aria-hidden="true" /> Riwayat alat bantu napas episode ini</h3>
        {past.map(r => <SupportCard key={r.id} r={r} {...props} />)}
      </section>}
      {form && <RespForm j={j} id={id} mode={form.mode} r={form.r} dxText={dxText} toast={toast} onClose={() => setForm(null)} onDone={() => { setForm(null); reload(); }} />}
      {endR && <EndModal r={endR} id={id} V={V} toast={toast} onClose={() => setEndR(null)} onDone={() => { setEndR(null); reload(); }} />}
      {voidR && <VoidModal title="Tandai salah input" resource="resp" row={voidR} id={id} toast={toast} onClose={() => setVoidR(null)} onDone={() => { setVoidR(null); reload(); }} />}
      {prolR && <ProlongModal r={prolR} id={id} toast={toast} onClose={() => setProlR(null)} onDone={() => { setProlR(null); reload(); }} />}
      {setFor && <SettingModal r={setFor} id={id} last={j.settings.find(s => s.support_id === setFor.id)} toast={toast} onClose={() => setSetFor(null)} onDone={() => { setSetFor(null); reload(); }} />}
    </div>
  );
}

function SupportCard({ r, j, W, V, big, onSetting, onEnd, onEdit, onVoid, onProlong, onValidate, onReinstall, onCode }) {
  const sets = j.settings.filter(s => s.support_id === r.id);
  const last = sets[0];
  const [hist, setHist] = useState(false);
  const live = r.running ? (Date.now() - new Date(r.count_start).getTime()) / 3600e3 : r.hours;
  const prol = live > (j.config.prolong_hours || PROLONG_HOURS);
  const haveCodes = new Set(j.procedures.map(p => p.code));
  const codesMissing = !r.running && r.codes.some(c => !haveCodes.has(c.code));
  return (
    <article className={`card ic-sup ic-t-${RESP_TONE[r.kind]}${big ? ' big' : ''}`}>
      <header className="ic-sup-h">
        <span className="ic-sup-ic" aria-hidden="true"><Wind size={big ? 22 : 18} /></span>
        <div className="ic-sup-t">
          <b>{RESP_KIND[r.kind]}{r.technique === 'REINSTALLED' && <em className="ic-tag">Terpasang kembali</em>}</b>
          <small>{r.kind === 'INVASIVE' ? `${AIRWAY[r.airway] || ''} · ${AIRWAY_FACILITY[r.airway_facility] || ''} · ${fmtDT(r.airway_at)}` : `Mulai ${fmtDT(r.start_at)}`}</small>
        </div>
        <span className={`ic-badge ${r.status === 'VALIDATED' ? 'ok' : 'warn'}`}>{r.status === 'VALIDATED' ? <BadgeCheck size={13} /> : <Clock size={13} />} {RESP_STATUS[r.status]}</span>
      </header>
      <div className="ic-sup-b">
        <div className="ic-dur">
          <Timer size={big ? 20 : 16} aria-hidden="true" />
          <div><b>{fmtDur(live)}</b><small>{r.running ? 'berjalan' : 'total'} · dihitung {fmtDT(r.count_start)} – {r.running ? 'sekarang' : fmtDT(r.count_end)}</small></div>
        </div>
        <dl className="ic-kv">
          <div><dt>Indikasi</dt><dd>{[...r.indications.map(k => INDICATIONS.find(i => i[0] === k)?.[1] || k), r.indication_other].filter(Boolean).join(', ') || '—'}</dd></div>
          <div><dt>Mulai alat</dt><dd>{fmtDT(r.start_at)}</dd></div>
          {r.kind === 'INVASIVE' && r.airway === 'ETT' && <div><dt>Ekstubasi</dt><dd>{fmtDT(r.extubation_at)}</dd></div>}
          <div><dt>Pelepasan</dt><dd>{r.end_at ? fmtDT(r.end_at) : '—'}{r.end_reason ? ` · ${r.end_reason}` : ''}</dd></div>
          <div><dt>Usulan kode</dt><dd>{r.codes.map(c => <span key={c.code} className={`ic-code${c.assumed ? ' asm' : ''}`} title={c.display}>{c.code}{c.assumed ? '*' : ''}</span>)}{r.running && <small className="muted ic-nowrap">(final saat dilepas)</small>}</dd></div>
        </dl>
        {last ? <div className="ic-lastset"><small>Setting terakhir · {fmtDT(last.recorded_at)}</small><SetChips s={last} /></div>
          : <p className="ic-note warn"><AlertTriangle size={14} /> Belum ada catatan setting alat.</p>}
        {prol && <p className={`ic-note ${r.prolong_eval ? 'ok' : 'bad'}`}><AlertTriangle size={14} /> {r.prolong_eval ? <>Evaluasi ventilator prolong tercatat ({r.prolong_eval_by_name}): {r.prolong_eval}</> : <><b>Evaluasi ventilator prolong</b> — pemakaian &gt; {j.config.prolong_hours} jam. Catat evaluasi weaning/SBT/rencana trakeostomi.</>}</p>}
        {r.status === 'VALIDATED' && <QrSign r={r} />}
      </div>
      <footer className="ic-sup-f">
        {W && r.running && <button className="btn sm primary" onClick={() => onSetting(r)}><Plus size={14} /> Setting</button>}
        {W && r.running && <button className="btn sm" onClick={() => onEnd(r)}><Square size={13} /> {r.kind === 'INVASIVE' && r.airway === 'ETT' ? 'Ekstubasi / lepas' : 'Lepas'}</button>}
        {V && r.status !== 'VALIDATED' && <button className="btn sm ic-okbtn" onClick={() => onValidate(r)}><BadgeCheck size={14} /> Validasi & TTD</button>}
        {W && prol && <button className="btn sm" onClick={() => onProlong(r)}><ClipboardCheck size={14} /> Evaluasi prolong</button>}
        {W && !r.running && r.kind === 'INVASIVE' && !j.resp.some(x => x.reinstall_of === r.id && x.status !== 'ENTERED_IN_ERROR') && <button className="btn sm" onClick={() => onReinstall(r)}><RotateCcw size={14} /> Terpasang kembali</button>}
        {W && codesMissing && <button className="btn sm" onClick={() => onCode(r)}><FileCode2 size={14} /> Catat kode ke Tindakan</button>}
        {sets.length > 0 && <button className="btn sm" onClick={() => setHist(v => !v)} aria-expanded={hist}><History size={14} /> Setting ({sets.length})</button>}
        {W && <button className="btn sm" onClick={() => onEdit(r)}><Pencil size={13} /> Koreksi</button>}
        {W && <button className="btn sm ic-danger" onClick={() => onVoid(r)}><Ban size={13} /> Salah input</button>}
      </footer>
      {hist && <div className="ic-sethist">{sets.map(s => <div key={s.id} className="ic-setrow"><span className="ic-setrow-t">{fmtDT(s.recorded_at)}</span><SetChips s={s} /><small className="muted">{s.recorded_by_name}</small></div>)}</div>}
    </article>
  );
}

export function SetChips({ s }) {
  const m = MODES[s.device]?.[s.mode];
  const sub = m?.sub?.[s.submode]?.[0];
  return <span className="ic-chips"><b className="ic-mode">{m?.label || s.mode}{sub ? ` · ${sub.split(' ')[0]}` : ''}</b>
    {Object.entries(s.params || {}).map(([k, v]) => <span key={k} className="ic-chip"><small>{PARAM[k]?.[0] || k}</small>{v}{PARAM[k]?.[1] && k !== 'trigger' ? <small> {PARAM[k][1]}</small> : null}</span>)}</span>;
}

function QrSign({ r }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { if (!r.verify_token) return; QRCode.toString(`${window.location.origin}/verifikasi/alat-napas/${r.verify_token}`, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).then(setSvg).catch(() => {}); }, [r.verify_token]);
  return (
    <div className="ic-qr">
      <span className="ic-qr-img" dangerouslySetInnerHTML={{ __html: svg }} aria-label="QR verifikasi tanda tangan dokter" role="img" />
      <div><small>Ditandatangani secara elektronik</small><b>{r.validated_by_name}</b><small>{fmtDT(r.validated_at)} · SHA-256 {String(r.sign_hash || '').slice(0, 12)}…</small>
        <a className="ic-link" href={`/verifikasi/alat-napas/${r.verify_token}`} target="_blank" rel="noreferrer">Buka halaman verifikasi</a></div>
    </div>
  );
}

/* Form pengkajian penggunaan alat bantu pernapasan — tiga tab besar */
function RespForm({ j, id, mode, r, dxText, toast, onClose, onDone }) {
  const edit = mode === 'edit', re = mode === 'reinstall';
  const [f, setF] = useState(() => r ? {
    kind: r.kind, indications: r.indications || [], indication_other: r.indication_other || '', diagnosis_text: r.diagnosis_text || dxText,
    airway: re ? (r.airway === 'TRAKEOSTOMI' ? 'TRAKEOSTOMI' : 'ETT') : r.airway || 'ETT', airway_facility: re ? 'RSUD' : r.airway_facility || 'RSUD',
    airway_at: re ? (r.airway === 'TRAKEOSTOMI' ? toLocal(r.airway_at) : nowLocal()) : toLocal(r.airway_at), start_at: re ? nowLocal() : toLocal(r.start_at),
    extubation_at: re ? '' : toLocal(r.extubation_at), end_at: re ? '' : toLocal(r.end_at), end_reason: re ? '' : r.end_reason || '', note: re ? '' : r.note || '', reason: '',
  } : { kind: 'INVASIVE', indications: [], indication_other: '', diagnosis_text: dxText, airway: 'ETT', airway_facility: 'RSUD', airway_at: nowLocal(), start_at: nowLocal(), extubation_at: '', end_at: '', end_reason: '', note: '', reason: '' });
  const [endOpen, setEndOpen] = useState(true);
  const [sign, setSign] = useState(!!j.can.validate);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k, v) => { setF(x => ({ ...x, [k]: v })); setErr(null); };
  const open = j.resp.filter(x => x.running && x.id !== r?.id && x.status !== 'ENTERED_IN_ERROR');
  const dur = hoursBetween(f.kind === 'INVASIVE' && f.airway === 'ETT' ? f.airway_at || f.start_at : f.start_at, f.kind === 'INVASIVE' && f.airway === 'ETT' ? f.extubation_at || f.end_at : f.end_at);
  const issues = [];
  if (f.end_at && f.start_at && f.end_at < f.start_at) issues.push('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.');
  if (f.kind === 'INVASIVE' && f.airway === 'ETT' && f.airway_at && f.start_at && f.start_at < f.airway_at) issues.push('Ventilator tidak dapat dimulai sebelum intubasi.');
  if (f.extubation_at && f.airway_at && f.extubation_at < f.airway_at) issues.push('Ekstubasi tidak boleh sebelum intubasi.');
  const future = ['airway_at', 'start_at', 'extubation_at', 'end_at'].some(k => f[k] && fromLocal(f[k]).getTime() > Date.now() + 5 * 60e3);
  if (future) issues.push('Waktu tidak boleh di masa depan.');
  const toggleInd = k => set('indications', f.indications.includes(k) ? f.indications.filter(x => x !== k) : [...f.indications, k]);
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, action: edit ? 'resp_update' : re ? 'resp_reinstall' : 'resp_start', id: r?.id, of: re ? r.id : undefined, end_open: endOpen, sign };
      for (const k of ['airway_at', 'start_at', 'extubation_at', 'end_at']) body[k] = f[k] || null;
      if (f.kind !== 'INVASIVE') { body.airway = null; body.airway_facility = null; body.airway_at = null; body.extubation_at = null; }
      const x = await api(`/api/icu/encounters/${id}`, 'POST', body);
      toast(edit ? 'Koreksi tersimpan' : 'Alat bantu napas tercatat', x?.vap?.created ? 'Surveilans VAP (PPI) dimulai otomatis.' : x?.revalidate ? 'Perlu validasi ulang dokter.' : '', 'ok');
      onDone();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const footer = <><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || issues.length > 0 || (edit && f.reason.trim().length < 5)} onClick={save}>{busy ? 'Menyimpan…' : edit ? 'Simpan koreksi' : 'Simpan pemasangan'}</button></>;
  return (
    <Modal title={edit ? 'Koreksi alat bantu napas' : re ? 'Ventilator terpasang kembali' : 'Pengkajian penggunaan alat bantu pernapasan'} onClose={onClose} footer={footer} wide>
      <div className="ic-form">
        <label>Diagnosis</label>
        <textarea rows={2} value={f.diagnosis_text} onChange={e => set('diagnosis_text', e.target.value)} placeholder="Otomatis dari menu Diagnosa" />
        <label>Indikasi</label>
        <div className="ic-pills">{INDICATIONS.map(([k, l]) => <button key={k} type="button" className={`ic-pill${f.indications.includes(k) ? ' on' : ''}`} aria-pressed={f.indications.includes(k)} onClick={() => toggleInd(k)}>{l}</button>)}</div>
        <input value={f.indication_other} onChange={e => set('indication_other', e.target.value)} placeholder="Lainnya (tulis bila ada)" aria-label="Indikasi lainnya" />
        {!edit && !re && <>
          <label>Jenis alat bantu pernapasan</label>
          <div className="ic-bigtabs" role="tablist">
            {['INVASIVE', 'NIV', 'HFNC'].map((k, i) => <button key={k} type="button" role="tab" aria-selected={f.kind === k} className={`ic-bigtab ic-t-${RESP_TONE[k]}${f.kind === k ? ' on' : ''}`} onClick={() => set('kind', k)}>
              <span>{i + 1}</span><b>{k === 'INVASIVE' ? 'Invasive Mechanical Ventilation' : k === 'NIV' ? 'Non Invasive Ventilation' : 'High Flow Nasal Cannula'}</b><small>{RESP_SHORT[k]}</small></button>)}
          </div>
        </>}
        {f.kind === 'INVASIVE' ? <div className="ic-sub">
          <div className="ic-grid2">
            <div><label>Jalan napas</label><div className="seg" role="radiogroup">{Object.entries(AIRWAY).map(([k, l]) => <button key={k} type="button" className={f.airway === k ? 'on' : ''} onClick={() => set('airway', k)}>{l}</button>)}</div></div>
            <div><label>Fasilitas</label><div className="seg" role="radiogroup">{Object.entries(AIRWAY_FACILITY).map(([k, l]) => <button key={k} type="button" className={f.airway_facility === k ? 'on' : ''} disabled={re} onClick={() => set('airway_facility', k)}>{k === 'RSUD' ? 'RSUD Notopuro' : l}</button>)}</div></div>
            <div><label>Tanggal & jam {f.airway === 'ETT' ? 'intubasi' : 'trakeostomi'}</label><input type="datetime-local" value={f.airway_at} onChange={e => set('airway_at', e.target.value)} /></div>
            <div><label>{re ? 'Tanggal & jam terpasang kembali' : 'Pemasangan ventilator — mulai'}</label><input type="datetime-local" value={f.start_at} onChange={e => set('start_at', e.target.value)} /></div>
            {!re && <div><label>Teknik pelaksanaan</label><div className="seg"><button type="button" className="on">Terus-menerus</button></div>
              <small className="muted">Bila ventilator dipasang ulang setelah dilepas, gunakan tombol <b>Terpasang kembali</b> pada riwayat agar durasi tiap episode terpisah.</small></div>}
            {f.airway === 'ETT' && <div><label>Ekstubasi <small className="muted">(opsional)</small></label><input type="datetime-local" value={f.extubation_at} onChange={e => set('extubation_at', e.target.value)} /></div>}
            <div><label>Pelepasan ventilator <small className="muted">(opsional)</small></label><input type="datetime-local" value={f.end_at} onChange={e => set('end_at', e.target.value)} /></div>
          </div>
          {f.airway_facility === 'RS_PERUJUK' && <p className="ic-note"><AlertTriangle size={14} /> Diintubasi sebelum masuk RS: durasi dihitung sejak pasien tiba di RSUD ({fmtDT(j.encounter.arrival_at)}).</p>}
        </div> : <div className="ic-sub ic-grid2">
          <div><label>Tanggal & jam mulai {RESP_SHORT[f.kind]}</label><input type="datetime-local" value={f.start_at} onChange={e => set('start_at', e.target.value)} /></div>
          <div><label>Tanggal & jam selesai {RESP_SHORT[f.kind]} <small className="muted">(opsional)</small></label><input type="datetime-local" value={f.end_at} onChange={e => set('end_at', e.target.value)} /></div>
        </div>}
        {dur != null && dur >= 0 && <p className={`ic-note ${dur > (j.config.prolong_hours || PROLONG_HOURS) ? 'bad' : 'ok'}`}><Timer size={14} /> Durasi: <b>{fmtDur(dur)}</b>{dur > (j.config.prolong_hours || PROLONG_HOURS) ? ' — Evaluasi ventilator prolong.' : ''}</p>}
        {(f.end_at || f.extubation_at) && <><label>Keterangan pelepasan</label><input value={f.end_reason} onChange={e => set('end_reason', e.target.value)} placeholder="mis. weaning berhasil, meninggal, dirujuk dalam keadaan terintubasi" /></>}
        <label>Catatan</label><textarea rows={2} value={f.note} onChange={e => set('note', e.target.value)} />
        {!edit && open.length > 0 && <label className="check"><input type="checkbox" checked={endOpen} onChange={e => setEndOpen(e.target.checked)} /> Akhiri {open.map(o => RESP_SHORT[o.kind]).join(', ')} yang sedang berjalan pada waktu mulai ini</label>}
        {edit && <><label>Alasan koreksi (wajib)</label><input value={f.reason} onChange={e => set('reason', e.target.value)} placeholder="mis. salah ketik jam intubasi" />
          {r.status === 'VALIDATED' && <p className="ic-note warn"><AlertTriangle size={14} /> Koreksi membatalkan tanda tangan dokter — perlu validasi ulang.</p>}</>}
        {j.can.validate && <label className="check"><input type="checkbox" checked={sign} onChange={e => setSign(e.target.checked)} /> Tandatangani sebagai dokter (QR) setelah disimpan</label>}
        {!j.can.validate && <p className="muted small">Dicatat oleh perawat → status <b>menunggu validasi dokter</b>. Dokter memvalidasi & menandatangani (QR) dari kartu alat.</p>}
        {issues.map(t => <p key={t} className="field-err">{t}</p>)}
        {err && <p className="field-err">{err}</p>}
      </div>
    </Modal>
  );
}

function EndModal({ r, id, V, toast, onClose, onDone }) {
  const ett = r.kind === 'INVASIVE' && r.airway === 'ETT';
  const [f, setF] = useState({ end_at: nowLocal(), extubation_at: ett ? nowLocal() : '', end_reason: '', sign: !!V });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  const dur = hoursBetween(toLocal(r.count_start), ett ? f.extubation_at || f.end_at : f.end_at);
  const bad = f.end_at && f.end_at < toLocal(r.start_at);
  const save = async () => { setBusy(true); try { await api(`/api/icu/encounters/${id}`, 'POST', { action: 'resp_end', id: r.id, ...f, extubation_at: f.extubation_at || null }); toast(`${RESP_SHORT[r.kind]} dilepas`, 'Durasi & usulan kode diperbarui.', 'ok'); onDone(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <Modal title={`Lepas ${RESP_KIND[r.kind]}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || bad} onClick={save}>Simpan</button></>}>
      <div className="ic-form">
        {ett && <><label>Ekstubasi</label><input type="datetime-local" value={f.extubation_at} onChange={e => setF({ ...f, extubation_at: e.target.value })} />
          <small className="muted">Kosongkan bila pasien meninggal/dirujuk masih terintubasi, lalu tulis keterangannya.</small></>}
        <label>Pelepasan {RESP_SHORT[r.kind]}</label><input type="datetime-local" value={f.end_at} onChange={e => setF({ ...f, end_at: e.target.value })} />
        <label>Keterangan</label><input value={f.end_reason} onChange={e => setF({ ...f, end_reason: e.target.value })} placeholder="mis. weaning berhasil / beralih ke HFNC / meninggal" />
        {dur != null && dur >= 0 && <p className="ic-note ok"><Timer size={14} /> Durasi dihitung: <b>{fmtDur(dur)}</b>{r.kind === 'INVASIVE' ? ` → ${dur >= 96 ? '96.72 (≥ 96 jam)' : '96.71 (< 96 jam)'}` : ''}</p>}
        {bad && <p className="field-err">Tanggal selesai tidak boleh lebih awal dari tanggal mulai.</p>}
        {V && <label className="check"><input type="checkbox" checked={f.sign} onChange={e => setF({ ...f, sign: e.target.checked })} /> Tandatangani sebagai dokter (QR)</label>}
        {err && <p className="field-err">{err}</p>}
      </div>
    </Modal>
  );
}

function ProlongModal({ r, id, toast, onClose, onDone }) {
  const [t, setT] = useState(r.prolong_eval || ''); const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await api(`/api/icu/encounters/${id}`, 'POST', { action: 'resp_prolong', id: r.id, text: t }); toast('Evaluasi tersimpan', '', 'ok'); onDone(); } catch (e) { toast('Gagal', e.message, 'warn'); } finally { setBusy(false); } };
  return (
    <Modal title="Evaluasi ventilator prolong" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || t.trim().length < 10} onClick={save}>Simpan</button></>}>
      <p className="muted small">Pemakaian &gt; 72 jam. Catat penilaian kesiapan weaning (SAT/SBT), penyebab gagal sapih, rencana trakeostomi, dan target berikutnya.</p>
      <textarea rows={5} value={t} onChange={e => setT(e.target.value)} />
    </Modal>
  );
}

export function VoidModal({ title, resource, row, id, toast, onClose, onDone }) {
  const [t, setT] = useState(''); const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await api(`/api/icu/encounters/${id}`, 'POST', { action: 'void', resource, id: row.id, reason: t }); toast('Ditandai salah input', '', 'ok'); onDone(); } catch (e) { toast('Gagal', e.message, 'warn'); } finally { setBusy(false); } };
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn danger" disabled={busy || t.trim().length < 5} onClick={save}>Tandai salah input</button></>}>
      <p className="muted small">Data tidak dihapus; tetap tersimpan di jejak audit dengan alasan.</p>
      <label>Alasan</label><input value={t} onChange={e => setT(e.target.value)} autoFocus />
    </Modal>
  );
}

/* Setting alat: mode → submode → parameter (berulang) */
function SettingModal({ r, id, last, toast, onClose, onDone }) {
  const device = DEVICE_OF[r.kind];
  const modes = MODES[device];
  const first = Object.keys(modes)[0];
  const [mode, setMode] = useState(last?.mode && modes[last.mode] ? last.mode : first);
  const subs = modes[mode]?.sub;
  const [sub, setSub] = useState(last?.submode || (subs ? Object.keys(subs)[0] : null));
  const pp = useMemo(() => modeParams(device, mode, subs ? sub : null), [device, mode, sub, subs]);
  const [vals, setVals] = useState(() => ({ ...(last?.params || {}) }));
  const [at, setAt] = useState(nowLocal()); const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  useEffect(() => { if (subs && !subs[sub]) setSub(Object.keys(subs)[0]); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const miss = (pp?.req || []).filter(k => vals[k] === '' || vals[k] == null);
  const save = async () => { setBusy(true); setErr(null); try {
    const params = Object.fromEntries([...(pp.req || []), ...(pp.opt || [])].map(k => [k, vals[k] ?? '']));
    await api(`/api/icu/encounters/${id}`, 'POST', { action: 'setting', support_id: r.id, mode, submode: subs ? sub : null, params, recorded_at: at, note }); toast('Setting tersimpan', '', 'ok'); onDone();
  } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <Modal title={`Setting ${RESP_SHORT[r.kind]}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || miss.length > 0} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan setting'}</button></>} wide>
      <div className="ic-form">
        {Object.keys(modes).length > 1 && <><label>Mode</label><div className="ic-pills">{Object.entries(modes).map(([k, m]) => <button key={k} type="button" className={`ic-pill${mode === k ? ' on' : ''}`} onClick={() => setMode(k)}>{m.label}</button>)}</div></>}
        {subs && <><label>Submode {modes[mode].label}</label><div className="ic-pills">{Object.entries(subs).map(([k, s]) => <button key={k} type="button" className={`ic-pill${sub === k ? ' on' : ''}`} onClick={() => setSub(k)}>{s[0]}</button>)}</div></>}
        {pp && <div className="ic-params">
          {[...pp.req, ...pp.opt].map(k => { const [l, u, lo, hi, st] = PARAM[k]; const opt = pp.opt.includes(k); return (
            <label key={k} className="ic-param"><span>{l}{u ? <small> {u}</small> : null}{opt ? <small> · opsional</small> : null}</span>
              <input inputMode={k === 'ie' ? 'text' : 'decimal'} type={k === 'ie' ? 'text' : 'number'} step={st || 'any'} min={lo ?? undefined} max={hi ?? undefined} placeholder={k === 'ie' ? '1:2' : ''}
                value={vals[k] ?? ''} onChange={e => setVals(v => ({ ...v, [k]: e.target.value }))} /></label>); })}
        </div>}
        {last && <button type="button" className="ic-link" onClick={() => setVals({ ...(last.params || {}) })}>Salin dari setting terakhir ({fmtDT(last.recorded_at)})</button>}
        <div className="ic-grid2"><div><label>Waktu</label><input type="datetime-local" value={at} onChange={e => setAt(e.target.value)} /></div>
          <div><label>Catatan</label><input value={note} onChange={e => setNote(e.target.value)} placeholder="mis. titrasi FiO₂ sesuai AGD" /></div></div>
        {err && <p className="field-err">{err}</p>}
      </div>
    </Modal>
  );
}
