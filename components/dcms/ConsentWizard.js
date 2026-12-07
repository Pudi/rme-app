'use client';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, BadgeCheck, Check, ChevronDown, Clock, Copy, Eye, Fingerprint, FileCheck2, Hash, KeyRound, Loader2, Mail, MessageSquareText,
  PenLine, Printer, RotateCcw, ShieldAlert, ShieldCheck, ShieldX, Smartphone, Type, Undo2, UserCheck, UserRound, Users, X, Ban, Upload, History } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { useCan } from '../Shell';
import { DOMAIN, DECISION, LIFE, VERIFY, AUTH, EVENT, Pill, decisionOf, fmt, SignaturePad } from './common';

/* Wizard persetujuan (bab 14): Dokumen → Penanda tangan → Penjelasan → Keputusan → Tanda tangan → Selesai.
   Keputusan, autentikasi & tanda tangan adalah tahap terpisah; tidak ada pilihan default. */
const STEPS = [['doc', 'Dokumen', FileCheck2], ['signer', 'Penanda tangan', Users], ['explain', 'Penjelasan', MessageSquareText], ['decide', 'Keputusan', UserCheck], ['sign', 'Tanda tangan', PenLine]];
const DEC_UI = {
  ACCEPTED: ['Setuju', 'Saya menyetujui', 'ok', Check], REJECTED: ['Menolak', 'Saya menolak', 'bad', ShieldX], DEFERRED: ['Tunda', 'Saya perlu waktu/berdiskusi', 'warn', Clock],
  ACKNOWLEDGED: ['Saya memahami', 'Informasi telah diterima & dipahami', 'ok', Check], NEEDS_CLARIFICATION: ['Perlu dijelaskan ulang', 'Ada yang belum saya pahami', 'warn', RotateCcw],
  DECLINED_TO_ACKNOWLEDGE: ['Tidak bersedia mengonfirmasi', 'Saya tidak bersedia memberi konfirmasi', 'bad', Ban],
};
const NEED_REASON = ['REJECTED', 'DEFERRED', 'NEEDS_CLARIFICATION', 'DECLINED_TO_ACKNOWLEDGE'];

export default function ConsentWizard({ id, onClose, onChanged }) {
  const toast = useToast();
  const canRevoke = useCan('svc.consent.dashboard.revoke').write;
  const [d, setD] = useState(null);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [busy, setBusy] = useState(false);
  const [fieldErr, setFieldErr] = useState(null);
  const [pm, setPm] = useState(false); // mode pasien: huruf besar, tanpa detail petugas
  const load = useCallback(async () => {
    try { const x = await api(`/api/dcms/records/${id}?events=1`); setD(x); return x; } catch (e) { toast('Gagal memuat', e.message, 'danger'); onClose(); }
  }, [id, toast, onClose]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); document.body.classList.add('dc-lock'); return () => { window.removeEventListener('keydown', k); document.body.classList.remove('dc-lock'); }; }, [onClose]);
  const r = d?.record;
  const final = r && r.lifecycle_status !== 'DRAFT';
  const go = n => { setDir(n > step ? 1 : -1); setStep(n); setFieldErr(null); document.querySelector('.dc-wz-body')?.scrollTo({ top: 0, behavior: 'smooth' }); };
  const post = async (payload, okMsg) => {
    setBusy(true); setFieldErr(null);
    try { const x = await api(`/api/dcms/records/${id}`, 'POST', payload); if (x?.record) setD(p => ({ ...x, events: p?.events })); if (okMsg) toast(okMsg[0], okMsg[1], 'ok'); if (['sign', 'withdraw', 'revoke'].includes(payload.action)) load(); onChanged?.(); return x; }
    catch (e) { setFieldErr(e.data?.field || e.code || 'x'); toast('Belum dapat diproses', e.message, 'warn'); return null; }
    finally { setBusy(false); }
  };
  const node = (
    <div className="dc-wz-bg" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className={`dc-wz${pm ? ' pm' : ''}`} role="dialog" aria-modal="true" aria-label="Persetujuan pasien">
        {!d ? <div className="dc-wz-load"><Loader2 className="spin" size={28} /> Memuat dokumen…</div> : <>
          <header className={`dc-wz-h t-${DOMAIN[r.domain].tone}`}>
            <span className="dc-wz-ic" aria-hidden="true">{(() => { const I = DOMAIN[r.domain].icon; return <I size={20} />; })()}</span>
            <div className="dc-wz-t"><small>{DOMAIN[r.domain].label} · {r.consent_number} · v{r.version_no}</small><h3>{r.template_name}</h3>
              <span>{d.encounter.full_name} · RM {d.encounter.mrn || '-'} · {d.encounter.encounter_number}{r.procedure_label ? ` · ${r.procedure_label}` : ''}</span></div>
            {!final && <button type="button" className={`dc-pm-btn${pm ? ' on' : ''}`} onClick={() => setPm(v => !v)} aria-pressed={pm} title="Mode pasien: huruf besar untuk dibaca pasien/keluarga"><Type size={16} /><span>Mode pasien</span></button>}
            <button type="button" className="dc-x" onClick={onClose} aria-label="Tutup"><X size={20} /></button>
          </header>
          {final ? <FinalView d={d} post={post} busy={busy} canRevoke={canRevoke} reload={load} toast={toast} fieldErr={fieldErr} /> : <>
            <ol className="dc-steps" aria-label="Tahapan">
              {STEPS.map(([k, label, I], i) => <li key={k} className={i === step ? 'on' : i < step ? 'done' : ''}>
                <button type="button" onClick={() => i < step && go(i)} disabled={i > step} aria-current={i === step ? 'step' : undefined}>
                  <span className="dc-step-dot">{i < step ? <Check size={14} /> : <I size={14} />}</span><span className="dc-step-l">{label}</span></button></li>)}
              <i className="dc-steps-bar" style={{ '--p': step / (STEPS.length - 1) }} aria-hidden="true" />
            </ol>
            <div className="dc-wz-body"><div key={step} className={`dc-pane ${dir > 0 ? 'fwd' : 'back'}`}>
              {step === 0 && <DocStep d={d} post={post} next={() => go(1)} busy={busy} fieldErr={fieldErr} onVoid={async reason => { const x = await post({ action: 'void', reason }); if (x) { toast('Draft dibatalkan', '', 'ok'); onClose(); } }} />}
              {step === 1 && <SignerStep d={d} post={post} back={() => go(0)} next={() => go(2)} busy={busy} fieldErr={fieldErr} />}
              {step === 2 && <ExplainStep d={d} post={post} back={() => go(1)} next={() => go(3)} busy={busy} fieldErr={fieldErr} />}
              {step === 3 && <DecideStep d={d} post={post} back={() => go(2)} next={() => { setPm(false); go(4); }} busy={busy} fieldErr={fieldErr} pm={pm} />}
              {step === 4 && <SignStep d={d} post={post} back={() => go(3)} busy={busy} fieldErr={fieldErr} setD={setD} toast={toast} reload={load} />}
            </div></div>
          </>}
        </>}
      </div>
    </div>
  );
  return typeof document === 'undefined' ? node : createPortal(node, document.body);
}

const Foot = ({ back, children }) => <div className="dc-foot">{back ? <button type="button" className="btn" onClick={back}><ArrowLeft size={16} /> Kembali</button> : <span />}<div className="dc-foot-r">{children}</div></div>;
const NextBtn = ({ busy, onClick, children = 'Simpan & lanjut', disabled }) => <button type="button" className="btn primary dc-next" onClick={onClick} disabled={busy || disabled}>{busy ? <Loader2 size={16} className="spin" /> : null}{children}<ArrowRight size={16} /></button>;
const Err = ({ on, children }) => (on ? <p className="field-err" role="alert">{children}</p> : null);

/* ---------- 1. Dokumen ---------- */
function DocStep({ d, post, next, busy, fieldErr, onVoid }) {
  const r = d.record; const c = r.content;
  const [f, setF] = useState(r.form_data || {});
  const [open, setOpen] = useState(0);
  const [voiding, setVoiding] = useState(false); const [vr, setVr] = useState('');
  const fields = c.fields || [];
  const missing = fields.filter(x => x.required && !String(f[x.key] || '').trim());
  const save = async () => { if (missing.length) return; const x = fields.length ? await post({ action: 'step', form_data: f }) : true; if (x) next(); };
  return (
    <>
      {c.intro && <p className="dc-intro">{c.intro}</p>}
      <div className="dc-acc">
        {(c.sections || []).map((s, i) => <section key={i} className={open === i ? 'open' : ''} style={{ '--i': i }}>
          <button type="button" onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i}><span className="dc-acc-n">{i + 1}</span><b>{s.title}</b><ChevronDown size={16} /></button>
          <div className="dc-acc-b"><div><p>{s.body}</p></div></div></section>)}
      </div>
      {fields.length > 0 && <div className="dc-form">
        <h4>Data dokumen <small>terisi otomatis dari RME — periksa & lengkapi</small></h4>
        <div className="dc-grid2">{fields.map(x => <div key={x.key} className={x.type === 'textarea' ? 'span2' : ''}>
          <label htmlFor={`f-${x.key}`}>{x.label}{x.required && <em> *</em>}</label>
          {x.type === 'textarea' ? <textarea id={`f-${x.key}`} rows={3} value={f[x.key] || ''} onChange={e => setF({ ...f, [x.key]: e.target.value })} />
            : <input id={`f-${x.key}`} value={f[x.key] || ''} onChange={e => setF({ ...f, [x.key]: e.target.value })} />}
        </div>)}</div>
        <Err on={missing.length > 0 && fieldErr !== null}>Lengkapi: {missing.map(m => m.label).join(', ')}</Err>
      </div>}
      {voiding && <div className="dc-void"><label htmlFor="vr">Alasan membatalkan draft</label><input id="vr" value={vr} onChange={e => setVr(e.target.value)} placeholder="mis. salah memilih template" />
        <div className="row end"><button type="button" className="btn sm" onClick={() => setVoiding(false)}>Batal</button><button type="button" className="btn sm danger" disabled={!vr.trim() || busy} onClick={() => onVoid(vr)}>Batalkan draft</button></div></div>}
      <Foot>{!voiding && <button type="button" className="btn dc-ghost-d" onClick={() => setVoiding(true)}><Ban size={15} /> Batalkan draft</button>}
        <NextBtn busy={busy} onClick={save} disabled={missing.length > 0}>{missing.length ? `Lengkapi ${missing.length} isian` : 'Lanjut'}</NextBtn></Foot>
    </>
  );
}

/* ---------- 2. Penanda tangan ---------- */
function SignerStep({ d, post, back, next, busy, fieldErr }) {
  const cur = d.record.participants.find(p => p.is_signer);
  const minor = d.encounter.age != null && d.encounter.age < 18;
  const [type, setType] = useState(cur?.type || (minor ? 'REPRESENTATIVE' : null));
  const [s, setS] = useState({ name: cur?.type === 'REPRESENTATIVE' ? cur.name : '', relationship: cur?.relationship !== 'self' ? cur?.relationship || '' : '', capacity_note: cur?.capacity_note || (minor ? `Pasien berusia ${d.encounter.age} tahun` : ''),
    authority_basis: cur?.authority_basis && cur.type === 'REPRESENTATIVE' ? cur.authority_basis : '', id_doc: cur?.id_doc || '', authority_verified: !!cur?.authority_verified && cur?.type === 'REPRESENTATIVE', interpreter: '' });
  const rels = d.options.relationships;
  const save = async () => { const x = await post({ action: 'step', signer: { type, ...s } }); if (x) next(); };
  return (
    <>
      <p className="dc-lead">Siapa yang memberikan keputusan & menandatangani?</p>
      <div className="dc-choice2">
        <button type="button" className={type === 'PATIENT' ? 'on' : ''} onClick={() => setType('PATIENT')} disabled={minor} aria-pressed={type === 'PATIENT'}>
          <UserRound size={26} /><b>Pasien sendiri</b><span>{d.encounter.full_name}{d.encounter.age != null ? ` · ${d.encounter.age} th` : ''}</span>{minor && <em>Di bawah 18 tahun — diwakili</em>}</button>
        <button type="button" className={type === 'REPRESENTATIVE' ? 'on' : ''} onClick={() => setType('REPRESENTATIVE')} aria-pressed={type === 'REPRESENTATIVE'}>
          <Users size={26} /><b>Wakil / keluarga</b><span>Orang tua, wali, suami/istri, keluarga, kuasa</span></button>
      </div>
      {type === 'REPRESENTATIVE' && <div className="dc-form dc-rise">
        <div className="dc-grid2">
          <div><label htmlFor="rn">Nama wakil <em>*</em></label><input id="rn" value={s.name} onChange={e => setS({ ...s, name: e.target.value })} className={fieldErr === 'name' ? 'bad' : ''} /></div>
          <div><label htmlFor="rr">Hubungan dengan pasien <em>*</em></label><select id="rr" value={s.relationship} onChange={e => setS({ ...s, relationship: e.target.value })} className={fieldErr === 'relationship' ? 'bad' : ''}>
            <option value="">Pilih…</option>{Object.entries(rels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="span2"><label htmlFor="rc">Alasan pasien diwakili <em>*</em></label><input id="rc" value={s.capacity_note} onChange={e => setS({ ...s, capacity_note: e.target.value })} placeholder="mis. pasien anak, tidak sadar, gangguan kognitif, atas permintaan pasien" className={fieldErr === 'capacity_note' ? 'bad' : ''} /></div>
          <div><label htmlFor="rb">Dasar kewenangan</label><input id="rb" value={s.authority_basis} onChange={e => setS({ ...s, authority_basis: e.target.value })} placeholder="mis. KK, akta lahir, surat kuasa" /></div>
          <div><label htmlFor="ri">Dokumen identitas wakil</label><input id="ri" value={s.id_doc} onChange={e => setS({ ...s, id_doc: e.target.value })} placeholder="Jenis + 4 digit akhir, mis. KTP …1234" /></div>
        </div>
        <label className={`dc-check${s.authority_verified ? ' on' : ''}`}><input type="checkbox" checked={s.authority_verified} onChange={e => setS({ ...s, authority_verified: e.target.checked })} />
          <span><b>Identitas & kewenangan wakil telah saya verifikasi</b><small>Wajib sebelum tanda tangan (AC-007). Simpan hanya jenis dokumen & 4 digit akhir — jangan menulis NIK lengkap.</small></span></label>
      </div>}
      {type && <div className="dc-form"><label htmlFor="it">Penerjemah / pendamping bahasa (opsional)</label><input id="it" value={s.interpreter} onChange={e => setS({ ...s, interpreter: e.target.value })} placeholder="Nama penerjemah bila ada" /></div>}
      <Foot back={back}><NextBtn busy={busy} onClick={save} disabled={!type} /></Foot>
    </>
  );
}

/* ---------- 3. Penjelasan ---------- */
function ExplainStep({ d, post, back, next, busy, fieldErr }) {
  const r = d.record; const c = r.content; const ex = r.explanation;
  const items = c.explain_items || [];
  const [it, setIt] = useState(() => Object.fromEntries(items.map(([k]) => [k, { done: !!ex?.explanation_items?.[k]?.done, text: ex?.explanation_items?.[k]?.text || '' }])));
  const [m, setM] = useState({ language: ex?.language_code || 'id-ID', media: ex?.media || 'Lisan', teach_back: ex?.teach_back_status || '', questions: ex?.questions || '', interpreter: ex?.interpreter || '' });
  const need = { DOCTOR: 'Dokter (DPJP/operator)', CLINICAL: 'Tenaga kesehatan (dokter/perawat/bidan)', ANY: 'Petugas pemberi informasi' }[r.explainer_kind];
  const allowed = r.explainer_kind === 'ANY' || (r.explainer_kind === 'DOCTOR' ? d.me.kind === 'doctor' : ['doctor', 'nurse'].includes(d.me.kind));
  const done = items.filter(([k]) => it[k].done && (!c.explain_detail || it[k].text.trim())).length;
  const save = async () => { const x = await post({ action: 'step', explanation: { items: it, ...m } }); if (x) next(); };
  return (
    <>
      <div className={`dc-explainer${allowed ? '' : ' bad'}`}><UserCheck size={18} /><span>Pemberi penjelasan: <b>{d.me.name}</b> <small>({d.me.group || '-'})</small><br /><small>Syarat template: {need}</small></span></div>
      {!allowed && <p className="nc-callout danger small"><ShieldAlert size={16} /> Penjelasan untuk dokumen ini harus diberikan oleh {need.toLowerCase()}. Minta petugas berwenang melanjutkan.</p>}
      {items.length > 0 && <>
        <div className="dc-prog"><span>Poin penjelasan</span><b>{done}/{items.length}</b><i style={{ '--p': items.length ? done / items.length : 1 }} /></div>
        <div className="dc-items">{items.map(([k, label, hint], i) => <div key={k} className={`dc-item${it[k].done ? ' on' : ''}`} style={{ '--i': i }}>
          <label className="dc-item-h"><input type="checkbox" checked={it[k].done} onChange={e => setIt({ ...it, [k]: { ...it[k], done: e.target.checked } })} />
            <span className="dc-tick" aria-hidden="true"><Check size={13} /></span><span><b>{label}</b><small>{hint}</small></span></label>
          {c.explain_detail && <textarea rows={2} value={it[k].text} onChange={e => setIt({ ...it, [k]: { ...it[k], text: e.target.value } })} placeholder={`Isi penjelasan: ${hint}`} aria-label={label} />}
        </div>)}</div>
      </>}
      <div className="dc-grid2 dc-form">
        <div><label htmlFor="lg">Bahasa</label><select id="lg" value={m.language} onChange={e => setM({ ...m, language: e.target.value })}><option value="id-ID">Bahasa Indonesia</option><option value="jv-ID">Bahasa Jawa</option><option value="mad-ID">Bahasa Madura</option><option value="en">English</option><option value="isyarat">Bahasa isyarat</option></select></div>
        <div><label htmlFor="md">Media</label><select id="md" value={m.media} onChange={e => setM({ ...m, media: e.target.value })}>{['Lisan', 'Lisan + leaflet', 'Lisan + gambar/model', 'Video', 'Lisan + penerjemah'].map(x => <option key={x}>{x}</option>)}</select></div>
        <div className="span2"><label>Konfirmasi pemahaman (teach-back)</label><div className="seg dc-seg">{[['CONFIRMED', 'Pasien dapat mengulang'], ['NEEDS_CLARIFICATION', 'Perlu diulang'], ['NOT_POSSIBLE', 'Tidak memungkinkan'], ['NOT_REQUIRED', 'Tidak perlu']].map(([k, l]) =>
          <button key={k} type="button" className={m.teach_back === k ? 'on' : ''} onClick={() => setM({ ...m, teach_back: k })}>{l}</button>)}</div></div>
        <div className="span2"><label htmlFor="qs">Pertanyaan pasien/keluarga & jawabannya</label><textarea id="qs" rows={2} value={m.questions} onChange={e => setM({ ...m, questions: e.target.value })} placeholder="Opsional" /></div>
      </div>
      {r.domain !== 'INFORM' && items.length > 0 && done < items.length && <p className="nc-callout warn small"><Clock size={15} /> Pasien hanya dapat menyatakan <b>Setuju</b> setelah semua poin disampaikan. Menolak/menunda tetap bisa dicatat.</p>}
      <Err on={fieldErr === 'EXPLAINER_NOT_AUTHORIZED'}>Anda tidak berwenang memberi penjelasan untuk dokumen ini.</Err>
      <Foot back={back}><NextBtn busy={busy} onClick={save} disabled={!allowed} /></Foot>
    </>
  );
}

/* ---------- 4. Keputusan (dibaca/dipilih pasien) ---------- */
function DecideStep({ d, post, back, next, busy, fieldErr, pm }) {
  const r = d.record; const c = r.content; const signer = r.participants.find(p => p.is_signer);
  const prev = r.decision;
  const prefs = c.preferences || [];
  const [dec, setDec] = useState(null);
  const [reason, setReason] = useState('');
  const [choices, setChoices] = useState(() => prefs.map(p => (p.kind === 'notice' ? 'ACKNOWLEDGED' : null)));
  const [recipient, setRecipient] = useState('');
  const [intent, setIntent] = useState(false);
  const privacy = r.domain === 'PRIVACY';
  const ready = privacy ? choices.every(Boolean) : !!dec;
  const needReason = !privacy && NEED_REASON.includes(dec);
  const save = async () => { const x = await post({ action: 'decide', decision: dec, reason, choices, recipient, explicit_intent: intent, channel: pm ? 'PATIENT_DEVICE' : 'STAFF_DEVICE' }); if (x) next(); };
  const notDelivered = r.domain !== 'INFORM' && !['DELIVERED', 'ACKNOWLEDGED'].includes(r.delivery_status);
  return (
    <>
      {prev && <p className="nc-callout small"><History size={15} /> Keputusan sebelumnya tercatat: <b>{DECISION[prev.decision]?.[0] || prev.decision}</b> ({fmt(prev.decided_at)}). Pilihan baru akan menambah catatan, bukan menimpa.</p>}
      {c.statement && <blockquote className="dc-statement">{c.statement}</blockquote>}
      <p className="dc-lead">{signer ? <><b>{signer.name}</b>{signer.type === 'REPRESENTATIVE' ? ` (wakil pasien)` : ''}, silakan pilih:</> : 'Pilih keputusan'}</p>
      {privacy ? <div className="dc-prefs">{prefs.map((p, i) => <div key={i} className={`dc-pref${choices[i] ? ' set' : ''}`} style={{ '--i': i }}>
        <span className="dc-pref-l">{p.label}{p.channel && <em>{p.channel}</em>}</span>
        {p.kind === 'notice' ? <span className="dc-pill info"><Eye size={13} /> Pemberitahuan</span> : <div className="dc-yn" role="radiogroup" aria-label={p.label}>
          <button type="button" role="radio" aria-checked={choices[i] === 'OPT_IN'} className={choices[i] === 'OPT_IN' ? 'on ok' : ''} onClick={() => setChoices(choices.map((x, j) => (j === i ? 'OPT_IN' : x)))}><Check size={15} /> Ya</button>
          <button type="button" role="radio" aria-checked={choices[i] === 'OPT_OUT'} className={choices[i] === 'OPT_OUT' ? 'on bad' : ''} onClick={() => setChoices(choices.map((x, j) => (j === i ? 'OPT_OUT' : x)))}><X size={15} /> Tidak</button></div>}
        {p.recipient && choices[i] === 'OPT_IN' && <input className={`dc-rise${fieldErr === 'recipient' ? ' bad' : ''}`} value={recipient} onChange={e => setRecipient(e.target.value)} placeholder="Nama & hubungan keluarga penerima informasi" aria-label="Penerima informasi" />}
      </div>)}</div>
        : <div className="dc-decs">{(c.decisions || []).map((k, i) => { const [t, s, tone, I] = DEC_UI[k] || [k, '', 'mute', Check]; const off = k === 'ACCEPTED' && notDelivered;
          return <button key={k} type="button" className={`dc-dec ${tone}${dec === k ? ' on' : ''}`} style={{ '--i': i }} onClick={() => setDec(k)} disabled={off} aria-pressed={dec === k}>
            <span className="dc-dec-ic"><I size={22} /></span><b>{t}</b><small>{off ? 'Lengkapi semua poin penjelasan dahulu' : s}</small></button>; })}</div>}
      {needReason && <div className="dc-form dc-rise"><label htmlFor="rs">{dec === 'REJECTED' ? 'Alasan menolak & risiko yang sudah dijelaskan' : 'Catatan'} <em>*</em></label>
        <textarea id="rs" rows={2} value={reason} onChange={e => setReason(e.target.value)} className={fieldErr === 'reason' ? 'bad' : ''} /></div>}
      <label className={`dc-check intent${intent ? ' on' : ''}${fieldErr === 'explicit_intent' ? ' bad' : ''}`}><input type="checkbox" checked={intent} onChange={e => setIntent(e.target.checked)} />
        <span><b>Keputusan ini saya buat secara sadar, tanpa paksaan, setelah mendapat kesempatan bertanya.</b><small>Konfirmasi eksplisit oleh {signer?.name || 'pasien/wakil'}</small></span></label>
      <Foot back={back}><NextBtn busy={busy} onClick={save} disabled={!ready || !intent || (needReason && !reason.trim())}>Catat keputusan</NextBtn></Foot>
    </>
  );
}

/* ---------- 5. Autentikasi + tanda tangan ---------- */
const readImg = file => new Promise((res, rej) => {
  const fr = new FileReader(); fr.onerror = rej;
  fr.onload = () => { const img = new Image(); img.onload = () => { // perkecil agar ≤ ±1600 px (bukti tetap terbaca, ukuran wajar)
    const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', .82)); }; img.onerror = rej; img.src = fr.result; };
  fr.readAsDataURL(file);
});
function SignStep({ d, post, back, busy, fieldErr, toast }) {
  const r = d.record; const signer = r.participants.find(p => p.is_signer);
  const needWitness = r.requires_witness && ['ACCEPTED', 'REJECTED'].includes(r.decision_status);
  const [mode, setMode] = useState('E');
  const [method, setMethod] = useState(signer?.type === 'PATIENT' ? 'PIN' : 'STAFF_ASSISTED');
  const [authed, setAuthed] = useState(null);
  const [pin, setPin] = useState(''); const [idc, setIdc] = useState(false); const [why, setWhy] = useState(''); const [doc, setDoc] = useState('');
  const [otp, setOtp] = useState(null); const [code, setCode] = useState('');
  const [sig, setSig] = useState(null);
  const [w, setW] = useState({ name: '', relationship: '', staff: false, signature: null });
  const [intent, setIntent] = useState(false);
  const [scan, setScan] = useState(null); const [dtr, setDtr] = useState('');
  const auth = async extra => { const x = await post({ action: 'auth', method, ...extra }); if (x?.ok && !x.challenge_id) { setAuthed({ method, created: x.pin_created }); toast('Autentikasi berhasil', x.pin_created ? 'PIN pasien dibuat & diverifikasi.' : AUTH[method], 'ok'); } return x; };
  const sendOtp = async ch => { const x = await post({ action: 'auth', method: 'OTP', otp: 'send', channel: ch }); if (x?.challenge_id) { setOtp(x); if (x.echo) setCode(x.echo); toast('OTP dikirim', `Ke ${x.destination}`, 'ok'); } };
  const METHODS = [['PIN', KeyRound, signer?.type === 'PATIENT', 'Khusus pasien sendiri'], ['OTP', Smartphone, d.otp_channels.length > 0, 'Kontak terverifikasi tidak tersedia'],
    ['STAFF_ASSISTED', UserCheck, true, ''], ['BIOMETRIC', Fingerprint, false, 'Perangkat belum terhubung'], ['PSRE', ShieldCheck, d.options.psre, 'PSrE belum dikonfigurasi']];
  const ready = mode === 'E' ? authed && sig && intent && (!needWitness || (w.name.trim() && w.signature)) : scan && dtr.trim() && intent;
  const sign = () => post(mode === 'E' ? { action: 'sign', method: 'ELECTRONIC_ALTERNATIVE', signature: sig, witness: needWitness ? w : undefined, intent: true }
    : { action: 'sign', method: 'WET_INK_SCANNED', scan_image: scan, downtime_reason: dtr, intent: true }, ['Dokumen ditandatangani', `${r.consent_number} final & terkunci (hash SHA-256).`]);
  return (
    <>
      <div className="seg dc-seg dc-mode">{[['E', 'Tanda tangan elektronik'], ['W', 'Formulir kertas (downtime)']].map(([k, l]) => <button key={k} type="button" className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}</div>
      {mode === 'E' ? <>
        <h4 className="dc-h4"><span>1</span> Autentikasi penanda tangan <small>{signer?.name}</small></h4>
        {authed ? <div className="dc-authok dc-rise"><BadgeCheck size={20} /><span><b>Terautentikasi — {AUTH[authed.method]}</b><small>Berlaku 15 menit untuk penandatanganan dokumen ini.</small></span>
          <button type="button" className="btn sm" onClick={() => setAuthed(null)}>Ganti</button></div> : <>
          <div className="dc-methods" role="tablist">{METHODS.map(([k, I, ok, why2]) => <button key={k} type="button" role="tab" aria-selected={method === k} className={method === k ? 'on' : ''} disabled={!ok} onClick={() => setMethod(k)} title={ok ? AUTH[k] : why2}>
            <I size={18} /><span>{AUTH[k]}</span>{!ok && <small>{why2}</small>}</button>)}</div>
          <div className="dc-authbox" key={method}>
            {method === 'PIN' && (d.pin.locked ? <p className="nc-callout danger small"><ShieldAlert size={15} /> PIN terkunci sementara. Gunakan metode lain.</p> : <>
              <p className="muted small">{d.pin.set ? 'Pasien memasukkan PIN 6 digit miliknya (petugas tidak melihat).' : 'Pasien belum memiliki PIN. Verifikasi identitas (KTP/gelang), lalu pasien membuat PIN 6 digit.'}</p>
              <div className="dc-pin"><input type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} placeholder="••••••" aria-label="PIN 6 digit" className={fieldErr === 'pin' ? 'bad' : ''} />
                {!d.pin.set && <label className="dc-check sm"><input type="checkbox" checked={idc} onChange={e => setIdc(e.target.checked)} /><span>Identitas pasien sudah diverifikasi</span></label>}
                <button type="button" className="btn primary" disabled={busy || pin.length !== 6 || (!d.pin.set && !idc)} onClick={() => auth({ pin, identity_checked: idc })}>{d.pin.set ? 'Verifikasi PIN' : 'Buat & pakai PIN'}</button></div></>)}
            {method === 'OTP' && (!otp ? <div className="dc-otp-ch">{d.otp_channels.map(c => <button key={c.channel} type="button" className="btn" disabled={busy} onClick={() => sendOtp(c.channel)}>{c.channel === 'email' ? <Mail size={16} /> : <Smartphone size={16} />} Kirim ke {c.masked}</button>)}</div>
              : <div className="dc-pin"><input inputMode="numeric" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="Kode OTP" aria-label="Kode OTP" />
                <button type="button" className="btn primary" disabled={busy || code.length !== 6} onClick={() => auth({ challenge_id: otp.challenge_id, code })}>Verifikasi</button>
                <button type="button" className="btn-ghost" onClick={() => setOtp(null)}>Kirim ulang</button></div>)}
            {method === 'STAFF_ASSISTED' && <div className="dc-form">
              <label className={`dc-check${idc ? ' on' : ''}${fieldErr === 'identity_checked' ? ' bad' : ''}`}><input type="checkbox" checked={idc} onChange={e => setIdc(e.target.checked)} /><span><b>Saya telah memverifikasi identitas {signer?.name} secara langsung</b><small>Dicatat sebagai autentikasi dengan kewenangan petugas.</small></span></label>
              <div className="dc-grid2"><div><label htmlFor="aw">Alasan verifikasi petugas <em>*</em></label><input id="aw" value={why} onChange={e => setWhy(e.target.value)} placeholder="mis. wakil pasien / pasien tanpa ponsel" className={fieldErr === 'reason' ? 'bad' : ''} /></div>
                <div><label htmlFor="ad">Dokumen yang diperiksa</label><input id="ad" value={doc} onChange={e => setDoc(e.target.value)} placeholder="mis. KTP …1234 / gelang pasien" /></div></div>
              <button type="button" className="btn primary" disabled={busy || !idc || !why.trim()} onClick={() => auth({ identity_checked: idc, reason: why, document: doc })}><UserCheck size={16} /> Konfirmasi verifikasi</button></div>}
          </div></>}
        <h4 className={`dc-h4${authed ? '' : ' dim'}`}><span>2</span> Tanda tangan</h4>
        <div className={`dc-sigs${authed ? '' : ' locked'}`} aria-disabled={!authed}>
          <SignaturePad label={`${signer?.name || 'Penanda tangan'}${signer?.type === 'REPRESENTATIVE' ? ' (wakil)' : ''}`} onChange={setSig} />
          {needWitness && <div className="dc-witness">
            <div className="dc-grid2"><div><label htmlFor="wn">Nama saksi <em>*</em></label><input id="wn" value={w.name} onChange={e => setW({ ...w, name: e.target.value })} className={fieldErr === 'witness' ? 'bad' : ''} /></div>
              <div><label htmlFor="wr">Hubungan / jabatan saksi</label><input id="wr" value={w.relationship} onChange={e => setW({ ...w, relationship: e.target.value })} placeholder="mis. keluarga / perawat" /></div></div>
            <label className="dc-check sm"><input type="checkbox" checked={w.staff} onChange={e => setW({ ...w, staff: e.target.checked })} /><span>Saksi adalah petugas RS</span></label>
            <SignaturePad label="Saksi" onChange={s2 => setW(x => ({ ...x, signature: s2 }))} height={150} /></div>}
          {!authed && <div className="dc-lockmsg"><KeyRound size={18} /> Selesaikan autentikasi terlebih dahulu</div>}
        </div>
      </> : <div className="dc-form">
        <p className="nc-callout warn small"><Upload size={15} /> Pakai hanya saat sistem tidak dapat digunakan (downtime). Formulir kertas resmi yang sudah ditandatangani difoto/dipindai dan diunggah; status dicatat sebagai asal downtime.</p>
        <label htmlFor="sc">Foto/pindaian formulir bertanda tangan <em>*</em></label>
        <input id="sc" type="file" accept="image/png,image/jpeg" capture="environment" onChange={async e => { const f = e.target.files?.[0]; if (f) try { setScan(await readImg(f)); } catch { toast('Gagal membaca gambar', '', 'warn'); } }} />
        {scan && <img src={scan} alt="Pratinjau formulir" className="dc-scan dc-rise" />}
        <label htmlFor="dt">Alasan memakai formulir kertas <em>*</em></label><input id="dt" value={dtr} onChange={e => setDtr(e.target.value)} placeholder="mis. jaringan/server tidak tersedia pukul …" />
      </div>}
      <label className={`dc-check intent${intent ? ' on' : ''}`}><input type="checkbox" checked={intent} onChange={e => setIntent(e.target.checked)} />
        <span><b>Saya bermaksud menandatangani dokumen {r.consent_number} — {r.template_name} versi {r.version_no}.</b><small>Setelah ditandatangani, dokumen dikunci dengan sidik digital SHA-256 & stempel waktu server.</small></span></label>
      <Foot back={back}><button type="button" className="btn primary dc-next dc-signbtn" onClick={sign} disabled={busy || !ready}>{busy ? <Loader2 size={16} className="spin" /> : <PenLine size={16} />} Tandatangani & finalisasi</button></Foot>
    </>
  );
}

/* ---------- Dokumen final: ringkasan, QR verifikasi, siklus hidup, jejak audit ---------- */
function FinalView({ d, post, busy, canRevoke, reload, toast }) {
  const r = d.record; const [qr, setQr] = useState(''); const [act, setAct] = useState(null); const [f, setF] = useState({ by_name: '', reason: '' }); const [v, setV] = useState(null);
  const url = typeof window !== 'undefined' && r.document_hash ? `${window.location.origin}/verifikasi/consent/${r.consent_id}?h=${r.document_hash.slice(0, 16)}` : '';
  useEffect(() => { if (!url) return; import('qrcode').then(m => m.default.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' })).then(setQr).catch(() => {}); }, [url]);
  const ok = r.lifecycle_status === 'ACTIVE' && r.verification_status === 'VALID';
  const dec = decisionOf(r);
  const parts = r.participants;
  const items = r.explanation?.explanation_items || {};
  const labels = Object.fromEntries((r.content.explain_items || []).map(([k, l]) => [k, l]));
  const run = async () => {
    const x = await post(act === 'withdraw' ? { action: 'withdraw', ...f } : { action: 'revoke', reason: f.reason }, act === 'withdraw' ? ['Persetujuan ditarik', 'Tercatat & DPJP diberi notifikasi bila tindakan.'] : ['Persetujuan dibatalkan', '']);
    if (x) { setAct(null); reload(); }
  };
  const verify = async () => { try { const x = await api(`/api/dcms/records/${r.consent_id}`, 'POST', { action: 'verify' }); setV(x); toast(x.valid ? 'Integritas valid' : 'Integritas TIDAK valid', x.valid ? 'Hash dokumen cocok dengan data tersimpan.' : 'Dokumen berbeda dari saat ditandatangani.', x.valid ? 'ok' : 'danger'); if (!x.valid) reload(); } catch (e) { toast('Gagal verifikasi', e.message, 'danger'); } };
  return (
    <div className="dc-wz-body"><div className="dc-pane fwd">
      <div className={`dc-final ${ok ? 'ok' : r.verification_status === 'INVALID' ? 'bad' : 'mute'}`}>
        <span className="dc-final-ic" aria-hidden="true">{ok ? <ShieldCheck size={30} /> : <ShieldX size={30} />}<i /></span>
        <div><h3>{ok ? 'Dokumen final & valid' : LIFE[r.lifecycle_status]?.[0]}</h3>
          <div className="dc-pills"><Pill map={DECISION} v={dec} /><Pill map={LIFE} v={r.lifecycle_status} /><Pill map={VERIFY} v={r.verification_status} />{r.downtime_origin && <span className="dc-pill warn">Asal downtime</span>}</div>
          <small>Final {fmt(r.finalized_at)}{r.valid_until ? ` · berlaku s.d. ${fmt(r.valid_until)}` : ''}{r.end_reason ? ` · ${r.end_reason}` : ''}</small></div>
        {qr && <a className="dc-qr" href={url} target="_blank" rel="noreferrer" title="Pindai untuk verifikasi keaslian" dangerouslySetInnerHTML={{ __html: qr }} />}
      </div>
      {r.document_hash && <div className="dc-hash"><Hash size={15} /><code title={r.document_hash}>{r.document_hash.slice(0, 24)}…{r.document_hash.slice(-8)}</code>
        <button type="button" className="btn sm" onClick={() => { navigator.clipboard?.writeText(r.document_hash).catch(() => {}); toast('Hash disalin', '', 'ok'); }}><Copy size={13} /> Salin</button>
        {v && <span className={`dc-pill ${v.valid ? 'ok' : 'bad'}`}>{v.valid ? 'Cocok' : 'Tidak cocok'}</span>}</div>}
      <div className="dc-actions">
        <a className="btn" href={`/cetak/consent/${r.consent_id}`} target="_blank" rel="noreferrer"><Printer size={16} /> Cetak / PDF</a>
        {r.document_hash && <button type="button" className="btn" onClick={verify}><ShieldCheck size={16} /> Verifikasi integritas</button>}
        {r.lifecycle_status === 'ACTIVE' && ['ACCEPTED', 'PARTIAL'].includes(r.decision_status) && <button type="button" className="btn danger" onClick={() => setAct('withdraw')}><Undo2 size={16} /> Tarik persetujuan</button>}
        {canRevoke && ['ACTIVE', 'EXPIRED'].includes(r.lifecycle_status) && <button type="button" className="btn danger" onClick={() => setAct('revoke')}><Ban size={16} /> Batalkan (otoritas)</button>}
      </div>
      {act && <div className="dc-void dc-rise">
        <b>{act === 'withdraw' ? 'Penarikan persetujuan oleh pasien/wakil' : 'Pembatalan oleh otoritas (Rekam Medis/Komite)'}</b>
        {act === 'withdraw' && <><label htmlFor="wb">Nama yang menarik <em>*</em></label><input id="wb" value={f.by_name} onChange={e => setF({ ...f, by_name: e.target.value })} /></>}
        <label htmlFor="wrs">{act === 'withdraw' ? 'Alasan penarikan' : 'Alasan & dasar kewenangan'} <em>*</em></label><textarea id="wrs" rows={2} value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} />
        <p className="muted small">Bukti lama tetap tersimpan (tidak dihapus). Tindakan yang sudah dilakukan sebelum penarikan tetap sah.</p>
        <div className="row end"><button type="button" className="btn sm" onClick={() => setAct(null)}>Batal</button><button type="button" className="btn sm danger" disabled={busy || !f.reason.trim() || (act === 'withdraw' && !f.by_name.trim())} onClick={run}>Konfirmasi</button></div></div>}
      <div className="dc-sum">
        <section><h4>Pihak</h4><ul className="dc-parties">{parts.map(p => <li key={p.participant_id}><span className={`dc-ptype t-${p.type.toLowerCase()}`}>{{ PATIENT: 'Pasien', REPRESENTATIVE: 'Wakil', EXPLAINER: 'Pemberi penjelasan', WITNESS: 'Saksi', INTERPRETER: 'Penerjemah' }[p.type]}</span>
          <b>{p.name}</b>{p.relationship && p.relationship !== 'self' && <small>{d.options.relationships[p.relationship] || p.relationship}</small>}{p.signed_at && <small className="dc-signed"><PenLine size={12} /> {fmt(p.signed_at)}</small>}</li>)}</ul></section>
        {r.explanation && <section><h4>Penjelasan</h4><p className="small muted">{r.explanation.explainer_name} · {fmt(r.explanation.explained_at)} · {r.explanation.media} · teach-back: {r.explanation.teach_back_status || '-'}</p>
          <ul className="dc-exlist">{Object.entries(items).map(([k, x]) => <li key={k} className={x.done ? 'ok' : ''}>{x.done ? <Check size={13} /> : <X size={13} />} <b>{labels[k] || k}</b>{x.text && <span>{x.text}</span>}</li>)}</ul></section>}
        {r.decision && <section><h4>Keputusan</h4><p><Pill map={DECISION} v={r.decision.decision} /> oleh <b>{r.decision.decided_by_name}</b> · {fmt(r.decision.decided_at)}</p>{r.decision.reason && <p className="small">{r.decision.reason}</p>}
          {r.decision.choices && <ul className="dc-exlist">{r.decision.choices.map(c => { const p = r.content.preferences?.[c.i]; return <li key={c.i} className={c.choice === 'OPT_IN' || c.choice === 'ACKNOWLEDGED' ? 'ok' : ''}>{c.choice === 'OPT_OUT' ? <X size={13} /> : <Check size={13} />} <span>{p?.label || c.purpose}{c.recipient ? ` — ${c.recipient}` : ''}</span></li>; })}</ul>}</section>}
        {r.signature && <section><h4>Tanda tangan</h4><p className="small">{r.signature.signature_method === 'WET_INK_SCANNED' ? 'Formulir kertas dipindai' : 'Tanda tangan elektronik alternatif'}{r.last_auth ? ` · ${AUTH[r.last_auth.method]}` : ''} · {fmt(r.signature.signed_at)} · ref {r.signature.provider_transaction_ref}</p></section>}
      </div>
      {d.events?.length > 0 && <section className="dc-tl"><h4><History size={16} /> Jejak audit (append-only)</h4><ol>{d.events.map((e, i) => <li key={i} className={/FAIL|BLOCK|INTEGRITY|REVOK|WITHDRAW/.test(e.event_type) ? 'bad' : /SIGNED|FINALIZED|SUCCESS/.test(e.event_type) ? 'ok' : ''} style={{ '--i': i }}>
        <b>{EVENT[e.event_type] || e.event_type}</b><small>{fmt(e.occurred_at)} · {e.actor_name || e.actor_ref}</small></li>)}</ol></section>}
    </div></div>
  );
}
