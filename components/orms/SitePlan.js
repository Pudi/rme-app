'use client';
/* Penandaan lokasi operasi per prosedur (Blueprint ORMS v2.0 bab 15 & 16.4).
   Dua status terpisah dan tidak saling menggantikan: Rencana digital (peta 3D) dan Penandaan fisik (dilakukan → diverifikasi).
   Satu komponen dipakai ulang di Persiapan, Time Out, dan Tindakan — tidak ada layar penandaan kedua. */
import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Eye, Layers, MapPin, Minus, Move3d, Plus, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { Modal } from '../ui';
import { Lat, LATERALITY, fmt, hm } from './common';
import Body3D, { SIDE } from './Body3D';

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

/* ---------- Workspace peta 3D ---------- */
export function SitePlanModal({ kase, procId, editable, act, onClose }) {
  const procs = kase.procedures.filter(p => !['NOT_PERFORMED', 'ABORTED'].includes(p.status));
  const [active, setActive] = useState(procId);
  const p = procs.find(x => x.procedure_id === active) || procs[0];
  const known = sexOf(kase.gender_code);
  const [sex, setSex] = useState(known || p?.marking?.plan?.model?.sex || 'male');
  const [drafts, setDrafts] = useState(() => Object.fromEntries(procs.map(x => [x.procedure_id, (x.marking?.plan?.markers || []).map(mk => ({ ...mk }))])));
  const [adding, setAdding] = useState(editable && !(p?.marking?.plan?.markers || []).length);
  const [sel, setSel] = useState(null);
  const [layers, setLayers] = useState({ skin: true, organ: false, bone: false });
  const [opacity, setOpacity] = useState(1);
  const [consent, setConsent] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [hist, setHist] = useState(false);
  const view = useRef(null);
  const sets = useMemo(() => procs.map(x => ({ id: x.procedure_id, color: PROC_COLORS[(x.seq - 1) % PROC_COLORS.length], tag: procs.length > 1 ? `#${x.seq}·` : '', active: x.procedure_id === p?.procedure_id, markers: drafts[x.procedure_id] || [] })),
    [kase.procedures, drafts, p?.procedure_id]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const iso = k => { setLayers({ skin: k === 'skin', organ: k === 'organ', bone: k === 'bone' }); setOpacity(k === 'skin' ? 1 : 0.25); if (k === 'organ') view.current?.focus(1.16, 1.75); else view.current?.view('reset'); };
  const submit = async status => {
    setBusy(true);
    try {
      const thumb = view.current?.snapshot(240);
      await act({ action: 'site_plan', case_id: kase.case_id, procedure_id: p.procedure_id, status, markers, thumb, consent_ok: consent, reason, model_sex: sex },
        status === 'CONFIRMED' ? 'Rencana digital dikonfirmasi' : 'Draf rencana digital disimpan');
      onClose();
    } catch { /* pesan server tampil sebagai toast */ } finally { setBusy(false); }
  };
  const lateral = { RIGHT: 'Lateral kanan', LEFT: 'Lateral kiri' };
  return (
    <Modal wide title={<span className="or-mt"><Move3d size={18} aria-hidden="true" /> Peta lokasi operasi 3D</span>} onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>{can && dirty ? 'Batal' : 'Tutup'}</button>
        {can && <button className="btn" disabled={busy || (!dirty && plan) || (confirmedOld && reason.trim().length < 5)} onClick={() => submit('DRAFT')}>Simpan draf</button>}
        {can && <button className="btn primary" disabled={busy || !!issue || !consent || (confirmedOld && reason.trim().length < 5) || (!dirty && confirmedOld)} onClick={() => submit('CONFIRMED')}><ShieldCheck size={15} aria-hidden="true" /> Konfirmasi rencana digital</button>}
      </>}>
      <div className="sp-ws">
        <div className="sp-stage">
          {procs.length > 1 && <div className="sp-procs" role="tablist" aria-label="Prosedur">{procs.map(x => <button key={x.procedure_id} role="tab" aria-selected={x.procedure_id === p.procedure_id} className={x.procedure_id === p.procedure_id ? 'on' : ''}
            style={{ '--pc': PROC_COLORS[(x.seq - 1) % PROC_COLORS.length] }} onClick={() => { setActive(x.procedure_id); setSel(null); setConsent(false); setReason(''); }}><i aria-hidden="true" />#{x.seq} {x.name}<small>{x.operator_name || 'Operator belum ditetapkan'}</small></button>)}</div>}
          <div className="sp-tools">
            <div className="sp-views" role="group" aria-label="Arah pandang">
              {[['anterior', 'Anterior'], ['posterior', 'Posterior'], ['right', 'Lateral kanan'], ['left', 'Lateral kiri']].map(([k, l]) => <button key={k} type="button" onClick={() => view.current?.view(k)}>{l}</button>)}
              <button type="button" onClick={() => view.current?.view('reset')} aria-label="Atur ulang tampilan" title="Atur ulang"><RotateCcw size={14} /></button>
              <button type="button" onClick={() => view.current?.zoom(0.8)} aria-label="Perbesar" title="Perbesar"><Plus size={14} /></button>
              <button type="button" onClick={() => view.current?.zoom(1.25)} aria-label="Perkecil" title="Perkecil"><Minus size={14} /></button>
            </div>
            {can && <button type="button" className={`btn sm ${adding ? 'primary' : ''}`} aria-pressed={adding} onClick={() => setAdding(v => !v)}><MapPin size={14} aria-hidden="true" /> {adding ? 'Ketuk model untuk menandai' : 'Tambah penanda'}</button>}
          </div>
          <div className="sp-canvas">
            <Body3D ref={view} sex={sex} sets={sets} editable={can} adding={adding && can} selected={sel} layers={layers} opacity={opacity} height={440}
              onPick={mk => { if (markers.length >= 12) return; setMarkers([...markers, { ...mk, type: 'SITE', note: '' }]); setSel({ set: p.procedure_id, i: markers.length }); setAdding(false); }}
              onSelect={s => { if (s && s.set !== p.procedure_id) { setActive(s.set); setConsent(false); setReason(''); } setSel(s); }} />
          </div>
          <div className="sp-layers">
            <span className="sp-ll"><Layers size={14} aria-hidden="true" /> Lapisan</span>
            {[['skin', 'Kulit'], ['organ', 'Organ'], ['bone', 'Tulang']].map(([k, l]) => <label key={k} className={`sp-chip${layers[k] ? ' on' : ''}`}><input type="checkbox" checked={layers[k]} onChange={e => setLayers({ ...layers, [k]: e.target.checked })} />{l}</label>)}
            <label className="sp-op">Transparansi kulit<input type="range" min="0.1" max="1" step="0.05" value={opacity} disabled={!layers.skin} onChange={e => { const v = Number(e.target.value); setOpacity(v); if (v < 0.9 && !layers.organ && !layers.bone) setLayers(l => ({ ...l, organ: true })); }} /></label>
            <span className="sp-iso">Isolasi:{[['skin', 'Kulit'], ['organ', 'Organ'], ['bone', 'Tulang']].map(([k, l]) => <button key={k} type="button" onClick={() => iso(k)}>{l}</button>)}</span>
          </div>
          <small className="or-hint">Seret untuk memutar 360° · cubit/roda untuk zoom · dua jari/klik kanan untuk menggeser · ketuk dua kali untuk fokus. Kurangi transparansi kulit untuk menandai organ.</small>
        </div>

        <aside className="sp-side">
          <section className="sp-info" style={{ '--pc': PROC_COLORS[(p.seq - 1) % PROC_COLORS.length] }}>
            <b>#{p.seq} {p.name}</b>
            <div className="sp-kv"><span>Operator</span><b>{p.operator_name || '—'}</b></div>
            <div className="sp-kv"><span>Lateralitas</span><b>{p.laterality !== 'NA' ? <Lat v={p.laterality} /> : 'Tidak berlaku'}</b></div>
            {p.code && <div className="sp-kv"><span>Kode</span><b>ICD-9 {p.code}</b></div>}
            <div className="sp-kv"><span>Model</span><b>{known ? `${SEX_L[known]} (identitas pasien)` : SEX_L[sex]}</b></div>
            {!known && <div className="sp-sex"><small>Jenis kelamin di identitas belum diketahui — pilih model sementara:</small>
              <div className="or-seg">{['male', 'female'].map(s => <button type="button" key={s} className={sex === s ? 'on' : ''} onClick={() => setSex(s)}>{SEX_L[s]}</button>)}</div></div>}
          </section>

          <section>
            <h5>Penanda ({markers.length})</h5>
            {!markers.length && <p className="or-hint">{can ? 'Tekan "Tambah penanda", lalu ketuk lokasi pada model.' : 'Belum ada penanda.'}</p>}
            <ol className="sp-mlist">{markers.map((mk, i) => <li key={i} className={selM === mk ? 'sel' : ''}>
              <button type="button" className="sp-mh" onClick={() => setSel({ set: p.procedure_id, i })}><em>{i + 1}</em><span><b>{mk.anatomy}</b><small>{TYPES[mk.type]} · lapisan {mk.layer === 'organ' ? 'organ' : mk.layer === 'bone' ? 'tulang' : 'kulit'}</small></span>
                <strong className={`sp-side-${mk.side.toLowerCase()}`}>{SIDE[mk.side]}</strong></button>
              {selM === mk && <div className="sp-medit">
                <label>Jenis<select value={mk.type} disabled={!can} onChange={e => editM(i, { type: e.target.value })}>{Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                <label>Catatan<input value={mk.note || ''} disabled={!can} maxLength={200} onChange={e => editM(i, { note: e.target.value })} placeholder="mis. insisi transversal 5 cm" /></label>
                {can && <button type="button" className="btn sm danger" onClick={() => { setMarkers(markers.filter((_, j) => j !== i)); setSel(null); }}><Trash2 size={13} aria-hidden="true" /> Hapus</button>}
              </div>}
            </li>)}</ol>
            {markers.length > 0 && issue && <p className="sp-warn"><AlertTriangle size={14} aria-hidden="true" /> {issue}</p>}
            {markers.length > 0 && !issue && LAT_REQ.includes(p.laterality) && <p className="sp-okm"><Check size={14} aria-hidden="true" /> Sisi penanda sesuai lateralitas {LATERALITY[p.laterality]}.</p>}
          </section>

          {can && <section className="sp-confirm">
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
          {lateral[p.laterality] && <button type="button" className="btn sm" onClick={() => view.current?.view(p.laterality === 'RIGHT' ? 'right' : 'left')}>Tampilkan sisi {LATERALITY[p.laterality].toLowerCase()}</button>}
        </aside>
      </div>
    </Modal>
  );
}
