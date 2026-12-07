'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, ClipboardPlus, Clock3, Search } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { Panel } from '../nursing/common';
import { CAP, CARE, CLASSES, Caps, DarkHero, ISO, PRIORITY, REQ_STATUS, auditLabel } from './common';
import { EsiChip } from '../reg/IgdList';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';

/* Lokasi lengkap: Gedung › Lantai › Ruangan › Kamar › Bed */
const locText = x => (x ? [x.building, x.level != null ? `Lt ${x.level}` : null, x.ward, x.room ? `Kamar ${x.room}` : null, x.bed ? `Bed ${x.bed}` : null].filter(Boolean).join(' › ') : '');
const candLoc = c => locText({ building: c.building_name, level: c.level, ward: c.ward_name, room: c.room_name || c.room_code, bed: c.label });
function Loc({ x }) {
  if (!x) return null;
  const parts = [['Gedung', x.building], ['Lantai', x.level != null ? `Lt ${x.level}` : null], ['Ruangan', x.ward], ['Kamar', x.room], ['Bed', x.bed]].filter(p => p[1]);
  return <ol className="bm-loc" aria-label="Lokasi">{parts.map(([k, v]) => <li key={k}><small>{k}</small><b>{v}</b></li>)}</ol>;
}
const FLOW = ['Validasi klinis', 'Matching', 'Reservasi', 'Konfirmasi ruangan', 'Alokasi'];
const stepOf = s => ({ submitted: 2, reserved: 4, confirmed: 5, allocated: 6, cancelled: 0 }[s] ?? 0); // langkah yang sedang berjalan (6 = semua selesai)

/* Bed Request & Clinical Matching (IGD → rawat inap, hybrid allocation) */
export default function RequestView() {
  const router = useRouter();
  const params = useSearchParams();
  const [rows, setRows] = useState(null);
  const [can, setCan] = useState({});
  const [tab, setTab] = useState('open');
  const [form, setForm] = useState(params.get('encounter') ? { encounter_id: params.get('encounter') } : null);
  const [open, setOpen] = useState(params.get('id'));
  const load = useCallback(() => Promise.all([api(`/api/bed/requests${tab === 'open' ? '?open=1' : ''}`), api('/api/bed/dashboard', 'GET', undefined, { background: true })])
    .then(([r, d]) => { setRows(r); setCan(d.can || {}); }).catch(() => setRows([])), [tab]);
  useEffect(() => { load(); const i = setInterval(fallbackPoll(load), 20000); return () => clearInterval(i); }, [load]);
  useRealtime(['bed'], () => load(), { wait: 800 });

  return (
    <div className="bm">
      <DarkHero title="Bed Request & Clinical Matching" sub="IGD → Rawat Inap • Hybrid allocation"
        right={can.request && <button className="btn bm-hero-btn" onClick={() => setForm({})}><ClipboardPlus size={16} /> Permintaan baru</button>} />
      <ol className="bm-flow" aria-label="Alur">{FLOW.map((f, i) => <li key={f}><span>{i + 1}</span>{f}</li>)}</ol>
      <div className="seg" role="tablist" style={{ margin: '4px 0 12px' }}>
        <button role="tab" aria-selected={tab === 'open'} className={tab === 'open' ? 'on' : ''} onClick={() => setTab('open')}>Berjalan</button>
        <button role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>Semua</button>
      </div>
      {rows && !rows.length && <p className="muted bm-empty-s">Tidak ada permintaan bed{tab === 'open' ? ' yang berjalan' : ''}.</p>}
      <ul className="bm-reqs">
        {rows?.map(r => (
          <li key={r.request_id}><button className={`bm-req p-${r.clinical_priority} s-${r.status}`} onClick={() => { setOpen(r.request_id); router.replace(`/bed/permintaan?id=${r.request_id}`, { scroll: false }); }}>
            <div className="bm-req-top"><span className={`bm-prio p-${r.clinical_priority}`}>{PRIORITY[r.clinical_priority][0]}</span><EsiChip level={r.esi_level} /><span className="mono muted small">{r.request_number}</span>
              <span className={`bm-proc s-${r.status}`}>{REQ_STATUS[r.status]}</span></div>
            <div className="bm-req-name">{r.patient_status === 'temporary' ? 'Pasien tidak dikenal' : r.full_name} <span className="mono muted small">{r.encounter_number}</span></div>
            <div className="muted small">{CARE[r.target_care_type]}{r.needs?.length ? ` • ${r.needs.map(n => CAP[n]?.label).join(', ')}` : ''}{r.isolation_need !== 'none' ? ` • ${ISO[r.isolation_need]}` : ''} • DPJP {r.dpjp_display || r.dpjp_name}</div>
            {(r.reservation || r.assignment) && <div className="bm-req-bed">{r.assignment ? `Teralokasi: ${locText(r.assignment)}` : `${locText(r.reservation)} · ${r.reservation.status === 'confirmed' ? 'ruangan siap' : 'menunggu konfirmasi'}`}</div>}
          </button></li>))}
      </ul>
      {form && <RequestForm init={form} onClose={() => { setForm(null); router.replace('/bed/permintaan', { scroll: false }); }} onSaved={id => { setForm(null); load(); setOpen(id); }} />}
      {open && <RequestPanel id={open} can={can} onClose={() => { setOpen(null); router.replace('/bed/permintaan', { scroll: false }); }} onChanged={load} />}
    </div>
  );
}

function RequestForm({ init, onClose, onSaved }) {
  const toast = useToast();
  const [encs, setEncs] = useState([]);
  const [qv, setQ] = useState('');
  const [f, setF] = useState({ target_care_type: 'inpatient', clinical_priority: 3, needs: [], isolation_need: 'none', decision: 'admit', ...init });
  const [busy, setBusy] = useState(false);
  const [wards, setWards] = useState([]);
  useEffect(() => { api(`/api/bed/wards?care=${f.target_care_type}`, 'GET', null, { background: true }).then(setWards).catch(() => setWards([])); }, [f.target_care_type]);
  useEffect(() => { const t = setTimeout(() => api(`/api/bed/encounters?q=${encodeURIComponent(qv)}`).then(setEncs).catch(() => {}), 200); return () => clearTimeout(t); }, [qv]);
  const enc = encs.find(e => e.encounter_id === f.encounter_id);
  useEffect(() => { if (enc && !f.payer_code) setF(x => ({ ...x, payer_code: enc.payer_code, clinical_priority: enc.triage_level && enc.triage_level <= 2 ? enc.triage_level : x.clinical_priority })); }, [enc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (enc?.dpjp && !f.dpjp_user_id) setF(x => ({ ...x, dpjp_user_id: enc.dpjp.id, dpjp: enc.dpjp })); }, [enc]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = n => setF({ ...f, needs: f.needs.includes(n) ? f.needs.filter(x => x !== n) : [...f.needs, n] });
  async function save() {
    setBusy(true);
    try { const { dpjp, ...body } = f; const r = await api('/api/bed/requests', 'POST', body); toast('Permintaan bed diajukan', r.request_number); onSaved(r.request_id); }
    catch (e) { toast('Belum dapat diajukan', e.message, 'danger'); }
    setBusy(false);
  }
  return (
    <Panel wide onClose={onClose} title="Permintaan bed baru" sub="Mengikat pasien & encounter SIMRS • keputusan klinis, kebutuhan, prioritas, preferensi administratif"
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !f.encounter_id || !f.dpjp_user_id} onClick={save}>{busy ? 'Mengajukan…' : 'Ajukan & cari bed'}</button></>}>
      <section className="bm-fsec"><h4>Encounter</h4>
        {enc ? <div className="bm-enc on"><EsiChip level={enc.triage_level} /><b>{enc.patient_status === 'temporary' ? enc.temp_id : enc.full_name}</b><span className="mono muted small">{enc.encounter_number}</span>
          {enc.location && <span className="muted small">· {enc.location}</span>}{enc.dpjp && <span className="muted small">· DPJP {enc.dpjp.nama}</span>}<button className="btn sm" onClick={() => setF({ ...f, encounter_id: null })}>Ganti</button></div> : <>
          <div className="nc-search sm"><Search size={16} aria-hidden="true" /><input value={qv} onChange={e => setQ(e.target.value)} placeholder="Cari nama, No. RM, atau no. kunjungan" aria-label="Cari encounter" /></div>
          <ul className="nc-pick">{encs.map(e => <li key={e.encounter_id}><button disabled={!!e.open_request} onClick={() => setF({ ...f, encounter_id: e.encounter_id })}>
            <EsiChip level={e.triage_level} /> <b>{e.patient_status === 'temporary' ? e.temp_id : e.full_name}</b> <span className="mono muted small">{e.encounter_number}</span> <span className="muted small">{e.encounter_class === 'EMER' ? 'IGD' : e.clinic_name}{e.open_request ? ' · sudah ada permintaan' : ''}</span></button></li>)}</ul></>}
      </section>
      <section className="bm-fsec"><h4>Tujuan unit</h4>
        <div className="bm-choices">{Object.entries(CARE).filter(([k]) => k !== 'igd').map(([k, l]) => <button key={k} type="button" className={f.target_care_type === k ? 'on' : ''} aria-pressed={f.target_care_type === k} onClick={() => setF({ ...f, target_care_type: k, preferred_ward_id: null })}>{l}</button>)}</div>
        <label htmlFor="rq-ward">Ruangan tujuan <span className="muted small">(opsional)</span></label>
        <select id="rq-ward" value={f.preferred_ward_id || ''} onChange={e => setF({ ...f, preferred_ward_id: e.target.value || null })}>
          <option value="">Semua ruangan {CARE[f.target_care_type]?.toLowerCase()} yang sesuai</option>
          {wards.map(w => <option key={w.ward_id} value={w.ward_id}>{w.building} › {w.name} — {w.available} bed tersedia</option>)}
        </select>
        <p className="muted small">Bed di ruangan ini diprioritaskan pada rekomendasi; keselamatan (alat, isolasi, gender) tetap diperiksa.</p>
        <div className="seg" style={{ marginTop: 8 }}><button type="button" className={f.decision === 'admit' ? 'on' : ''} onClick={() => setF({ ...f, decision: 'admit' })}>Rawat inap (MRS)</button><button type="button" className={f.decision === 'observation' ? 'on' : ''} onClick={() => setF({ ...f, decision: 'observation' })}>Observasi</button></div>
      </section>
      <section className="bm-fsec"><h4>Prioritas klinis</h4>
        <div className="bm-prios">{Object.entries(PRIORITY).map(([k, [l, h]]) => <button key={k} type="button" className={`p-${k}${Number(f.clinical_priority) === Number(k) ? ' on' : ''}`} onClick={() => setF({ ...f, clinical_priority: Number(k) })}><b>{l}</b><small>{h}</small></button>)}</div>
        <p className="muted small">ESI saat triase{enc?.triage_level ? `: ${enc.triage_level}` : ' belum ada'}. ESI bukan satu-satunya penentu — prioritas ditetapkan klinisi/DPJP.</p>
        <label htmlFor="rq-dpjp">DPJP yang memutuskan rawat inap <i className="req">*</i></label>
        <DoctorPick id="rq-dpjp" value={f.dpjp} onChange={d => setF({ ...f, dpjp: d, dpjp_user_id: d?.id || null })} />
        <p className="muted small">Diambil dari master pengguna (dokter aktif). Saat pasien dialokasikan, dokter ini otomatis menjadi DPJP utama episode di Worklist & EHR.</p>
      </section>
      <section className="bm-fsec"><h4>Kebutuhan klinis</h4>
        <div className="bm-choices">{Object.entries(CAP).map(([k, v]) => { const I = v.icon; return <button key={k} type="button" className={f.needs.includes(k) ? 'on' : ''} aria-pressed={f.needs.includes(k)} onClick={() => toggle(k)}><I size={15} /> {v.label}</button>; })}</div>
        <label htmlFor="rq-iso">Isolasi</label><select id="rq-iso" value={f.isolation_need} onChange={e => setF({ ...f, isolation_need: e.target.value })}>{Object.entries(ISO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label htmlFor="rq-note">Catatan klinis singkat</label><textarea id="rq-note" rows={2} value={f.clinical_notes || ''} onChange={e => setF({ ...f, clinical_notes: e.target.value })} />
      </section>
      <section className="bm-fsec"><h4>Preferensi administratif</h4>
        <p className="muted small">Dipertimbangkan setelah kelayakan klinis.</p>
        <div className="rg-form">
          <div className="rg-field"><label htmlFor="rq-hak">Kelas hak</label><select id="rq-hak" value={f.class_entitlement || ''} onChange={e => setF({ ...f, class_entitlement: e.target.value || null })}><option value="">—</option>{CLASSES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="rq-pil">Kelas pilihan</label><select id="rq-pil" value={f.class_preference || ''} onChange={e => setF({ ...f, class_preference: e.target.value || null })}><option value="">—</option>{CLASSES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="rq-pj">Penjamin</label><input id="rq-pj" value={f.payer_code || ''} onChange={e => setF({ ...f, payer_code: e.target.value.toUpperCase() })} /></div>
        </div>
      </section>
    </Panel>
  );
}

function RequestPanel({ id, can, onClose, onChanged }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [rows, setRows] = useState([]);
  const [ov, setOv] = useState(null);
  const [reason, setReason] = useState('');
  const load = useCallback(() => Promise.all([api(`/api/bed/requests/${id}`), api('/api/bed/requests?open=0')]).then(([x, all]) => { setD(x); setRows(all); })
    .catch(e => { toast('Gagal', e.message, 'danger'); onClose(); }), [id, toast, onClose]);
  useEffect(() => { load(); }, [load]);
  const row = rows.find(r => r.request_id === id);
  async function reserve(bed, override_reason) {
    try { await api('/api/bed/reservations', 'POST', { request_id: id, bed_id: bed.bed_id, override_reason }); toast('Bed direservasi', `${candLoc(bed)} · 30 menit`); setOv(null); setReason(''); load(); onChanged(); }
    catch (e) { if (e.code === 'OVERRIDE_REASON') setOv(bed); else { toast('Reservasi gagal', e.message, 'danger'); load(); } }
  }
  async function res(action, msg, extra = {}) {
    try { await api(`/api/bed/reservations/${row.reservation.reservation_id}`, 'POST', { action, ...extra }); toast(msg); load(); onChanged(); }
    catch (e) { toast('Tidak dapat diproses', e.message, 'danger'); }
  }
  if (!d) return <Panel title="Memuat…" onClose={onClose}><p className="muted">Memuat…</p></Panel>;
  const r = d.request; const step = stepOf(r.status);
  return (
    <Panel wide onClose={onClose} title={<span>{r.encounter_number} • {r.full_name}</span>} sub={<><span className="mono">{r.request_number}</span> <span className={`bm-proc s-${r.status}`}>{REQ_STATUS[r.status]}</span></>}>
      <ol className="bm-flow small">{FLOW.map((f, i) => <li key={f} className={i + 1 < step ? 'done' : i + 1 === step ? 'on' : ''}><span>{i + 1}</span>{f}</li>)}</ol>
      <div className="bm-sum">
        <div><span>Tujuan unit</span><b>{CARE[r.target_care_type]} · {r.decision === 'admit' ? 'MRS' : 'Observasi'}</b></div>
        <div><span>Prioritas klinis</span><b><span className={`bm-prio p-${r.clinical_priority}`}>{PRIORITY[r.clinical_priority][0]}</span> ESI {r.esi_level || '—'}</b></div>
        <div><span>DPJP rawat inap</span><b>{row?.dpjp_display || r.dpjp_name || '—'}{row?.dpjp_group ? <small className="muted"> · {row.dpjp_group}</small> : null}</b></div>
        <div><span>Ruangan tujuan</span><b>{row?.preferred_ward ? locText(row.preferred_ward) : 'Semua ruangan yang sesuai'}</b></div>
        <div><span>Lokasi saat ini</span><b>{row?.current_location ? locText(row.current_location) : r.status === 'allocated' ? 'Tidak ada bed aktif (pasien sudah pulang)' : 'Belum ditempatkan'}</b></div>
        <div><span>Kebutuhan klinis</span><b>{r.needs.map(n => CAP[n]?.label).join(' • ') || '—'}{r.isolation_need !== 'none' ? ` • ${ISO[r.isolation_need]}` : ''}</b></div>
        <div><span>Preferensi administratif</span><b>Hak {r.class_entitlement || '—'} / pilihan {r.class_preference || '—'} / {r.payer_code || '—'}</b></div>
      </div>
      {r.clinical_notes && <p className="nc-note">{r.clinical_notes}</p>}

      {row?.reservation && <section className="bm-resv">
        <div><Loc x={row.reservation} />
          <div className="muted small"><Clock3 size={13} /> berlaku sampai {fmtTime(row.reservation.expires_at)}{row.reservation.override_reason ? ` · override: ${row.reservation.override_reason}` : ''}</div></div>
        <div className="row">{row.reservation.status === 'active' && can.ward && <button className="btn primary" onClick={() => res('confirm', 'Ruangan siap menerima')}>Konfirmasi ruangan siap</button>}
          {row.reservation.status === 'active' && !can.ward && <span className="muted small">Menunggu konfirmasi ruangan tujuan</span>}
          {row.reservation.status === 'confirmed' && (can.allocate || can.ward) && <button className="btn primary" onClick={() => res('allocate', 'Pasien dialokasikan')}>Alokasikan & pindahkan</button>}
          {(can.allocate || can.ward) && <button className="btn" onClick={() => { const x = prompt('Alasan melepas reservasi:'); if (x) res('release', 'Reservasi dilepas', { reason: x }); }}>Lepas</button>}</div>
      </section>}
      {row?.assignment && <div className="nc-callout"><CheckCircle2 size={16} /> <span>Teralokasi sejak {fmtTime(row.assignment.started_at)}{row.assignment.status !== 'active' ? ' (penempatan awal; pasien sudah dipindah/pulang)' : ''}:</span><Loc x={row.assignment} /></div>}

      {r.status === 'submitted' && <section className="nc-sec">
        <h4>Rekomendasi bed ({d.total} lolos kriteria keselamatan)</h4>
        {d.excludedTotal > 0 && <div className="bm-excl">{Object.entries(d.excluded).map(([k, n]) => <span key={k}>{n} × {k}</span>)}</div>}
        {!d.candidates.length && <div className="nc-callout warn"><AlertTriangle size={16} /> Tidak ada bed yang lolos hard constraints. Koordinasikan dengan ruangan/IPSRS atau tinjau kebutuhan.</div>}
        <ol className="bm-cands">{d.candidates.map((c, i) => (
          <li key={c.bed_id} className={i === 0 ? 'is-best' : ''}>
            <div className="bm-cand-h"><span className="bm-rank">{i + 1}</span><div style={{ flex: 1, minWidth: 0 }}><b>{candLoc(c)}</b>
              <div className="muted small">{CARE[c.care_type]}{c.class_code !== 'NONE' ? ` · Kelas ${c.class_code}` : ''} · <Caps list={c.capabilities} size={12} /></div></div>
              <span className="bm-score" title="Skor kecocokan">{c.score}</span></div>
            <ul className="bm-why">{c.reasons.map(x => <li key={x} className="ok">{x}</li>)}{c.notes.map(x => <li key={x} className="warn">{x}</li>)}</ul>
            {can.allocate && <button className={`btn sm${i === 0 ? ' primary' : ''}`} onClick={() => reserve(c)}>{i === 0 ? 'Reservasi rekomendasi' : 'Pilih bed ini'}</button>}
          </li>))}</ol>
        {!can.allocate && <p className="muted small">Reservasi dilakukan petugas berwenang (Admisi / koordinator bed).</p>}
      </section>}

      <section className="nc-sec"><h4>Jejak audit</h4>
        <ol className="nc-timeline">{d.audit.map(a => <li key={a.audit_id}><span className="dot" aria-hidden="true" /><div><b>{auditLabel(a.action)}</b>
          <div className="muted small">{a.actor_nama || 'sistem'} · {fmtTime(a.occurred_at)}</div>{a.detail?.override && <div className="nc-note">Override: {a.detail.override}</div>}</div></li>)}</ol></section>

      {ov && <Modal title="Override rekomendasi" onClose={() => setOv(null)}
        footer={<><button className="btn" onClick={() => setOv(null)}>Batal</button><button className="btn primary" disabled={reason.trim().length < 10} onClick={() => reserve(ov, reason)}>Reservasi dengan alasan</button></>}>
        <p>Bed <b>{candLoc(ov)}</b> bukan rekomendasi teratas. Pilihan ini dicatat sebagai override di audit.</p>
        <label htmlFor="ov-r">Alasan override</label><textarea id="ov-r" rows={3} value={reason} onChange={e => setReason(e.target.value)} />
      </Modal>}
    </Panel>
  );
}

/* Pilih dokter (DPJP) dari master pengguna */
function DoctorPick({ id, value, onChange }) {
  const [qv, setQ] = useState('');
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!open) return undefined; const t = setTimeout(() => api(`/api/bed/doctors?q=${encodeURIComponent(qv)}`, 'GET', undefined, { background: true }).then(setList).catch(() => setList([])), 200); return () => clearTimeout(t); }, [qv, open]);
  if (value && !open) return <div className="bm-enc on"><b>{value.nama}</b>{value.group && <span className="muted small">{value.group}</span>}<button type="button" className="btn sm" onClick={() => { setOpen(true); setQ(''); }}>Ganti</button></div>;
  return (<>
    <div className="nc-search sm"><Search size={16} aria-hidden="true" /><input id={id} value={qv} onFocus={() => setOpen(true)} onChange={e => { setQ(e.target.value); setOpen(true); }} placeholder="Cari nama dokter / spesialis" autoComplete="off" /></div>
    {open && <ul className="nc-pick">{list.map(d => <li key={d.id}><button type="button" onClick={() => { onChange({ id: d.id, nama: d.nama, group: d.group_name }); setOpen(false); }}><b>{d.nama}</b> <span className="muted small">{d.group_name}</span></button></li>)}
      {!list.length && <li className="muted small" style={{ padding: 8 }}>Ketik nama dokter…</li>}</ul>}
  </>);
}
