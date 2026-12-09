'use client';
/* Penandaan lokasi operasi per prosedur (Blueprint ORMS v2.0 bab 15 & 16.4).
   Dua status terpisah dan tidak saling menggantikan: Rencana digital (peta 3D) dan Penandaan fisik (dilakukan → diverifikasi).
   Satu komponen dipakai ulang di Persiapan, Time Out, dan Tindakan — tidak ada layar penandaan kedua. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Eye, Info, Layers, MapPin, Minus, Move3d, Plus, Printer, RotateCcw, Rotate3d, Ruler, ShieldCheck, Tags, Trash2, X } from 'lucide-react';
import { Modal, useToast } from '../ui';
import { Lat, LATERALITY, fmt, hm } from './common';
import Body3D, { SIDE, printBlueprint, sheetLayout } from './Body3D';
import { INFO, SYSTEMS } from './anatomy';

const ORG = ['resp', 'cardio', 'digest', 'urin', 'repro', 'endo', 'lymph'];
const PRESETS = {
  surface: { label: 'Permukaan', sys: ['integ'], opac: { skin: 1, muscle: 1, bone: 1 } },
  muscle: { label: 'Otot', sys: ['muscle'], opac: { skin: 1, muscle: 1, bone: 1 }, labels: true },
  organ: { label: 'Organ dalam', sys: ['integ', 'skel', ...ORG], opac: { skin: 0.18, muscle: 1, bone: 0.35 }, labels: true, focus: [1.12, 2.0] },
  skel: { label: 'Kerangka', sys: ['skel'], opac: { skin: 1, muscle: 1, bone: 1 }, labels: true },
  nerve: { label: 'Saraf & pembuluh', sys: ['integ', 'skel', 'nerve', 'cardio', 'lymph'], opac: { skin: 0.15, muscle: 1, bone: 0.3 }, labels: true },
  split: { label: 'Belah otot | organ', sys: ['integ', 'muscle', 'skel', 'nerve', ...ORG], opac: { skin: 0.3, muscle: 1, bone: 1 }, split: true, labels: true },
};
export const PROC_COLORS = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2'];
const TYPES = { SITE: 'Lokasi tindakan', INCISION: 'Rencana insisi', ACCESS: 'Akses / port', AREA: 'Area tindakan' };
const LAT_REQ = ['RIGHT', 'LEFT', 'BILATERAL'];
export const sexOf = g => (g === 'female' ? 'female' : g === 'male' ? 'male' : null);
const SEX_L = { male: 'Laki-laki', female: 'Perempuan' };

function planIssue(lat, markers) {
  const sides = new Set(markers.map(m => m.side));
  if (!markers.length) return 'Belum ada penanda pada model.';
  if (lat === 'RIGHT' && sides.has('LEFT')) return 'Lateralitas KANAN, tetapi ada penanda di sisi KIRI.';
  if (lat === 'LEFT' && sides.has('RIGHT')) return 'Lateralitas KIRI, tetapi ada penanda di sisi KANAN.';
  if (lat === 'BILATERAL' && !(sides.has('RIGHT') && sides.has('LEFT'))) return 'Prosedur BILATERAL memerlukan penanda di kanan dan kiri.';
  return null;
}

/* ---------- Kartu per prosedur ---------- */
export function SiteMarking({ p, kase, can, act, setModal, compact = false, onOpen }) {
  const m = p.marking || {};
  const plan = m.plan;
  const needs = LAT_REQ.includes(p.laterality);
  const color = PROC_COLORS[(p.seq - 1) % PROC_COLORS.length];
  const phys = m.status === 'PHYSICAL_VERIFIED' ? 'verified' : m.status === 'PHYSICAL_PERFORMED' ? 'performed' : m.status === 'NOT_REQUIRED' ? 'na' : 'none';
  const body = status => ({ action: 'marking', case_id: kase.case_id, procedure_id: p.procedure_id, status, laterality: p.laterality });
  const save = (status, msg) => act(body(status), msg).catch(() => {});
  const issue = plan ? planIssue(p.laterality, plan.markers || []) : null;
  return (
    <div className={`sp-card${needs ? ' need' : ''}${compact ? ' compact' : ''}`} style={{ '--pc': color }}>
      <button type="button" className="sp-thumb" onClick={() => onOpen(p.procedure_id)} aria-label={`Buka peta 3D ${p.name}`}>
        {plan?.thumb ? <img src={plan.thumb} alt={`Rencana lokasi digital versi ${plan.version}`} /> : <Move3d size={26} aria-hidden="true" />}
        <span>{plan ? `${plan.markers?.length || 0} penanda` : 'Peta 3D'}</span>
      </button>
      <div className="sp-b">
        <div className="sp-h"><span className="sp-dot" aria-hidden="true" /><b>{p.name}</b><Lat v={p.laterality} />{m.reverify && <span className="dc-pill bad">Verifikasi ulang</span>}</div>
        {p.region && <small className="sp-region"><MapPin size={12} aria-hidden="true" /> {p.region}</small>}
        <div className="sp-st">
          <span className={`sp-s ${plan?.status === 'CONFIRMED' ? 'ok' : plan ? 'warn' : m.status === 'OPERATOR_CONFIRMED' ? 'info' : 'mute'}`}>
            <i>Rencana digital</i><b>{plan?.status === 'CONFIRMED' ? `Dikonfirmasi · v${plan.version}` : plan ? `Draf · v${plan.version}` : m.status === 'OPERATOR_CONFIRMED' ? 'Dikonfirmasi operator (tanpa peta)' : 'Belum dibuat'}</b>
            {plan && <small>{plan.by_name} · {fmt(plan.at)}</small>}</span>
          <span className={`sp-s ${phys === 'verified' ? 'ok' : phys === 'performed' ? 'info' : phys === 'na' ? 'mute' : needs ? 'bad' : 'mute'}`}>
            <i>Penandaan fisik</i><b>{phys === 'verified' ? 'Terverifikasi' : phys === 'performed' ? 'Sudah dilakukan · menunggu verifikasi' : phys === 'na' ? 'Tidak diperlukan' : needs ? 'Belum dilakukan' : 'Belum dicatat'}</b>
            {m.physical?.performed_by_name && <small>Dilakukan: {m.physical.performed_by_name} · {hm(m.physical.performed_at)}</small>}
            {m.physical?.verified_by_name && <small>Verifikasi: {m.physical.verified_by_name} · {hm(m.physical.verified_at)}</small>}
            {phys === 'na' && m.note && <small>{m.note}</small>}</span>
        </div>
        {issue && plan && <small className="sp-warn"><AlertTriangle size={13} aria-hidden="true" /> {issue}</small>}
        <div className="or-acts">
          <button className="btn sm" onClick={() => onOpen(p.procedure_id)}><Move3d size={14} aria-hidden="true" /> {can ? (plan ? 'Ubah peta 3D' : 'Buat peta 3D') : 'Lihat peta 3D'}</button>
          {can && needs && phys === 'none' && <button className="btn sm" onClick={() => save('PHYSICAL_PERFORMED', 'Penandaan fisik dicatat')}>Penandaan fisik dilakukan</button>}
          {can && needs && phys !== 'verified' && <button className="btn sm primary" onClick={() => save('PHYSICAL_VERIFIED', 'Penandaan fisik terverifikasi')}><Check size={14} aria-hidden="true" /> Penandaan fisik terverifikasi</button>}
          {can && !needs && !m.status && !plan && <button className="btn sm" onClick={() => setModal({ t: 'reason', title: 'Penandaan tidak diperlukan', label: 'Alasan', body: body('NOT_REQUIRED'), field: 'note', ok: 'Dicatat' })}>Tidak diperlukan</button>}
          {can && !compact && <button className="btn sm" onClick={() => setModal({ t: 'reason', title: `Ubah lateralitas — ${p.name}`, label: 'Alasan perubahan (versi lama tetap tersimpan, verifikasi ulang diaktifkan)', field: 'note', select: { name: 'laterality', value: p.laterality, options: LATERALITY },
            body: { action: 'marking', case_id: kase.case_id, procedure_id: p.procedure_id, status: 'OPERATOR_CONFIRMED' }, ok: 'Lateralitas diubah — lakukan verifikasi ulang' })}>Ubah lateralitas</button>}
        </div>
      </div>
    </div>
  );
}

/* ---------- Workspace peta 3D (v0.71.0) ----------
   Alur sistematis 3 langkah: 1 Tandai lokasi → 2 Periksa sisi → 3 Konfirmasi. Penampil dengan bilah alat melayang;
   mode "Cetak biru" menampilkan kerangka berskala dengan tinggi total dari TTV pasien. */
const SCALES = [5, 10, 15, 20, 25];
export function SitePlanModal({ kase, procId, editable, act, onClose, anthro }) {
  const toast = useToast();
  const procs = kase.procedures.filter(p => !['NOT_PERFORMED', 'ABORTED'].includes(p.status));
  const [active, setActive] = useState(procId);
  const p = procs.find(x => x.procedure_id === active) || procs[0];
  const known = sexOf(kase.gender_code);
  const [sex, setSex] = useState(known || p?.marking?.plan?.model?.sex || 'male');
  const [drafts, setDrafts] = useState(() => Object.fromEntries(procs.map(x => [x.procedure_id, (x.marking?.plan?.markers || []).map(mk => ({ ...mk }))])));
  const [adding, setAdding] = useState(editable && !(p?.marking?.plan?.markers || []).length);
  const [sel, setSel] = useState(null);
  const [systems, setSystems] = useState({ integ: true });
  const [opac, setOpac] = useState({ skin: 1, muscle: 1, bone: 1 });
  const [split, setSplit] = useState(false);
  const [labels, setLabels] = useState(false);
  const [info, setInfo] = useState(null);
  const [exp, setExp] = useState(true);
  useEffect(() => { try { if (window.innerWidth < 700) setExp(false); } catch { /* abaikan */ } }, []);
  const [mode, setMode] = useState('anatomy');
  const [spin, setSpin] = useState(false);
  const [cur, setCur] = useState('anterior');
  const ttvH = anthro?.height ? Math.round(Number(anthro.height)) : null;
  const [hIn, setHIn] = useState(String(ttvH || (sex === 'female' ? 155 : 165)));
  const [scale, setScale] = useState(10);
  const [consent, setConsent] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [hist, setHist] = useState(false);
  const view = useRef(null);
  const sets = useMemo(() => procs.map(x => ({ id: x.procedure_id, color: PROC_COLORS[(x.seq - 1) % PROC_COLORS.length], tag: procs.length > 1 ? `#${x.seq}·` : '', active: x.procedure_id === p?.procedure_id, markers: drafts[x.procedure_id] || [] })),
    [kase.procedures, drafts, p?.procedure_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const hNum = Number(hIn);
  const hOk = Number.isFinite(hNum) && hNum >= 40 && hNum <= 250;
  const hSource = ttvH && hNum === ttvH ? `Tinggi badan TTV ${fmt(anthro.measured_at)}` : ttvH ? 'Input manual (berbeda dari TTV)' : 'Estimasi — TTV belum mencatat tinggi badan';
  const bp = useMemo(() => (hOk ? { height: hNum, scale, source: hSource } : null), [hOk, hNum, scale, hSource]);
  if (!p) return null;
  const plan = p.marking?.plan;
  const can = editable && !['COMPLETED', 'NOT_PERFORMED', 'ABORTED'].includes(p.status);
  const markers = drafts[p.procedure_id] || [];
  const setMarkers = list => setDrafts(d => ({ ...d, [p.procedure_id]: list }));
  const dirty = JSON.stringify(markers) !== JSON.stringify(plan?.markers || []);
  const issue = planIssue(p.laterality, markers);
  const confirmedOld = plan?.status === 'CONFIRMED';
  const selM = sel && sel.set === p.procedure_id ? markers[sel.i] : null;
  const editM = (i, patch) => setMarkers(markers.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const color = PROC_COLORS[(p.seq - 1) % PROC_COLORS.length];
  const bpm = mode === 'blueprint';
  const preset = k => { const P = PRESETS[k]; setSystems(Object.fromEntries(P.sys.map(x => [x, true]))); setOpac(P.opac); setSplit(!!P.split); if (P.labels != null) setLabels(P.labels); setInfo(null);
    if (P.focus) view.current?.focus(...P.focus); else view.current?.view('reset'); };
  const toggleSys = k => setSystems(v => { const n = { ...v, [k]: !v[k] }; if (!Object.values(n).some(Boolean)) return v;
    if (k !== 'integ' && n[k] && n.integ && opac.skin > 0.6) setOpac(o => ({ ...o, skin: 0.25 })); // tampilkan isi: kulit dibuat transparan
    if (k !== 'muscle' && k !== 'integ' && n[k] && n.muscle && opac.muscle > 0.6) setOpac(o => ({ ...o, muscle: 0.35 }));
    return n; });
  const switchProc = id => { setActive(id); setSel(null); setConsent(false); setReason(''); };
  const step = !markers.length ? 1 : issue ? 2 : 3;
  const submit = async status => {
    setBusy(true);
    try {
      const thumb = view.current?.snapshot(240);
      await act({ action: 'site_plan', case_id: kase.case_id, procedure_id: p.procedure_id, status, markers, thumb, consent_ok: consent, reason, model_sex: sex },
        status === 'CONFIRMED' ? 'Rencana digital dikonfirmasi' : 'Draf rencana digital disimpan');
      onClose();
    } catch { /* pesan server tampil sebagai toast */ } finally { setBusy(false); }
  };
  const printSheet = () => {
    if (!hOk) return;
    const L = sheetLayout(hNum, scale);
    if (!L.fitsA4) { toast('Skala terlalu besar untuk A4', `Gambar 1:${scale} setinggi ${(hNum / scale).toLocaleString('id-ID', { maximumFractionDigits: 1 })} cm tidak muat di A4 — pilih skala 1:${SCALES.find(s => sheetLayout(hNum, s).fitsA4) || 25}.`, 'warn'); return; }
    const img = view.current?.sheetImage(); if (!img) return;
    printBlueprint({ img, height: hNum, scale, source: hSource, sex, title: `Kerangka — ${p.name}` });
  };
  const sideView = { RIGHT: 'right', LEFT: 'left' }[p.laterality];
  return (
    <Modal wide title={<span className="or-mt"><Move3d size={18} aria-hidden="true" /> Peta lokasi operasi 3D</span>} onClose={onClose}
      footer={<>
        <span className="lp-foot">{can && dirty ? <><i className="lp-dirty" aria-hidden="true" /> Perubahan belum disimpan</> : plan ? `Tersimpan · v${plan.version}` : ''}</span>
        <button className="btn" onClick={onClose}>{can && dirty ? 'Batal' : 'Tutup'}</button>
        {can && <button className="btn" disabled={busy || (!dirty && plan) || (confirmedOld && reason.trim().length < 5)} onClick={() => submit('DRAFT')}>Simpan draf</button>}
        {can && <button className="btn primary" disabled={busy || !!issue || !consent || (confirmedOld && reason.trim().length < 5) || (!dirty && confirmedOld)} onClick={() => submit('CONFIRMED')}><ShieldCheck size={15} aria-hidden="true" /> Konfirmasi rencana</button>}
      </>}>
      <div className="sp-ws lp-ws">
        <div className="sp-stage">
          {procs.length > 1 && <div className="sp-procs" role="tablist" aria-label="Prosedur">{procs.map(x => <button key={x.procedure_id} role="tab" aria-selected={x.procedure_id === p.procedure_id} className={x.procedure_id === p.procedure_id ? 'on' : ''}
            style={{ '--pc': PROC_COLORS[(x.seq - 1) % PROC_COLORS.length] }} onClick={() => switchProc(x.procedure_id)}><i aria-hidden="true" />#{x.seq} {x.name}<small>{x.operator_name || 'Operator belum ditetapkan'}</small></button>)}</div>}

          <div className="sp-canvas lp-canvas">
            <Body3D ref={view} sex={sex} sets={sets} editable={can} adding={adding && can} selected={sel} systems={systems} opac={opac} split={split} labels={labels} onInfo={setInfo} insetLeft={!bpm && exp ? 222 : 0} height={540}
              mode={mode} bp={bp} autoRotate={spin} onView={setCur}
              onPick={mk => { if (markers.length >= 12) { toast('Batas penanda', 'Maksimal 12 penanda per prosedur.', 'warn'); return; } setMarkers([...markers, { ...mk, type: 'SITE', note: '' }]); setSel({ set: p.procedure_id, i: markers.length }); setAdding(false); }}
              onSelect={s => { if (s && s.set !== p.procedure_id) switchProc(s.set); setSel(s); }} />
            <div className="lp-fl lp-tl">
              <div className="lp-seg" role="group" aria-label="Mode tampilan">
                <button type="button" className={!bpm ? 'on' : ''} aria-pressed={!bpm} onClick={() => setMode('anatomy')}><Move3d size={14} aria-hidden="true" /> Anatomi</button>
                <button type="button" className={bpm ? 'on' : ''} aria-pressed={bpm} onClick={() => { setMode('blueprint'); setSpin(false); setAdding(false); }}><Ruler size={14} aria-hidden="true" /> Cetak biru</button>
              </div>
            </div>
            <div className="lp-fl lp-tr">
              <div className="lp-seg lp-views" role="group" aria-label="Arah pandang">
                {[['anterior', 'A', 'Anterior'], ['posterior', 'P', 'Posterior'], ['right', 'Ka', 'Lateral kanan'], ['left', 'Ki', 'Lateral kiri']].map(([k, s, l]) =>
                  <button key={k} type="button" className={cur === k ? 'on' : ''} title={l} aria-label={l} onClick={() => view.current?.view(k)}>{s}</button>)}
              </div>
              <div className="lp-seg lp-ic" role="group" aria-label="Kamera">
                <button type="button" onClick={() => view.current?.zoom(0.8)} aria-label="Perbesar" title="Perbesar"><Plus size={15} /></button>
                <button type="button" onClick={() => view.current?.zoom(1.25)} aria-label="Perkecil" title="Perkecil"><Minus size={15} /></button>
                <button type="button" onClick={() => view.current?.view('reset')} aria-label="Atur ulang tampilan" title="Atur ulang"><RotateCcw size={15} /></button>
                {!bpm && <button type="button" className={spin ? 'on' : ''} aria-pressed={spin} onClick={() => setSpin(v => !v)} aria-label="Putar otomatis" title="Putar otomatis"><Rotate3d size={15} /></button>}
              </div>
            </div>
            {!bpm && <div className={`lp-exp${exp ? ' open' : ''}`}>
              <button type="button" className="lp-exp-h" aria-expanded={exp} onClick={() => setExp(v => !v)}><Layers size={14} aria-hidden="true" /> Penjelajah Anatomi<ChevronDown size={14} aria-hidden="true" /></button>
              {exp && <div className="lp-exp-b">
                <ul>{SYSTEMS.map(([k, l, c]) => <li key={k}><span className="lp-dotc" style={{ background: c }} aria-hidden="true" /><span className="lp-sn">{l}</span>
                  <button type="button" role="switch" aria-checked={!!systems[k]} aria-label={l} className={`lp-sw${systems[k] ? ' on' : ''}`} onClick={() => toggleSys(k)}><i /></button></li>)}</ul>
                <div className="lp-sl">{[['skin', 'Kulit', 'integ'], ['muscle', 'Otot', 'muscle'], ['bone', 'Tulang', 'skel']].map(([k, l, sy]) => <div key={k} className={systems[sy] ? '' : 'off'}>
                  <span>{l}</span><input type="range" min="0.05" max="1" step="0.05" value={opac[k]} aria-label={`Transparansi ${l.toLowerCase()}`} disabled={!systems[sy]} onChange={e => setOpac(o => ({ ...o, [k]: Number(e.target.value) }))} /><b>{Math.round(opac[k] * 100)}%</b></div>)}</div>
                <div className="lp-tg">
                  <button type="button" className={labels ? 'on' : ''} aria-pressed={labels} onClick={() => setLabels(v => !v)}><Tags size={13} aria-hidden="true" /> Label</button>
                  <button type="button" className={split ? 'on' : ''} aria-pressed={split} onClick={() => { const n = !split; setSplit(n); if (n) { setSystems(v => ({ ...v, integ: true, muscle: true })); setOpac(o => ({ ...o, muscle: 1 })); } }}>◐ Belah</button>
                </div>
              </div>}
            </div>}
            {!bpm && info && <div className="lp-info-card" role="status">
              <button type="button" className="lp-x" aria-label="Tutup info" onClick={() => setInfo(null)}><X size={14} /></button>
              <i><Info size={12} aria-hidden="true" /> Struktur</i><b>{info.label}</b>
              <span className="lp-tags">{SYSTEMS.filter(x => x[0] === info.sys).map(x => <em key={x[0]} style={{ '--c': x[2] }}>{x[1]}</em>)}<em>{SIDE[info.side]}</em></span>
              <p>{INFO[info.code] || INFO[info.layer === 'muscle' ? 'muscle' : info.layer === 'skin' ? 'skin' : ''] || 'Struktur anatomi pada model generik.'}</p>
            </div>}
            {can && !bpm && <button type="button" className={`lp-fab${adding ? ' on' : ''}`} aria-pressed={adding} onClick={() => setAdding(v => !v)} style={{ '--pc': color }}>
              <MapPin size={16} aria-hidden="true" /> {adding ? 'Ketuk lokasi pada model…' : 'Tambah penanda'}</button>}
          </div>

          {!bpm ? <div className="lp-bar">
            <span className="lp-bl"><Layers size={14} aria-hidden="true" /> Tampilan cepat</span>
            <span className="lp-pre">{Object.entries(PRESETS).map(([k, P]) => <button key={k} type="button" onClick={() => preset(k)}>{P.label}</button>)}</span>
          </div> : <div className="lp-bar lp-bpbar">
            <div className="lp-f"><span>Tinggi total</span><span className="lp-in"><input type="number" inputMode="decimal" min="40" max="250" value={hIn} onChange={e => setHIn(e.target.value)} aria-invalid={!hOk} aria-label="Tinggi total (cm)" /><i>cm</i></span></div>
            <div className="lp-f"><span>Skala</span><select aria-label="Skala gambar" value={scale} onChange={e => setScale(Number(e.target.value))}>{SCALES.map(s => <option key={s} value={s}>1:{s}</option>)}</select></div>
            <span className="lp-calc">{hOk ? <>1 cm gambar = {scale} cm asli → tinggi gambar <b>{(hNum / scale).toLocaleString('id-ID', { maximumFractionDigits: 1 })} cm</b></> : 'Isi tinggi 40–250 cm'}
              <small className={ttvH && hNum === ttvH ? 'ok' : 'warn'}>{hSource}</small></span>
            <button type="button" className="btn sm" disabled={!hOk} onClick={printSheet}><Printer size={14} aria-hidden="true" /> Cetak berskala (A4)</button>
          </div>}
          <small className="or-hint">{bpm ? 'Kerangka tampak ortografik tanpa distorsi perspektif; grid mengikuti zoom (kotak besar = 1 cm gambar). Cetak pada skala 100%.'
            : 'Seret untuk memutar 360° · cubit/roda untuk zoom · dua jari/klik kanan untuk menggeser · ketuk struktur untuk info · ketuk dua kali untuk fokus.'}</small>
        </div>

        <aside className="sp-side">
          <section className="lp-info" style={{ '--pc': color }}>
            <div className="lp-ih"><b>#{p.seq} {p.name}</b>{p.laterality !== 'NA' && <Lat v={p.laterality} />}</div>
            <div className="lp-meta">
              <span><i>Operator</i>{p.operator_name || '—'}</span>
              {p.code && <span><i>ICD-9</i>{p.code}</span>}
              <span><i>Model</i>{known ? `${SEX_L[known]} · identitas` : SEX_L[sex]}</span>
              <span><i>Tinggi</i>{ttvH ? `${ttvH} cm · TTV` : 'belum ada di TTV'}</span>
            </div>
            {!known && <div className="sp-sex"><small>Jenis kelamin di identitas belum diketahui — pilih model sementara:</small>
              <div className="or-seg">{['male', 'female'].map(s => <button type="button" key={s} className={sex === s ? 'on' : ''} onClick={() => setSex(s)}>{SEX_L[s]}</button>)}</div></div>}
          </section>

          <ol className="lp-steps" aria-label="Langkah">
            {[[1, 'Tandai lokasi'], [2, 'Periksa sisi'], [3, 'Konfirmasi']].map(([n, l]) => <li key={n} className={step > n ? 'done' : step === n ? 'cur' : ''}><em>{step > n ? <Check size={12} /> : n}</em>{l}</li>)}
          </ol>

          <section className="lp-sec">
            <h5><span>1</span> Penanda <small>{markers.length}/12</small></h5>
            {!markers.length && <p className="or-hint">{can ? 'Tekan "Tambah penanda" di peta, lalu ketuk lokasi pada model. Kurangi transparansi kulit untuk menandai organ.' : 'Belum ada penanda.'}</p>}
            <ol className="sp-mlist">{markers.map((mk, i) => <li key={i} className={selM === mk ? 'sel' : ''}>
              <button type="button" className="sp-mh" onClick={() => setSel(selM === mk ? null : { set: p.procedure_id, i })}><em style={{ background: color }}>{i + 1}</em><span><b>{mk.anatomy}</b><small>{TYPES[mk.type]} · {mk.layer === 'organ' ? 'organ' : mk.layer === 'bone' ? 'tulang' : 'kulit'}</small></span>
                <strong className={`sp-side-${mk.side.toLowerCase()}`}>{SIDE[mk.side]}</strong></button>
              {selM === mk && <div className="sp-medit">
                <label>Jenis<select value={mk.type} disabled={!can} onChange={e => editM(i, { type: e.target.value })}>{Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                <label>Catatan<input value={mk.note || ''} disabled={!can} maxLength={200} onChange={e => editM(i, { note: e.target.value })} placeholder="mis. insisi transversal 5 cm" /></label>
                {can && <button type="button" className="btn sm danger" onClick={() => { setMarkers(markers.filter((_, j) => j !== i)); setSel(null); }}><Trash2 size={13} aria-hidden="true" /> Hapus</button>}
              </div>}
            </li>)}</ol>
          </section>

          <section className="lp-sec">
            <h5><span>2</span> Kesesuaian sisi</h5>
            {!markers.length ? <p className="or-hint">Menunggu penanda.</p>
              : issue ? <p className="sp-warn"><AlertTriangle size={14} aria-hidden="true" /> {issue}</p>
                : <p className="sp-okm"><Check size={14} aria-hidden="true" /> {LAT_REQ.includes(p.laterality) ? `Sisi penanda sesuai lateralitas ${LATERALITY[p.laterality]}.` : 'Lateralitas tidak berlaku — penanda siap dikonfirmasi.'}</p>}
            {sideView && <button type="button" className="btn sm" onClick={() => view.current?.view(sideView)}>Tampilkan sisi {LATERALITY[p.laterality].toLowerCase()}</button>}
          </section>

          {can && <section className="lp-sec sp-confirm">
            <h5><span>3</span> Konfirmasi</h5>
            {confirmedOld && <label>Alasan perubahan *<textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} placeholder="Versi lama tetap tersimpan; bila lokasi berubah, penandaan fisik wajib diverifikasi ulang." /></label>}
            <label className="or-tick"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> Rencana digital sesuai rencana klinis dan persetujuan tindakan.</label>
          </section>}

          <section className="sp-phys">
            <h5>Penandaan fisik pada pasien</h5>
            <p>{p.marking?.status === 'PHYSICAL_VERIFIED' ? <><Check size={13} aria-hidden="true" /> Terverifikasi oleh {p.marking.physical?.verified_by_name || p.marking.by_name}</> : p.marking?.status === 'PHYSICAL_PERFORMED' ? `Dilakukan oleh ${p.marking.physical?.performed_by_name} — menunggu verifikasi` : 'Belum dicatat'}</p>
            <small>Peta digital bukan tanda fisik dan bukan pengganti Sign In/Time Out. Status fisik dicatat terpisah di kartu prosedur.</small>
          </section>

          {(plan || p.marking?.plan_history?.length > 0) && <section>
            <button type="button" className="sp-hbtn" onClick={() => setHist(v => !v)}><Eye size={14} aria-hidden="true" /> Riwayat versi ({(p.marking?.plan_history?.length || 0) + (plan ? 1 : 0)})</button>
            {hist && <ol className="sp-hist">{[...(plan ? [plan] : []), ...[...(p.marking?.plan_history || [])].reverse()].map(v => <li key={v.version}>
              {v.thumb ? <img src={v.thumb} alt={`Versi ${v.version}`} /> : <span className="sp-nothumb" />}
              <span><b>v{v.version} · {v.status === 'CONFIRMED' ? 'Dikonfirmasi' : 'Draf'}</b><small>{v.by_name} · {fmt(v.at)}</small><small>{(v.markers || []).map(x => `${x.anatomy} (${SIDE[x.side]})`).join(', ') || '—'}</small>{v.reason && <small>Alasan: {v.reason}</small>}</span></li>)}</ol>}
          </section>}
        </aside>
      </div>
    </Modal>
  );
}
