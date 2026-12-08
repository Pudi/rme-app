'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, Check, CheckCircle2, ClipboardPlus, Clock3, Search, Send } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { Panel } from '../nursing/common';
import { useMe } from '../Shell';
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
              <span className={`bm-proc s-${r.status}`}>{REQ_STATUS[r.status]}</span>
              {can.ward && !can.wardAll && ((can.wards || []).includes(r.preferred_ward_id) || (can.wards || []).includes(r.reservation?.ward_id)) && <span className="bm-mine">Ke ruangan Anda</span>}</div>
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

const DOCTOR_GROUPS = ['DOKTER', 'DOKTER_SP', 'DOKTER_SP_RAD', 'DOKTER_SP_LAB'];
const RQ_STEPS = [['pasien', 'Pasien'], ['tujuan', 'Tujuan'], ['dpjp', 'Prioritas & DPJP'], ['klinis', 'Kebutuhan'], ['admin', 'Administrasi']];
const age = d => { if (!d) return null; const b = new Date(d); const n = new Date(); let y = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) y--; return y; };
const encName = e => (e.patient_status === 'temporary' ? (e.temp_id || 'Pasien tidak dikenal') : e.full_name);

function RequestForm({ init, onClose, onSaved }) {
  const toast = useToast();
  const me = useMe();
  const [encs, setEncs] = useState([]);
  const [qv, setQ] = useState('');
  const [sel, setSel] = useState(null); // objek kunjungan terpilih (tidak bergantung pada daftar pencarian)
  const [loadingSel, setLoadingSel] = useState(!!init.encounter_id);
  const [notFound, setNotFound] = useState(false);
  const [f, setF] = useState({ target_care_type: 'inpatient', clinical_priority: 3, needs: [], isolation_need: 'none', decision: 'admit', ...init });
  const [busy, setBusy] = useState(false);
  const [wards, setWards] = useState(null);
  const [miss, setMiss] = useState({});
  const set = patch => { setF(x => ({ ...x, ...patch })); setMiss(m => { const n = { ...m }; Object.keys(patch).forEach(k => { delete n[{ encounter_id: 'pasien', dpjp_user_id: 'dpjp', preferred_ward_id: 'tujuan' }[k]]; }); return n; }); };

  useEffect(() => { setWards(null); api(`/api/bed/wards?care=${f.target_care_type}`, 'GET', null, { background: true }).then(setWards).catch(() => setWards([])); }, [f.target_care_type]);
  // Dari keputusan MRS: muat kunjungan langsung berdasarkan id (tanpa batas tanggal / 40 baris)
  useEffect(() => {
    if (!init.encounter_id) return;
    api(`/api/bed/encounters?id=${encodeURIComponent(init.encounter_id)}`, 'GET', null, { background: true })
      .then(r => { if (r[0]) pick(r[0]); else { setNotFound(true); setF(x => ({ ...x, encounter_id: null })); } })
      .catch(() => setNotFound(true)).finally(() => setLoadingSel(false));
  }, [init.encounter_id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (sel) return undefined; const t = setTimeout(() => api(`/api/bed/encounters?q=${encodeURIComponent(qv)}`, 'GET', null, { background: true }).then(setEncs).catch(() => {}), 200); return () => clearTimeout(t); }, [qv, sel]);

  function pick(e) {
    setSel(e); setNotFound(false);
    setF(x => {
      const n = { ...x, encounter_id: e.encounter_id, payer_code: x.payer_code || e.payer_code || '' };
      if (e.triage_level && e.triage_level <= 2) n.clinical_priority = e.triage_level;
      if (!x.dpjp_user_id) {
        if (e.dpjp) Object.assign(n, { dpjp_user_id: e.dpjp.id, dpjp: e.dpjp });
        else if (me && DOCTOR_GROUPS.includes(me.group_kode)) Object.assign(n, { dpjp_user_id: me.id, dpjp: { id: me.id, nama: me.nama, group: me.group_nama } });
      }
      return n;
    });
    setMiss(m => ({ ...m, pasien: false }));
  }
  const toggle = n => set({ needs: f.needs.includes(n) ? f.needs.filter(x => x !== n) : [...f.needs, n] });
  const done = { pasien: !!sel && !sel.open_request, tujuan: !!f.target_care_type, dpjp: !!f.dpjp_user_id && !!f.clinical_priority, klinis: true, admin: true };
  const required = [['pasien', 'Pasien / kunjungan'], ['dpjp', 'DPJP']].filter(([k]) => !done[k]);
  const go = k => document.getElementById(`rq-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  async function save() {
    if (required.length) {
      setMiss(Object.fromEntries(required.map(([k]) => [k, true])));
      go(required[0][0]);
      toast('Lengkapi dulu', sel?.open_request ? 'Pasien ini sudah memiliki permintaan bed yang masih berjalan.' : `Belum diisi: ${required.map(r => r[1]).join(', ')}.`, 'warn');
      return;
    }
    setBusy(true);
    try { const { dpjp, ...body } = f; const r = await api('/api/bed/requests', 'POST', body); toast('Permintaan bed diajukan', `${r.request_number} · mencari bed yang sesuai`); onSaved(r.request_id); }
    catch (e) {
      const k = { dpjp_user_id: 'dpjp', preferred_ward_id: 'tujuan' }[e.data?.field] || (e.status === 404 ? 'pasien' : null);
      if (k) { setMiss({ [k]: true }); go(k); }
      toast('Belum dapat diajukan', e.message, 'danger');
    }
    setBusy(false);
  }
  const Sec = ({ k, n, title, hint, children }) => (
    <section id={`rq-${k}`} className={`rq-card${miss[k] ? ' miss' : ''}`}>
      <header><span className={`rq-num${done[k] && k !== 'klinis' && k !== 'admin' ? ' ok' : ''}`}>{done[k] && k !== 'klinis' && k !== 'admin' ? <Check size={14} strokeWidth={3} /> : n}</span>
        <div><h4>{title}</h4>{hint && <p>{hint}</p>}</div></header>
      {children}
    </section>
  );
  const ward = wards?.find(w => w.ward_id === f.preferred_ward_id);
  return (
    <Panel wide onClose={onClose} title="Permintaan bed baru" sub="Keputusan rawat inap → rekomendasi bed otomatis"
      footer={<>
        <div className={`rq-foot-st${required.length ? '' : ' ok'}`} aria-live="polite">
          {required.length ? <><AlertTriangle size={16} /> <span>Belum lengkap: <b>{required.map(r => r[1]).join(', ')}</b></span></> : <><CheckCircle2 size={16} /> <span>Siap diajukan{ward ? <> · <b>{ward.name}</b></> : ''}</span></>}
        </div>
        <div className="rq-foot-a"><button className="btn" onClick={onClose}>Batal</button>
          <button className={`btn primary${required.length ? ' is-incomplete' : ''}`} disabled={busy} onClick={save}><Send size={16} /> {busy ? 'Mengajukan…' : 'Ajukan & cari bed'}</button></div>
      </>}>
      <ol className="rq-steps" aria-label="Kelengkapan">{RQ_STEPS.map(([k, l], i) => <li key={k}><button type="button" className={`${done[k] && i < 3 ? 'ok' : ''}${miss[k] ? ' miss' : ''}`} onClick={() => go(k)}><span>{done[k] && i < 3 ? <Check size={12} strokeWidth={3} /> : i + 1}</span>{l}</button></li>)}</ol>

      {Sec({ k: 'pasien', n: 1, title: 'Pasien & kunjungan', hint: sel ? null : 'Pilih kunjungan IGD / rawat jalan yang diputuskan rawat inap.', children: <>
        {loadingSel ? <div className="rq-pt skel" aria-busy="true"><span className="rq-av" /><div><b>Memuat data kunjungan…</b><small className="muted">Dari keputusan MRS</small></div></div>
          : sel ? <>
            <div className="rq-pt">
              <span className="rq-av" aria-hidden="true">{encName(sel).trim().charAt(0).toUpperCase() || '?'}</span>
              <div className="rq-pt-b"><b>{encName(sel)}</b>
                <small><span className="mono">{sel.mrn || '—'}</span> · <span className="mono">{sel.encounter_number}</span>{sel.gender_code === 'female' ? ' · P' : sel.gender_code === 'male' ? ' · L' : ''}{age(sel.birth_date) != null ? ` · ${age(sel.birth_date)} th` : ''}</small>
                <div className="rq-pt-tags"><EsiChip level={sel.triage_level} /><span className="rq-tag">{sel.encounter_class === 'EMER' ? 'IGD' : sel.clinic_name || 'Rawat jalan'}</span>{sel.payer_code && <span className="rq-tag">{sel.payer_code}</span>}
                  {sel.location && <span className="rq-tag">{sel.location}</span>}</div>
              </div>
              <button type="button" className="btn sm" onClick={() => { setSel(null); set({ encounter_id: null }); }}>Ganti</button>
            </div>
            {sel.open_request && <p className="nc-callout warn small"><AlertTriangle size={15} /> Pasien ini sudah memiliki permintaan bed yang masih berjalan — buka dari daftar “Berjalan”.</p>}
          </> : <>
            {notFound && <p className="nc-callout warn small"><AlertTriangle size={15} /> Kunjungan dari keputusan MRS tidak ditemukan atau sudah selesai. Cari pasien di bawah.</p>}
            <div className="nc-search sm"><Search size={16} aria-hidden="true" /><input value={qv} onChange={e => setQ(e.target.value)} placeholder="Cari nama, No. RM, atau no. kunjungan" aria-label="Cari kunjungan" /></div>
            <ul className="rq-encs">{encs.map(e => <li key={e.encounter_id}><button type="button" disabled={!!e.open_request} onClick={() => pick(e)}>
              <EsiChip level={e.triage_level} /><span className="rq-encs-n"><b>{encName(e)}</b><small className="mono">{e.mrn || '—'} · {e.encounter_number}</small></span>
              <span className="rq-tag">{e.open_request ? 'Sudah diajukan' : e.encounter_class === 'EMER' ? 'IGD' : e.clinic_name || 'RJ'}</span></button></li>)}
              {!encs.length && <li className="muted small rq-empty">Tidak ada kunjungan aktif yang cocok.</li>}</ul>
          </>}
      </> })}

      {Sec({ k: 'tujuan', n: 2, title: 'Tujuan & keputusan', hint: 'Jenis unit menentukan bed yang layak secara klinis.', children: <>
        <div className="rq-dec" role="radiogroup" aria-label="Keputusan">
          {[['admit', 'Rawat inap (MRS)', 'Pasien masuk ruang perawatan'], ['observation', 'Observasi', 'Pemantauan singkat sebelum keputusan akhir']].map(([k, l, h]) =>
            <button key={k} type="button" role="radio" aria-checked={f.decision === k} className={f.decision === k ? 'on' : ''} onClick={() => set({ decision: k })}><b>{l}</b><small>{h}</small></button>)}
        </div>
        <label className="rq-lbl">Jenis unit</label>
        <div className="bm-choices">{Object.entries(CARE).filter(([k]) => k !== 'igd').map(([k, l]) => <button key={k} type="button" className={f.target_care_type === k ? 'on' : ''} aria-pressed={f.target_care_type === k} onClick={() => set({ target_care_type: k, preferred_ward_id: null })}>{l}</button>)}</div>
        <label className="rq-lbl">Ruangan tujuan <span className="muted small">(opsional — diprioritaskan pada rekomendasi)</span></label>
        <div className="rq-wards" role="radiogroup" aria-label="Ruangan tujuan">
          <button type="button" role="radio" aria-checked={!f.preferred_ward_id} className={!f.preferred_ward_id ? 'on' : ''} onClick={() => set({ preferred_ward_id: null })}><b>Semua yang sesuai</b><small>Sistem memilih bed terbaik</small></button>
          {wards == null && <span className="muted small rq-empty">Memuat ruangan…</span>}
          {wards?.map(w => <button key={w.ward_id} type="button" role="radio" aria-checked={f.preferred_ward_id === w.ward_id} className={`${f.preferred_ward_id === w.ward_id ? 'on' : ''}${w.available ? '' : ' full'}`} onClick={() => set({ preferred_ward_id: w.ward_id })}>
            <b>{w.name}</b><small>{w.building}{w.level != null ? ` · Lt ${w.level}` : ''}</small><span className={`rq-avail${w.available ? '' : ' none'}`}>{w.available ? `${w.available} bed kosong` : 'Penuh'}</span></button>)}
        </div>
        {ward && !ward.available && <p className="nc-callout warn small"><AlertTriangle size={15} /> {ward.name} sedang penuh — permintaan tetap bisa diajukan; sistem akan merekomendasikan bed alternatif yang aman.</p>}
      </> })}

      {Sec({ k: 'dpjp', n: 3, title: 'Prioritas klinis & DPJP', hint: `ESI triase ${sel?.triage_level ? sel.triage_level : 'belum ada'} — prioritas tetap ditetapkan klinisi.`, children: <>
        <div className="bm-prios">{Object.entries(PRIORITY).map(([k, [l, h]]) => <button key={k} type="button" className={`p-${k}${Number(f.clinical_priority) === Number(k) ? ' on' : ''}`} aria-pressed={Number(f.clinical_priority) === Number(k)} onClick={() => set({ clinical_priority: Number(k) })}><b>{l}</b><small>{h}</small></button>)}</div>
        <label className="rq-lbl" htmlFor="rq-dpjp-in">DPJP yang memutuskan rawat inap <i className="req">*</i></label>
        <DoctorPick id="rq-dpjp-in" value={f.dpjp} onChange={d => set({ dpjp: d, dpjp_user_id: d?.id || null })} />
        <p className="muted small">Saat pasien dialokasikan, dokter ini otomatis menjadi DPJP utama episode.</p>
      </> })}

      {Sec({ k: 'klinis', n: 4, title: 'Kebutuhan klinis', hint: 'Opsional — hanya bed yang memenuhi kebutuhan ini yang direkomendasikan.', children: <>
        <div className="bm-choices">{Object.entries(CAP).map(([k, v]) => { const I = v.icon; return <button key={k} type="button" className={f.needs.includes(k) ? 'on' : ''} aria-pressed={f.needs.includes(k)} onClick={() => toggle(k)}><I size={15} /> {v.label}</button>; })}</div>
        <label className="rq-lbl">Isolasi</label>
        <div className="bm-choices">{Object.entries(ISO).map(([k, l]) => <button key={k} type="button" className={f.isolation_need === k ? 'on' : ''} aria-pressed={f.isolation_need === k} onClick={() => set({ isolation_need: k })}>{l}</button>)}</div>
        <label className="rq-lbl" htmlFor="rq-note">Catatan klinis singkat</label>
        <textarea id="rq-note" rows={2} value={f.clinical_notes || ''} placeholder="Mis. diagnosis kerja, kebutuhan khusus, alergi penting" onChange={e => set({ clinical_notes: e.target.value })} />
      </> })}

      {Sec({ k: 'admin', n: 5, title: 'Preferensi administratif', hint: 'Opsional — dipertimbangkan setelah kelayakan klinis.', children: (
        <div className="rq-admin">
          <div className="rg-field"><label htmlFor="rq-hak">Kelas hak</label><select id="rq-hak" value={f.class_entitlement || ''} onChange={e => set({ class_entitlement: e.target.value || null })}><option value="">—</option>{CLASSES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="rq-pil">Kelas pilihan</label><select id="rq-pil" value={f.class_preference || ''} onChange={e => set({ class_preference: e.target.value || null })}><option value="">—</option>{CLASSES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="rq-pj">Penjamin</label><input id="rq-pj" value={f.payer_code || ''} onChange={e => set({ payer_code: e.target.value.toUpperCase() })} /></div>
        </div>) })}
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
  // Perawat ruangan tujuan (tanpa hak alokasi) menerima langsung: reservasi → konfirmasi → alokasi dalam satu langkah
  const wardOnly = !can.allocate && can.ward;
  const mine = wid => !!(can.wardAll || (can.wards || []).includes(wid));
  async function reserve(bed, override_reason) {
    const accept = wardOnly;
    try { await api('/api/bed/reservations', 'POST', { request_id: id, bed_id: bed.bed_id, override_reason, accept });
      toast(accept ? 'Pasien diterima di ruangan' : 'Bed direservasi', accept ? `${candLoc(bed)} · pasien tampil di worklist ruangan` : `${candLoc(bed)} · 30 menit`); setOv(null); setReason(''); load(); onChanged(); }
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
        <div className="row">{row.reservation.status === 'active' && can.ward && mine(row.reservation.ward_id) && <button className="btn primary" onClick={() => res('confirm', 'Ruangan siap menerima')}>Konfirmasi ruangan siap</button>}
          {row.reservation.status === 'active' && !(can.ward && mine(row.reservation.ward_id)) && <span className="muted small">Menunggu konfirmasi ruangan tujuan ({row.reservation.ward})</span>}
          {row.reservation.status === 'confirmed' && (can.allocate || (can.ward && mine(row.reservation.ward_id))) && <button className="btn primary" onClick={() => res('allocate', 'Pasien dialokasikan')}>Alokasikan & pindahkan</button>}
          {(can.allocate || (can.ward && mine(row.reservation.ward_id))) && <button className="btn" onClick={() => { const x = prompt('Alasan melepas reservasi:'); if (x) res('release', 'Reservasi dilepas', { reason: x }); }}>Lepas</button>}</div>
      </section>}
      {row?.assignment && <div className="nc-callout"><CheckCircle2 size={16} /> <span>Teralokasi sejak {fmtTime(row.assignment.started_at)}{row.assignment.status !== 'active' ? ' (penempatan awal; pasien sudah dipindah/pulang)' : ''}:</span><Loc x={row.assignment} /></div>}

      {r.status === 'submitted' && <section className="nc-sec">
        <h4>{d.scoped ? `Bed kosong di ruangan Anda (${d.total} lolos kriteria keselamatan)` : `Rekomendasi bed (${d.total} lolos kriteria keselamatan)`}</h4>
        {wardOnly && <p className="nc-callout small"><CheckCircle2 size={15} /> <span>Anda perawat ruangan tujuan: pilih bed lalu <b>Terima pasien</b> — reservasi, konfirmasi, dan alokasi diproses sekaligus sehingga pasien langsung tampil di worklist ruangan Anda.</span></p>}
        {wardOnly && !(can.wards || []).length && <div className="nc-callout warn"><AlertTriangle size={16} /> <span>Akun Anda belum terhubung ke ruangan rawat inap mana pun. Minta admin mengisi <b>Penempatan unit</b> di Master User (mis. TULIP), atau hubungi Admisi.</span></div>}
        {d.excludedTotal > 0 && <div className="bm-excl">{Object.entries(d.excluded).map(([k, n]) => <span key={k}>{n} × {k}</span>)}</div>}
        {!d.candidates.length && <div className="nc-callout warn"><AlertTriangle size={16} /> {d.scoped ? 'Tidak ada bed kosong yang sesuai di ruangan Anda (cek status bed di Denah, atau jenis unit/kebutuhan pada permintaan).' : 'Tidak ada bed yang lolos hard constraints. Koordinasikan dengan ruangan/IPSRS atau tinjau kebutuhan.'}</div>}
        <ol className="bm-cands">{d.candidates.map((c, i) => (
          <li key={c.bed_id} className={i === 0 ? 'is-best' : ''}>
            <div className="bm-cand-h"><span className="bm-rank">{i + 1}</span><div style={{ flex: 1, minWidth: 0 }}><b>{candLoc(c)}</b>
              <div className="muted small">{CARE[c.care_type]}{c.class_code !== 'NONE' ? ` · Kelas ${c.class_code}` : ''} · <Caps list={c.capabilities} size={12} /></div></div>
              <span className="bm-score" title="Skor kecocokan">{c.score}</span></div>
            <ul className="bm-why">{c.reasons.map(x => <li key={x} className="ok">{x}</li>)}{c.notes.map(x => <li key={x} className="warn">{x}</li>)}</ul>
            {can.allocate && <button className={`btn sm${i === 0 ? ' primary' : ''}`} onClick={() => reserve(c)}>{i === 0 ? 'Reservasi rekomendasi' : 'Pilih bed ini'}</button>}
            {wardOnly && <button className={`btn sm${i === 0 ? ' primary' : ''}`} onClick={() => reserve(c)}><CheckCircle2 size={14} /> Terima pasien di bed ini</button>}
          </li>))}</ol>
        {!can.allocate && !can.ward && <p className="muted small">Reservasi dilakukan Admisi / koordinator bed, atau perawat ruangan tujuan menerima pasien langsung.</p>}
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
