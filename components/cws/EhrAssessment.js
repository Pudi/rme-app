'use client';
import { useMemo, useState } from 'react';
import { Activity, AlertTriangle, Apple, ArrowLeft, Baby, Brain, Check, ClipboardList, Clock, History, Lightbulb, PencilLine, PersonStanding, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { ASSESSMENT_FORMS, FORM, evaluate, suitable, levelLabel, painRecommend, PAIN_TOOLS, ALLERGY_CAT, SEVERITY } from '@/lib/assessment-forms';

/* Pengkajian (Dynamic Assessment, Blueprint UCW 5.3) + Alergi pasien. Tata letak mengikuti menu "Pengkajian" RME RTN: kartu form → isian → riwayat. */
const ICON = { ClipboardList, PersonStanding, Baby, Activity, Brain, Apple };
const fmt = t => (t ? new Date(t).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
export const LEVEL_CLS = { tinggi: 'bad', berat: 'bad', berisiko: 'bad', sedang: 'warn', ringan: 'ok', rendah: 'ok', tidak: 'ok', sedasi: 'warn' };
const FACES = ['😀', '🙂', '😐', '🙁', '😣', '😭'];

/* Rekaman terkini per form: draft milik sendiri didahulukan, lalu final terbaru */
export function latestBy(list) {
  const m = {};
  for (const a of list) {
    if (a.status === 'amended') continue;
    const cur = m[a.form_code];
    if (!cur || (a.status === 'draft' && cur.status !== 'draft') || (a.status === cur.status && new Date(a.created_at) > new Date(cur.created_at))) m[a.form_code] = a;
  }
  return m;
}
export function allergyState(d) {
  const al = d.allergies || [];
  if (!al.length) return { kind: 'unknown', text: 'Alergi belum dikaji' };
  if (al.every(a => a.category === 'nka')) return { kind: 'none', text: 'Tidak ada alergi' };
  return { kind: 'yes', text: `Alergi: ${al.filter(a => a.category !== 'nka').map(a => a.substance).join(', ')}` };
}
export function fallRisk(d) {
  const m = latestBy((d.assessments || []).filter(a => a.status === 'final'));
  const r = m.MORSE || m.HUMPTY;
  return r?.level === 'tinggi' ? r : null;
}

export function AsmSummary({ d, go }) {
  const latest = latestBy((d.assessments || []).filter(a => a.status === 'final'));
  const al = allergyState(d);
  return (
    <section className="ehr-card">
      <header><h3>Alergi & pengkajian</h3><button className="link" onClick={() => go('asm')}>Pengkajian</button></header>
      <p className={`as-al ${al.kind}`}>{al.kind === 'yes' ? <AlertTriangle size={15} /> : <ShieldCheck size={15} />} {al.text}</p>
      {Object.values(latest).length ? <ul className="plain as-sum">{Object.values(latest).map(a => <li key={a.id}><b>{FORM[a.form_code]?.title}</b>
        {a.level ? <span className={`as-lv ${LEVEL_CLS[a.level] || ''}`}>{a.score != null && `${Number(a.score)} · `}{levelLabel(a)}</span> : <span className="muted small"> {a.summary}</span>}</li>)}</ul>
        : <p className="muted">Belum ada pengkajian final.</p>}
    </section>
  );
}

export function Assessments({ d, id, reload, toast, can }) {
  const [open, setOpen] = useState(null); // { code, rec?, amend? }
  const [showAll, setShowAll] = useState(false);
  const list = d.assessments || [];
  const latest = useMemo(() => latestBy(list), [list]);
  const age = d.patient.age;
  if (open) return <AsmEditor {...open} d={d} id={id} toast={toast} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); reload(); }} />;
  const fit = ASSESSMENT_FORMS.filter(f => suitable(f, age)), other = ASSESSMENT_FORMS.filter(f => !suitable(f, age));
  const Card = ({ f }) => {
    const I = ICON[f.icon] || ClipboardList; const a = latest[f.code];
    return <div className={`as-card${a?.status === 'final' ? ' done' : ''}`}>
      <div className="as-ch"><span className="as-ic"><I size={20} /></span>
        <div><b>{f.title}</b><small>{f.subtitle || f.desc}</small></div></div>
      <div className="as-st">{!a ? <span className="as-tag">Belum dikaji</span>
        : a.status === 'draft' ? <span className="as-tag draft">Draft · {a.completeness}% lengkap</span>
          : a.level ? <span className={`as-lv ${LEVEL_CLS[a.level] || ''}`}>{a.score != null && `${Number(a.score)} · `}{levelLabel(a)}</span> : <span className="as-tag ok"><Check size={12} /> Selesai</span>}
        {a && <small className="muted">{a.status === 'draft' ? 'Disimpan' : 'Oleh'} {a.author_name} · {fmt(a.finalized_at || a.updated_at)}</small>}</div>
      {can.cppt && <button className="btn sm primary" onClick={() => setOpen({ code: f.code, rec: a?.status === 'draft' ? a : null, base: a?.status === 'final' ? a : null })}>
        {!a ? 'Isi pengkajian' : a.status === 'draft' ? 'Lanjutkan draft' : 'Kaji ulang'}</button>}
    </div>;
  };
  return (
    <div className="ehr-stack">
      <Allergies d={d} id={id} reload={reload} toast={toast} can={can} />
      <section className="ehr-card">
        <header><h3><ClipboardList size={17} /> Pengkajian</h3><span className="muted small">Disarankan untuk pasien {age != null ? `${age} th` : ''} — form dapat disimpan bertahap</span></header>
        <div className="as-grid">{fit.map(f => <Card key={f.code} f={f} />)}</div>
        {other.length > 0 && <>
          <button className="link as-more" onClick={() => setShowAll(x => !x)}>{showAll ? 'Sembunyikan' : 'Tampilkan'} form lain ({other.length}) — tidak sesuai usia</button>
          {showAll && <div className="as-grid">{other.map(f => <Card key={f.code} f={f} />)}</div>}</>}
      </section>
      <section className="ehr-card">
        <header><h3><History size={17} /> Riwayat pengkajian episode ini</h3></header>
        {!list.length ? <p className="muted">Belum ada pengkajian.</p> : <ul className="as-hist">{list.map(a => <HistItem key={a.id} a={a} can={can} toast={toast} reload={reload}
          onAmend={() => setOpen({ code: a.form_code, base: a, amend: a })} onEdit={() => setOpen({ code: a.form_code, rec: a })} />)}</ul>}
      </section>
    </div>
  );
}

function HistItem({ a, can, toast, reload, onAmend, onEdit }) {
  const [x, setX] = useState(false);
  const f = FORM[a.form_code];
  async function del() {
    if (!confirm('Hapus draft pengkajian ini?')) return;
    try { await api(`/api/cws/assessments/${a.id}`, 'DELETE'); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return <li className={`as-hi ${a.status}`}>
    <button className="as-hh" onClick={() => setX(v => !v)} aria-expanded={x}>
      <span><b>{f?.title || a.form_code}</b>{a.version > 1 && <span className="as-tag">Koreksi v{a.version}</span>}
        {a.status === 'draft' && <span className="as-tag draft">Draft {a.completeness}%</span>}{a.status === 'amended' && <span className="as-tag">Dikoreksi</span>}</span>
      <span className="muted small">{a.author_name} · {a.profession} · {fmt(a.finalized_at || a.updated_at)}</span>
      {a.level && <span className={`as-lv ${LEVEL_CLS[a.level] || ''}`}>{a.score != null && `${Number(a.score)} · `}{levelLabel(a)}</span>}
    </button>
    {x && <div className="as-hb">
      {a.amend_reason && <p className="small"><b>Alasan koreksi:</b> {a.amend_reason}</p>}
      <dl>{f?.sections.flatMap(s => s.fields).filter(fl => a.data[fl.key] != null && a.data[fl.key] !== '').map(fl => <div key={fl.key}><dt>{fl.label}</dt><dd>{show(fl, a.data[fl.key])}</dd></div>)}</dl>
      {can.cppt && <div className="row end">
        {a.status === 'draft' && <><button className="btn sm" onClick={del}><Trash2 size={14} /> Hapus draft</button><button className="btn sm primary" onClick={onEdit}>Lanjutkan</button></>}
        {a.status === 'final' && <button className="btn sm" onClick={onAmend}><PencilLine size={14} /> Koreksi</button>}
      </div>}
    </div>}
  </li>;
}
const show = (fl, v) => {
  const lab = s => fl.options?.find(o => o[0] === String(s))?.[1] ?? s;
  if (Array.isArray(v)) return v.map(lab).join(', ');
  const o = fl.options?.find(x => x[0] === String(v));
  return o ? `${o[1]}${fl.type === 'score' ? ` (${o[2]})` : ''}` : String(v);
};

export function AsmEditor({ code, rec, base, amend, d, id, toast, onClose, onSaved, backLabel = 'Kembali ke daftar pengkajian' }) {
  const f = FORM[code];
  const careType = (d.beds || []).find(b => b.status === 'active')?.care_type;
  const [data, setData] = useState(() => {
    const init = { ...(rec?.data || base?.data || (code === 'HUMPTY' && d.patient.sex ? { jk: d.patient.sex } : {})) };
    if (code === 'NYERI' && !init.metode) init.metode = painRecommend({ birthDate: d.patient.birth_date, careType }).code;
    return init;
  });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const r = useMemo(() => evaluate(code, data), [code, data]);
  const set = (k, v) => setData(x => ({ ...x, [k]: v }));
  const visible = f.sections.filter(s => !s.show || s.show(data)).flatMap(s => s.fields.filter(x => !x.show || x.show(data)));
  const partial = visible.filter(x => x.type === 'score').reduce((t, x) => t + (x.options.find(o => o[0] === String(data[x.key]))?.[2] || 0), 0);
  const guide = typeof f.guide === 'function' ? f.guide(data) : f.guide;
  const range = f.range?.(data);
  const rec2 = code === 'NYERI' ? painRecommend({ birthDate: d.patient.birth_date, careType, kondisi: data.kondisi || [] }) : null;
  async function save(final) {
    setBusy(true);
    try {
      if (amend) await api(`/api/cws/assessments/${amend.id}`, 'POST', { data, reason });
      else await api(`/api/cws/encounters/${id}/assessments`, 'POST', { id: rec?.id, form_code: code, data, final });
      toast(final || amend ? 'Pengkajian disimpan' : 'Draft disimpan', r.level_label || '', 'ok'); onSaved({ form_code: code, data, score: r.score, final: !!(final || amend) });
    } catch (e) { toast('Gagal', e.message, 'danger'); }
    setBusy(false);
  }
  const I = ICON[f.icon] || ClipboardList;
  return (
    <div className="ehr-stack">
      <section className="ehr-card as-ed">
        <header className="as-eh">
          <button type="button" className="icon-btn" onClick={onClose} aria-label={backLabel} title={backLabel}><ArrowLeft size={18} /></button>
          <span className="as-ic"><I size={20} /></span>
          <div><h3>{amend ? 'Koreksi · ' : ''}{f.title}</h3><small className="muted">{f.subtitle ? `${f.subtitle} · ` : ''}versi form {f.version}{base && !amend ? ` · pengkajian ulang (isi awal dari ${fmt(base.finalized_at)})` : ''}</small></div>
        </header>
        {f.sections.filter(s => !s.show || s.show(data)).map(s => <fieldset key={s.title} className="as-sec"><legend>{s.title}</legend>
          {s.fields.filter(x => !x.show || x.show(data)).map(x => x.key === 'metode' && rec2
            ? <PainTool key={x.key} x={x} v={data.metode} rec={rec2} set={v => set('metode', v)} />
            : <Field key={x.key} x={x} v={data[x.key]} set={v => set(x.key, v)} data={data} />)}</fieldset>)}
        {r.advice && r.score != null && <div className={`as-advice ${LEVEL_CLS[r.level] || ''}`}><Clock size={18} /><div><b>{r.level_label}</b><span>{r.advice}</span></div></div>}
        {guide && <div className="as-guide"><b>Panduan interpretasi{code === 'NYERI' && data.metode ? ` ${PAIN_TOOLS[data.metode]?.name}` : ''}</b>{guide.map(g => <span key={g}>{g}</span>)}<small className="muted">Ambang mengikuti instrumen baku; verifikasi dengan kebijakan Komite RS.</small></div>}
        {amend && <label className="as-reason">Alasan koreksi <em>wajib</em><input value={reason} onChange={e => setReason(e.target.value)} maxLength={500} placeholder="mis. Salah pilih skor gaya berjalan" /></label>}
        <div className="as-bar">
          <div className="as-prog"><span>Kelengkapan {r.completeness}%</span><i><em style={{ width: `${r.completeness}%` }} /></i></div>
          {(r.score != null || partial > 0) && <span className={`as-lv big ${LEVEL_CLS[r.level] || ''}`}>Skor {r.score ?? partial}{range ? ` / ${range[1]}` : ''}{r.level_label ? ` · ${r.level_label}` : ' (sementara)'}</span>}
          <div className="as-btns">
            {!amend && <button className="btn" disabled={busy} onClick={() => save(false)}>Simpan draft</button>}
            <button className="btn primary" disabled={busy || r.missing.length > 0 || (amend && !reason.trim())} title={r.missing.length ? `Belum diisi: ${r.missing.join(', ')}` : ''} onClick={() => save(true)}>
              <Check size={15} /> {amend ? 'Simpan koreksi' : 'Simpan final'}</button>
          </div>
          {r.missing.length > 0 && <small className="as-miss">Belum diisi: {r.missing.join(', ')}</small>}
        </div>
      </section>
    </div>
  );
}

function Field({ x, v, set }) {
  const req = x.required && <em className="as-req" aria-label="wajib">*</em>;
  if (x.type === 'text') return <label className="as-f"><span>{x.label}{req}</span><input value={v || ''} onChange={e => set(e.target.value)} placeholder={x.placeholder || ''} maxLength={300} /></label>;
  if (x.type === 'textarea') return <label className="as-f"><span>{x.label}{req}</span><textarea rows={2} value={v || ''} onChange={e => set(e.target.value)} maxLength={4000} /></label>;
  if (x.type === 'select') return <label className="as-f"><span>{x.label}{req}</span><select value={v || ''} onChange={e => set(e.target.value)}><option value="">— pilih —</option>{x.options.map(o => <option key={o[0]} value={o[0]}>{o[1]}</option>)}</select></label>;
  if (x.type === 'scale') return <div className="as-f"><span>{x.label}{req}</span>
    <div className="as-scale" role="radiogroup" aria-label={x.label}>{Array.from({ length: x.max - x.min + 1 }, (_, i) => i + x.min).map(n =>
      <button key={n} type="button" role="radio" aria-checked={v === n} className={`s${Math.min(3, Math.ceil(n / 3))}${v === n ? ' on' : ''}`} onClick={() => set(n)}>
        {n % 2 === 0 && <i aria-hidden="true">{FACES[n / 2]}</i>}{n}</button>)}</div></div>;
  if (x.type === 'faces') return <div className="as-f"><span>{x.label}{req}</span>
    <div className="as-faces" role="radiogroup" aria-label={x.label}>{x.options.map(([n, l], i) =>
      <button key={n} type="button" role="radio" aria-checked={v === n} className={`f${i}${v === n ? ' on' : ''}`} onClick={() => set(n)}><i aria-hidden="true">{FACES[i]}</i><b>{n}</b><small>{l}</small></button>)}</div></div>;
  const multi = x.type === 'multi';
  const has = o => (multi ? (v || []).includes(o) : String(v) === o);
  const pick = o => (multi ? set(has(o) ? (v || []).filter(y => y !== o) : [...(v || []), o]) : set(has(o) && !x.required ? '' : o));
  return <div className="as-f"><span>{x.label}{req}{multi && <small className="muted"> (boleh lebih dari satu)</small>}</span>
    <div className={`as-opts${x.type === 'score' ? ' sc' : ''}`} role={multi ? 'group' : 'radiogroup'}>{x.options.map(o =>
      <button key={o[0]} type="button" role={multi ? 'checkbox' : 'radio'} aria-checked={has(o[0])} className={has(o[0]) ? 'on' : ''} onClick={() => pick(o[0])}>
        <span>{o[1]}</span>{x.type === 'score' && <b>{o[2]}</b>}</button>)}</div></div>;
}

/* Pilihan instrumen nyeri: kartu per instrumen + rekomendasi sesuai usia/kondisi pasien */
function PainTool({ x, v, rec, set }) {
  return <div className="as-f"><span>{x.label}<em className="as-req" aria-label="wajib">*</em></span>
    <div className="as-rec"><Lightbulb size={16} /><span>Disarankan: <b>{PAIN_TOOLS[rec.code].name}</b> — {rec.why}</span>{v !== rec.code && <button type="button" className="btn sm" onClick={() => set(rec.code)}>Gunakan</button>}</div>
    <div className="as-tools" role="radiogroup">{x.options.map(([k, name, who]) =>
      <button key={k} type="button" role="radio" aria-checked={v === k} className={`${v === k ? 'on' : ''}${rec.code === k ? ' rec' : ''}`} onClick={() => set(k)}>
        <b>{name}</b><small>{who}</small><em>{PAIN_TOOLS[k].min}–{PAIN_TOOLS[k].max}</em></button>)}</div>
    {v && v !== rec.code && <small className="as-warn"><AlertTriangle size={13} /> Berbeda dari rekomendasi — pastikan instrumen sesuai usia & kemampuan pasien melaporkan nyeri.</small>}</div>;
}

/* ---------- Alergi ---------- */
const BLANK_AL = { category: 'obat', substance: '', reaction: '', severity: '' };
export function Allergies({ d, id, reload, toast, can }) {
  const [f, setF] = useState(null);
  const [end, setEnd] = useState(null);
  const [busy, setBusy] = useState(false);
  const al = d.allergies || [];
  const st = allergyState(d);
  async function add(body) {
    setBusy(true);
    try { await api(`/api/cws/encounters/${id}/allergies`, 'POST', body); toast('Alergi dicatat', body.category === 'nka' ? 'Tidak ada alergi yang diketahui' : body.substance, 'ok'); setF(null); reload(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
    setBusy(false);
  }
  async function stop() {
    setBusy(true);
    try { await api(`/api/cws/allergies/${end.id}`, 'PATCH', { status: end.status, reason: end.reason }); setEnd(null); reload(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
    setBusy(false);
  }
  return (
    <section className={`ehr-card as-alc ${st.kind}`}>
      <header><h3>{st.kind === 'yes' ? <AlertTriangle size={17} /> : <ShieldCheck size={17} />} Alergi & intoleransi</h3>
        {can.cppt && !f && <div className="row">
          {st.kind === 'unknown' && <button className="btn sm" disabled={busy} onClick={() => add({ category: 'nka' })}>Tidak ada alergi</button>}
          <button className="btn sm primary" onClick={() => setF(BLANK_AL)}><Plus size={14} /> Tambah alergi</button></div>}</header>
      {st.kind === 'unknown' && !f && <p className="as-al unknown"><AlertTriangle size={15} /> Riwayat alergi belum dikaji. Tanyakan pada pasien/keluarga sebelum memberi obat.</p>}
      {al.length > 0 && <ul className="as-alist">{al.map(a => <li key={a.id} className={a.category === 'nka' ? 'nka' : `sv-${a.severity || 'x'}`}>
        <span className="as-cat">{ALLERGY_CAT[a.category]}</span>
        <div><b>{a.substance}</b>{(a.reaction || a.severity) && <small>{a.reaction}{a.reaction && a.severity ? ' · ' : ''}{a.severity && `Derajat ${SEVERITY[a.severity].toLowerCase()}`}</small>}
          <small className="muted">Dicatat {a.recorded_by_name} · {fmt(a.created_at)}</small></div>
        {can.cppt && <button className="icon-btn" title="Nonaktifkan" aria-label={`Nonaktifkan ${a.substance}`} onClick={() => setEnd({ ...a, status: 'inactive', reason: '' })}><X size={15} /></button>}
      </li>)}</ul>}
      {f && <div className="as-alf">
        <div className="as-opts" role="radiogroup" aria-label="Kategori">{Object.entries(ALLERGY_CAT).filter(([k]) => k !== 'nka').map(([k, l]) =>
          <button key={k} type="button" role="radio" aria-checked={f.category === k} className={f.category === k ? 'on' : ''} onClick={() => setF({ ...f, category: k })}><span>{l}</span></button>)}</div>
        <div className="as-alg">
          <label className="as-f"><span>Zat / obat / makanan <em className="as-req">*</em></span><input value={f.substance} onChange={e => setF({ ...f, substance: e.target.value })} maxLength={200} placeholder={f.category === 'obat' ? 'mis. Amoksisilin' : 'mis. Udang'} autoFocus /></label>
          <label className="as-f">Reaksi<input value={f.reaction} onChange={e => setF({ ...f, reaction: e.target.value })} maxLength={300} placeholder="mis. Gatal, sesak, bengkak" /></label>
          <label className="as-f">Derajat<select value={f.severity} onChange={e => setF({ ...f, severity: e.target.value })}><option value="">— tidak diketahui —</option>{Object.entries(SEVERITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <div className="row end"><button className="btn" onClick={() => setF(null)}>Batal</button><button className="btn primary" disabled={busy || !f.substance.trim()} onClick={() => add(f)}>Simpan alergi</button></div>
      </div>}
      {end && <Modal title="Nonaktifkan catatan alergi" onClose={() => setEnd(null)} footer={<><button className="btn" onClick={() => setEnd(null)}>Batal</button><button className="btn danger" disabled={busy || !end.reason.trim()} onClick={stop}>Nonaktifkan</button></>}>
        <p><b>{end.substance}</b> <span className="muted">({ALLERGY_CAT[end.category]})</span></p>
        <div className="as-opts" role="radiogroup">{[['inactive', 'Tidak berlaku lagi'], ['entered-in-error', 'Salah input']].map(([k, l]) =>
          <button key={k} type="button" role="radio" aria-checked={end.status === k} className={end.status === k ? 'on' : ''} onClick={() => setEnd({ ...end, status: k })}><span>{l}</span></button>)}</div>
        <label className="as-f"><span>Alasan <em className="as-req">*</em></span><input value={end.reason} onChange={e => setEnd({ ...end, reason: e.target.value })} maxLength={300} /></label>
        <p className="muted small">Catatan tidak dihapus; tetap tersimpan sebagai histori.</p>
      </Modal>}
    </section>
  );
}
