'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppWindow, CalendarPlus, Check, ClipboardCheck, Copy, FilePen, FileText, FlaskConical, HeartPulse, History, ImagePlus, Mic, MicOff, Paperclip, Pill, Plus, Search, Stethoscope, Trash2, X } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal } from '../ui';
import { useVoice, voiceSupported } from '@/lib/voice';
import { FORM } from '@/lib/assessment-forms';
import { Assessments } from './EhrAssessment';
import { Prescriptions, Services } from './EhrOrders';

/* Workspace SOAP (v0.46) — satu layar kerja PPA:
   S  : pengkajian awal + teks bebas (suara → teks)
   O  : riwayat, "browser" (TTV, resep terlayani, hasil penunjang, foto/berkas, domain pengkajian)
   A  : dokter → ICD-10 & ICD-9-CM; perawat → SDKI (master keperawatan); riwayat diagnosa kunjungan lalu
   P  : riwayat, penjadwalan kontrol, "browser" (order resep, order penunjang, advice ke PPA lain); perawat → SLKI/SIKI & implementasi */
const BLANK = { s: '', o: '', a: '', p: '', instruction: '', note_type: 'CPPT' };
const CAT = { LAB_PK: 'Lab PK', RAD: 'Radiologi', LAB_PA: 'Lab PA', MIKRO: 'Mikrobiologi', ENDO: 'Endoskopi', EKG: 'EKG', ECHO: 'Ekokardiografi', HD: 'Hemodialisis', LAIN: 'Lainnya' };
const KIND_LABEL = { doctor: 'Dokter', nurse: 'Perawat / Bidan', other: 'PPA' };
const join = (cur, add) => (cur ? `${cur.replace(/\s+$/, '')}\n${add}` : add);
const vitalText = v => `TD ${v.sbp ?? '-'}/${v.dbp ?? '-'} mmHg, N ${v.hr ?? '-'} x/m, RR ${v.rr ?? '-'} x/m, S ${v.temp ?? '-'} °C, SpO2 ${v.spo2 ?? '-'}%${v.consciousness ? `, ${v.consciousness}` : ''}${v.ews_score != null ? `, NEWS2 ${v.ews_score}` : ''}`;
const resultText = (o, it) => { const r = it.result; if (!r) return null; const val = r.value_num ?? r.value_text ?? r.report_text ?? ''; return `${it.name}: ${String(val).slice(0, 300)}${r.unit ? ` ${r.unit}` : ''}${r.flag && r.flag !== 'N' ? ` (${r.flag})` : ''}`; };

/* Ikon aksi kecil seragam */
const Act = ({ icon: I, label, onClick, on, disabled, danger }) => (
  <button type="button" className={`sp-act${on ? ' on' : ''}${danger ? ' danger' : ''}`} onClick={onClick} disabled={disabled} title={label} aria-label={label} aria-pressed={on === undefined ? undefined : !!on}><I size={16} /></button>);
function MicBtn({ onText }) {
  const v = useVoice(onText);
  const ok = useMemo(() => voiceSupported(), []);
  return <Act icon={v.on ? MicOff : Mic} on={v.on} label={ok ? (v.on ? 'Hentikan dikte suara' : 'Dikte suara (voice to text)') : 'Dikte suara belum didukung browser ini (gunakan Chrome/Edge)'} disabled={!ok} onClick={v.toggle} />;
}
function Sec({ letter, title, sub, actions, children }) {
  return (
    <section className={`sp-sec sp-${letter.toLowerCase()}`}>
      <header><span className="sp-letter">{letter}</span><div className="sp-t"><b>{title}</b>{sub && <small>{sub}</small>}</div><div className="sp-acts">{actions}</div></header>
      {children}
    </section>);
}

export function Soap(ctx) {
  const { d, id, reload, toast, can } = ctx;
  const kind = d.me?.kind || 'other';
  const draft = d.notes.find(n => n.status === 'draft' && n.author_id === d.me?.id) || d.notes.find(n => n.status === 'draft');
  const [f, setF] = useState(draft ? { ...BLANK, ...draft } : BLANK);
  const [busy, setBusy] = useState(false);
  const [hist, setHist] = useState(null);
  const [modal, setModal] = useState(null); // 'histS'|'histO'|'histA'|'histP'|'asmS'|'browseO'|'browseP'|'sched'|'cppt'
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const add = k => t => setF(x => ({ ...x, [k]: join(x[k], t) }));
  const loadHist = useCallback(() => api(`/api/cws/encounters/${id}/history`, 'GET', undefined, { background: true }).then(setHist).catch(() => setHist({ notes: [], diagnoses: [], nursing: [] })), [id]);
  useEffect(() => { loadHist(); }, [loadHist]);
  const prevNotes = (hist?.notes || []).filter(n => n.encounter_id !== id);

  function copyLast() {
    const n = hist?.last;
    if (!n) return toast('Belum ada SOAP kunjungan lalu', 'Pasien belum memiliki CPPT bertanda tangan di kunjungan sebelumnya.', 'warn');
    if ((f.s || f.o || f.a || f.p) && !confirm('Isian SOAP saat ini akan diganti dengan SOAP kunjungan terakhir. Lanjutkan?')) return;
    setF(x => ({ ...x, s: n.s || '', o: n.o || '', a: n.a || '', p: n.p || '', instruction: n.instruction || '' }));
    toast('SOAP disalin', `Dari kunjungan ${n.encounter_number} (${fmtTime(n.signed_at || n.created_at)}) — sesuaikan dengan kondisi hari ini.`);
  }
  async function save(sign) {
    let body = { ...f };
    if (sign && !body.a.trim()) body.a = autoA(d); // A otomatis dari diagnosa terpilih bila teks kosong
    if (sign && !body.p.trim() && kind === 'nurse') body.p = autoPNurse(d);
    setBusy(true);
    try {
      const r = await api(`/api/cws/encounters/${id}/notes`, 'POST', { ...body, sign });
      toast(sign ? 'SOAP ditandatangani' : 'Draft tersimpan');
      if (sign) setF(BLANK); else setF(x => ({ ...x, id: r.id || x.id }));
      reload();
    } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  async function delDraft() { if (!f.id || !confirm('Hapus draft SOAP ini?')) return; try { await api(`/api/cws/notes/${f.id}`, 'POST', { action: 'delete' }); setF(BLANK); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  const lastVisit = hist?.last;

  return (
    <div className="sp">
      <div className="sp-bar">
        <div className="sp-bar-t"><b>SOAP</b><span className="sp-kind">{KIND_LABEL[kind]}</span>{f.id && <span className="sp-draft">Draft</span>}</div>
        <div className="sp-acts">
          <select value={f.note_type} onChange={e => set('note_type', e.target.value)} aria-label="Jenis catatan" className="sp-type">
            <option value="CPPT">CPPT</option><option value="ASSESSMENT">Pengkajian awal</option><option value="HANDOVER">Serah terima</option><option value="RESUME">Resume</option></select>
          <Act icon={Copy} label={lastVisit ? `Salin SOAP kunjungan terakhir (${lastVisit.encounter_number})` : 'Salin SOAP kunjungan terakhir (belum ada)'} onClick={copyLast} disabled={!hist} />
          <Act icon={History} label="Riwayat CPPT/SOAP" onClick={() => setModal('cppt')} />
        </div>
      </div>
      {!can.cppt && <p className="nc-callout warn">Anda hanya memiliki akses baca untuk CPPT/SOAP.</p>}

      <Sec letter="S" title="Subjektif" sub="Keluhan & anamnesis" actions={<>
        <Act icon={ClipboardCheck} label="Pengkajian awal" onClick={() => setModal('asmS')} />
        <Act icon={History} label="Riwayat S kunjungan lalu" onClick={() => setModal('histS')} />
        <MicBtn onText={add('s')} /></>}>
        <textarea rows={4} value={f.s} onChange={e => set('s', e.target.value)} placeholder="Keluhan utama, riwayat penyakit sekarang… (ketik atau tekan ikon mikrofon)" disabled={!can.cppt} />
      </Sec>

      <Sec letter="O" title="Objektif" sub="TTV, pemeriksaan, hasil penunjang" actions={<>
        <Act icon={History} label="Riwayat O / TTV" onClick={() => setModal('histO')} />
        <Act icon={AppWindow} label="Browser: TTV, resep, penunjang, berkas, pengkajian" onClick={() => setModal('browseO')} />
        <MicBtn onText={add('o')} /></>}>
        <textarea rows={4} value={f.o} onChange={e => set('o', e.target.value)} placeholder="Pemeriksaan fisik, TTV, hasil penunjang… (gunakan ikon browser untuk menyisipkan data)" disabled={!can.cppt} />
        {d.attachments?.length > 0 && <div className="sp-files">{d.attachments.slice(0, 6).map(a => <a key={a.id} href={`/api/cws/attachments/${a.id}`} target="_blank" rel="noreferrer" className="sp-file"><Paperclip size={13} />{a.title}</a>)}</div>}
      </Sec>

      <Sec letter="A" title="Asesmen" sub={kind === 'nurse' ? 'Diagnosis keperawatan (SDKI)' : kind === 'doctor' ? 'Diagnosa ICD-10 & tindakan ICD-9-CM' : 'Diagnosa medis / keperawatan'} actions={<>
        <Act icon={History} label="Riwayat diagnosa kunjungan lalu" onClick={() => setModal('histA')} />
        <MicBtn onText={add('a')} /></>}>
        <Assess {...ctx} kind={kind} hist={hist} />
        <textarea rows={2} value={f.a} onChange={e => set('a', e.target.value)} placeholder="Catatan asesmen (opsional — bila kosong, diisi otomatis dari diagnosa saat tanda tangan)" disabled={!can.cppt} />
      </Sec>

      <Sec letter="P" title="Planning" sub={kind === 'nurse' ? 'Luaran (SLKI), intervensi (SIKI) & implementasi' : 'Terapi, order, advice & jadwal kontrol'} actions={<>
        <Act icon={History} label="Riwayat P kunjungan lalu" onClick={() => setModal('histP')} />
        <Act icon={CalendarPlus} label="Penjadwalan kontrol (SKDP)" onClick={() => setModal('sched')} />
        <Act icon={AppWindow} label="Browser: order resep, order penunjang, advice PPA" onClick={() => setModal('browseP')} />
        <MicBtn onText={add('p')} /></>}>
        {(kind === 'nurse' || (kind === 'other' && d.nursing_care?.length > 0)) && <NursePlan {...ctx} onInsert={t => setF(x => ({ ...x, p: join(x.p, t) }))} />}
        <textarea rows={4} value={f.p} onChange={e => set('p', e.target.value)} placeholder={kind === 'nurse' ? 'Rencana & implementasi keperawatan…' : 'Terapi, rencana pemeriksaan, edukasi…'} disabled={!can.cppt} />
        {f.instruction && <p className="sp-adv"><b>Advice/instruksi ke PPA:</b> {f.instruction} <button className="link" onClick={() => setModal('browseP')}>ubah</button></p>}
      </Sec>

      {can.cppt && <div className="sp-save">
        {f.id && <button className="btn danger sm sp-del" onClick={delDraft} title="Hapus draft" aria-label="Hapus draft"><Trash2 size={14} /><span>Hapus draft</span></button>}
        <span className="muted small">Catatan bertanda tangan bersifat final; koreksi lewat Addendum.</span>
        <button className="btn" disabled={busy} onClick={() => save(false)}>Simpan draft</button>
        <button className="btn primary" disabled={busy} onClick={() => save(true)}><FilePen size={15} /> Tanda tangani</button>
      </div>}

      {modal === 'asmS' && <Modal title="Pengkajian awal" wide onClose={() => setModal(null)}><Assessments {...ctx} /></Modal>}
      {modal === 'cppt' && <CpptHistory d={d} prev={prevNotes} onClose={() => setModal(null)} />}
      {['histS', 'histO', 'histP'].includes(modal) && <TextHistory k={modal.slice(4).toLowerCase()} d={d} notes={prevNotes} onPick={t => { add(modal.slice(4).toLowerCase())(t); setModal(null); }} onClose={() => setModal(null)} />}
      {modal === 'histA' && <DxHistory {...ctx} kind={kind} hist={hist} onClose={() => setModal(null)} />}
      {modal === 'browseO' && <BrowseO {...ctx} onInsert={t => add('o')(t)} onClose={() => setModal(null)} />}
      {modal === 'browseP' && <BrowseP {...ctx} instruction={f.instruction} setInstruction={v => set('instruction', v)} onInsert={t => add('p')(t)} onClose={() => setModal(null)} />}
      {modal === 'sched' && <Schedule {...ctx} onDone={t => { add('p')(t); setModal(null); }} onClose={() => setModal(null)} />}
    </div>
  );
}
const autoA = d => [...d.diagnoses.map(x => `${x.code_system === 'ICD-9-CM' ? 'Tindakan' : x.rank === 'primary' ? 'Dx utama' : 'Dx'}: ${x.code} ${x.display}`),
  ...(d.nursing_care || []).map(n => `Dx keperawatan: ${n.sdki_code} ${n.sdki_name}`)].join('\n');
const autoPNurse = d => (d.nursing_care || []).map(n => [`${n.sdki_code} ${n.sdki_name}`, ...n.outcomes.map(o => `  Luaran: ${o.name}`), ...n.interventions.map(i => `  Intervensi: ${i.name}${i.items?.length ? ` — ${i.items.join('; ')}` : ''}`), n.implementation ? `  Implementasi: ${n.implementation}` : null].filter(Boolean).join('\n')).join('\n');

/* ===== A: diagnosa medis / keperawatan ===== */
function Assess({ d, id, reload, toast, can, kind }) {
  const tabs = kind === 'nurse' ? ['SDKI'] : kind === 'doctor' ? ['ICD10', 'ICD9'] : ['ICD10', 'ICD9', 'SDKI'];
  const [tab, setTab] = useState(tabs[0]);
  const [term, setTerm] = useState('');
  const [list, setList] = useState(null);
  const [rank, setRank] = useState(d.diagnoses.some(x => x.rank === 'primary' && x.code_system !== 'ICD-9-CM') ? 'secondary' : 'primary');
  const [plan, setPlan] = useState(null);
  const [browse, setBrowse] = useState(false); // SDKI: daftar tampil saat kolom difokus walau belum mengetik
  useEffect(() => {
    const t = term.trim();
    if (t.length < 2 && !(tab === 'SDKI' && browse)) { setList(null); return; }
    const h = setTimeout(() => api(tab === 'ICD10' ? `/api/cws/icd?q=${encodeURIComponent(t)}` : tab === 'ICD9' ? `/api/cws/icd9?q=${encodeURIComponent(t)}` : `/api/cws/sdki?q=${encodeURIComponent(t)}`, 'GET', undefined, { background: true })
      .then(setList).catch(() => setList([])), 300);
    return () => clearTimeout(h);
  }, [term, tab, browse]);
  async function pick(x) {
    try {
      if (tab === 'ICD10') { await api(`/api/cws/encounters/${id}/diagnoses`, 'POST', { code: x.code, display: x.display, rank }); setRank('secondary'); }
      else if (tab === 'ICD9') await api(`/api/cws/encounters/${id}/procedures`, 'POST', { code: x.code, display: x.display });
      else { setPlan(x); setBrowse(false); setList(null); return; }
      toast('Ditambahkan', `${x.code} ${x.display}`); setTerm(''); setList(null); setBrowse(false); reload();
    } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  async function del(x) { const reason = prompt(`Hapus ${x.code}? Tuliskan alasan:`); if (!reason) return; try { await api(`/api/cws/diagnoses/${x.id}`, 'DELETE', { reason }); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  async function delNc(n) { const reason = prompt(`Akhiri ${n.sdki_code} ${n.sdki_name}? Tulis alasan (mis. teratasi / salah input):`); if (!reason) return; try { await api(`/api/cws/nursing-care/${n.id}`, 'PATCH', { action: /salah/i.test(reason) ? 'error' : 'resolve', reason }); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  const icd10 = d.diagnoses.filter(x => x.code_system !== 'ICD-9-CM'), icd9 = d.diagnoses.filter(x => x.code_system === 'ICD-9-CM');
  return (
    <div className="sp-dx">
      <div className="sp-chips">
        {icd10.map(x => <span key={x.id} className={`sp-chip${x.rank === 'primary' ? ' pri' : ''}`} title={x.rank === 'primary' ? 'Diagnosa utama' : 'Diagnosa sekunder'}><b>{x.code}</b>{x.display}{can.cppt && <button onClick={() => del(x)} aria-label={`Hapus ${x.code}`}><X size={12} /></button>}</span>)}
        {icd9.map(x => <span key={x.id} className="sp-chip proc" title="Tindakan ICD-9-CM"><b>{x.code}</b>{x.display}{can.cppt && <button onClick={() => del(x)} aria-label={`Hapus ${x.code}`}><X size={12} /></button>}</span>)}
        {(d.nursing_care || []).map(n => <span key={n.id} className="sp-chip nurse" title="Diagnosis keperawatan (SDKI)"><b>{n.sdki_code}</b>{n.sdki_name}{can.cppt && <button onClick={() => delNc(n)} aria-label={`Akhiri ${n.sdki_code}`}><X size={12} /></button>}</span>)}
        {!icd10.length && !icd9.length && !(d.nursing_care || []).length && <span className="muted small">Belum ada diagnosa.</span>}
      </div>
      {can.cppt && <>
        <div className="sp-dx-bar">
          {tabs.length > 1 && <div className="seg sp-seg">{tabs.map(t => <button key={t} className={tab === t ? 'on' : ''} onClick={() => { setTab(t); setList(null); setBrowse(false); }}>{t === 'ICD10' ? 'ICD-10' : t === 'ICD9' ? 'ICD-9-CM' : 'SDKI'}</button>)}</div>}
          <label className="sp-search"><Search size={15} /><input value={term} onChange={e => setTerm(e.target.value)} onFocus={() => setBrowse(true)}
            placeholder={tab === 'ICD10' ? 'Cari diagnosa ICD-10 (kode/nama)…' : tab === 'ICD9' ? 'Cari tindakan ICD-9-CM (kode/nama)…' : 'Cari diagnosis keperawatan SDKI (kode/nama)…'} />
            {(term || list) && <button type="button" className="sp-x" aria-label="Tutup pencarian" onClick={() => { setTerm(''); setList(null); setBrowse(false); }}><X size={14} /></button>}</label>
          {tab === 'ICD10' && <select value={rank} onChange={e => setRank(e.target.value)} aria-label="Jenis diagnosa" className="sp-rank"><option value="primary">Utama</option><option value="secondary">Sekunder</option></select>}
        </div>
        {list && <ul className="sp-pick">{list.map((x, i) => <li key={x.code + i}><button onClick={() => pick(x)}><span className="code">{x.code}</span><span>{x.display || x.name}</span><Plus size={14} /></button></li>)}
          {!list.length && <li className="muted small">Tidak ditemukan.</li>}</ul>}
      </>}
      {plan && <SdkiPlan {...{ d, id, reload, toast }} sdki={plan} onClose={() => { setPlan(null); setTerm(''); setList(null); }} />}
    </div>
  );
}

/* Pilih SLKI/SIKI dari mapping terbit untuk diagnosis SDKI baru */
function SdkiPlan({ id, reload, toast, sdki, onClose, existing }) {
  const [p, setP] = useState(null);
  const [sel, setSel] = useState({});
  const [impl, setImpl] = useState(existing?.implementation || '');
  useEffect(() => {
    api(`/api/cws/sdki/${encodeURIComponent(sdki.code || sdki.sdki_code)}`).then(r => {
      setP(r);
      const s = {};
      const pre = [...(existing?.outcomes || []), ...(existing?.interventions || [])];
      for (const t of r.targets || []) { const ex = pre.find(x => x.code === t.code); s[t.code] = { on: existing ? !!ex : true, items: new Set(ex ? ex.items : (t.indicators || t.activities || []).map(i => i.name || i.description)) }; }
      setSel(s);
    }).catch(e => setP({ error: e.message }));
  }, [sdki, existing]);
  const toggle = (code, item) => setSel(s => { const c = s[code]; const items = new Set(c.items); if (item == null) return { ...s, [code]: { ...c, on: !c.on } }; items.has(item) ? items.delete(item) : items.add(item); return { ...s, [code]: { ...c, items } }; });
  async function save() {
    const pick = k => (p.targets || []).filter(t => t.kind === k && sel[t.code]?.on).map(t => ({ code: t.code, name: t.name, items: [...sel[t.code].items] }));
    try {
      if (existing) await api(`/api/cws/nursing-care/${existing.id}`, 'PATCH', { outcomes: pick('SLKI'), interventions: pick('SIKI'), implementation: impl });
      else await api(`/api/cws/encounters/${id}/nursing`, 'POST', { sdki_code: sdki.code, outcomes: pick('SLKI'), interventions: pick('SIKI'), implementation: impl });
      toast(existing ? 'Asuhan keperawatan diperbarui' : 'Diagnosis keperawatan ditambahkan', `${sdki.code || sdki.sdki_code} ${sdki.name || sdki.sdki_name}`); reload(); onClose();
    } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const Group = ({ k, title }) => {
    const ts = (p?.targets || []).filter(t => t.kind === k);
    return <div className="sp-plan-g"><h4>{title}</h4>{!ts.length && <p className="muted small">Belum ada mapping {k} terbit untuk diagnosis ini.</p>}
      {ts.map(t => <div key={t.code} className={`sp-plan-t${sel[t.code]?.on ? ' on' : ''}`}>
        <label className="sp-plan-h"><input type="checkbox" checked={!!sel[t.code]?.on} onChange={() => toggle(t.code)} /><b>{t.code}</b> {t.name}</label>
        {t.expectation && <small className="muted">Ekspektasi: {t.expectation}</small>}
        {sel[t.code]?.on && <ul>{(t.indicators || t.activities || []).map((i, n) => { const label = i.name || i.description; return <li key={n}><label><input type="checkbox" checked={sel[t.code].items.has(label)} onChange={() => toggle(t.code, label)} />{i.activity_type && <span className="sp-at">{i.activity_type}</span>}{label}</label></li>; })}</ul>}
      </div>)}</div>;
  };
  return (
    <Modal title={`${existing ? 'Rencana' : 'Tambah'}: ${sdki.code || sdki.sdki_code} ${sdki.name || sdki.sdki_name}`} wide onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={!p || p.error}><Check size={15} /> Simpan</button></>}>
      {!p ? <p className="muted">Memuat luaran & intervensi…</p> : p.error ? <p className="nc-callout warn">{p.error}</p> : <>
        <Group k="SLKI" title="Luaran (SLKI) & indikator" />
        <Group k="SIKI" title="Intervensi (SIKI) & aktivitas" />
        <label className="sp-impl">Implementasi <ImplMic onText={t => setImpl(v => join(v, t))} /><textarea rows={3} value={impl} onChange={e => setImpl(e.target.value)} placeholder="Tindakan yang telah dilakukan, respons pasien…" /></label>
      </>}
    </Modal>);
}
const ImplMic = ({ onText }) => <span className="sp-inline-mic"><MicBtn onText={onText} /></span>;

/* P perawat: daftar asuhan aktif → ubah SLKI/SIKI/implementasi, sisipkan ke P */
function NursePlan({ d, id, reload, toast, can, onInsert }) {
  const [edit, setEdit] = useState(null);
  const list = d.nursing_care || [];
  if (!list.length) return <p className="muted small sp-np-empty">Tambahkan diagnosis keperawatan (SDKI) di bagian A — luaran SLKI & intervensi SIKI akan muncul di sini.</p>;
  return (
    <div className="sp-np">
      {list.map(n => <article key={n.id} className="sp-np-c">
        <header><b>{n.sdki_code}</b><span>{n.sdki_name}</span>
          <div className="sp-acts">{can.cppt && <Act icon={FileText} label="Ubah luaran, intervensi & implementasi" onClick={() => setEdit(n)} />}
            <Act icon={Plus} label="Sisipkan ke P" onClick={() => onInsert(autoPNurse({ nursing_care: [n] }))} /></div></header>
        <div className="sp-np-b">
          {n.outcomes.length > 0 && <p><small>Luaran</small>{n.outcomes.map(o => o.name).join(', ')}</p>}
          {n.interventions.length > 0 && <p><small>Intervensi</small>{n.interventions.map(o => o.name).join(', ')}</p>}
          <p><small>Implementasi</small>{n.implementation || <span className="muted">belum diisi</span>}</p>
        </div>
      </article>)}
      {edit && <SdkiPlan {...{ d, id, reload, toast }} sdki={edit} existing={edit} onClose={() => setEdit(null)} />}
    </div>);
}

/* ===== Riwayat ===== */
function CpptHistory({ d, prev, onClose }) {
  const [scope, setScope] = useState('now');
  const now = d.notes.filter(n => n.status !== 'draft');
  const list = scope === 'now' ? now : prev;
  return (
    <Modal title="Riwayat CPPT / SOAP" wide onClose={onClose}>
      <div className="seg sp-seg"><button className={scope === 'now' ? 'on' : ''} onClick={() => setScope('now')}>Kunjungan ini ({now.length})</button><button className={scope === 'prev' ? 'on' : ''} onClick={() => setScope('prev')}>Kunjungan lalu ({prev.length})</button></div>
      <div className="sp-hist">{list.map(n => <article key={n.id} className="sp-hist-i"><header><b>{n.author_name}</b><span className="pill-mini">{n.profession || n.author_group}</span>{n.encounter_number && <span className="pill-mini">{n.encounter_number}{n.clinic ? ` · ${n.clinic}` : ''}</span>}<time>{fmtTime(n.signed_at || n.created_at)}</time></header>
        {['s', 'o', 'a', 'p'].map(k => n[k] && <p key={k}><b>{k.toUpperCase()}:</b> {n[k]}</p>)}{n.instruction && <p><b>Advice:</b> {n.instruction}</p>}</article>)}
        {!list.length && <p className="muted">Belum ada catatan.</p>}</div>
    </Modal>);
}
function TextHistory({ k, d, notes, onPick, onClose }) {
  const items = [...(k === 'o' ? d.vitals.slice(0, 10).map(v => ({ id: `v${v.id}`, at: v.measured_at, who: v.recorded_by_name, tag: 'TTV', text: vitalText(v) })) : []),
    ...[...d.notes.filter(n => n.status !== 'draft'), ...notes].filter(n => n[k]).slice(0, 30).map(n => ({ id: n.id, at: n.signed_at || n.created_at, who: n.author_name, tag: n.encounter_number || 'Kunjungan ini', text: n[k] }))];
  return (
    <Modal title={`Riwayat ${k.toUpperCase()}`} wide onClose={onClose}>
      <p className="muted small">Klik untuk menyisipkan ke isian {k.toUpperCase()}.</p>
      <div className="sp-hist">{items.map(i => <button key={i.id} className="sp-hist-pick" onClick={() => onPick(i.text)}><header><span className="pill-mini">{i.tag}</span><b>{i.who}</b><time>{fmtTime(i.at)}</time></header><p>{i.text}</p></button>)}
        {!items.length && <p className="muted">Belum ada riwayat.</p>}</div>
    </Modal>);
}
function DxHistory({ id, reload, toast, kind, hist, onClose }) {
  const dx = (hist?.diagnoses || []).filter(x => kind === 'nurse' ? false : true), nc = kind === 'doctor' ? [] : (hist?.nursing || []);
  async function addDx(x) {
    try {
      if (x.code_system === 'ICD-9-CM') await api(`/api/cws/encounters/${id}/procedures`, 'POST', { code: x.code, display: x.display });
      else await api(`/api/cws/encounters/${id}/diagnoses`, 'POST', { code: x.code, display: x.display, rank: 'secondary' });
      toast('Ditambahkan', `${x.code} ${x.display}`); reload();
    } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  async function addNc(x) { try { await api(`/api/cws/encounters/${id}/nursing`, 'POST', { sdki_code: x.sdki_code }); toast('Ditambahkan', `${x.sdki_code} ${x.sdki_name}`); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  return (
    <Modal title="Riwayat diagnosa kunjungan lalu" wide onClose={onClose}>
      {!hist ? <p className="muted">Memuat…</p> : <div className="sp-hist">
        {dx.map(x => <button key={x.code_system + x.code} className="sp-hist-pick row" onClick={() => addDx(x)}><span className="code">{x.code}</span><span className="grow">{x.display}</span><small className="muted">{x.code_system} · {fmtTime(x.created_at)}</small><Plus size={14} /></button>)}
        {nc.map(x => <button key={x.sdki_code} className="sp-hist-pick row" onClick={() => addNc(x)}><span className="code">{x.sdki_code}</span><span className="grow">{x.sdki_name}</span><small className="muted">SDKI · {fmtTime(x.created_at)}</small><Plus size={14} /></button>)}
        {!dx.length && !nc.length && <p className="muted">Belum ada diagnosa di kunjungan sebelumnya.</p>}</div>}
    </Modal>);
}

/* ===== Browser O: TTV, resep terlayani, hasil penunjang, berkas/foto, pengkajian ===== */
function BrowseO(ctx) {
  const { d, onInsert, onClose } = ctx;
  const [tab, setTab] = useState('ttv');
  const [picked, setPicked] = useState(new Set());
  const ins = (key, text) => { onInsert(text); setPicked(s => new Set(s).add(key)); };
  const served = d.prescriptions.filter(p => ['verified', 'dispensed'].includes(p.status));
  const cats = [...new Set(d.orders.map(o => o.category))];
  const [cat, setCat] = useState(cats[0] || null);
  const finals = (d.assessments || []).filter(a => a.status === 'final');
  const TABS = [['ttv', 'TTV', HeartPulse], ['rx', 'Resep', Pill], ['pen', 'Penunjang', FlaskConical], ['file', 'Berkas/Foto', ImagePlus], ['asm', 'Pengkajian', ClipboardCheck]];
  const Pick = ({ k, text, children }) => <button className={`sp-pk${picked.has(k) ? ' done' : ''}`} onClick={() => ins(k, text)}>{children}<span className="sp-pk-i">{picked.has(k) ? <Check size={14} /> : <Plus size={14} />}</span></button>;
  return (
    <Modal title="Browser Objektif" wide onClose={onClose}>
      <nav className="sp-tabs">{TABS.map(([k, l, I]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><span className="sp-tic"><I size={14} /></span>{l}</button>)}</nav>
      <p className="muted small">Klik item untuk menyisipkan ke isian O.</p>
      {tab === 'ttv' && <div className="sp-list">{d.vitals.slice(0, 15).map(v => <Pick key={v.id} k={`v${v.id}`} text={vitalText(v)}><b>{fmtTime(v.measured_at)}</b><span>{vitalText(v)}</span></Pick>)}{!d.vitals.length && <p className="muted">Belum ada TTV.</p>}</div>}
      {tab === 'rx' && <div className="sp-list">{served.map(p => <Pick key={p.id} k={p.id} text={`Obat (${p.status === 'dispensed' ? 'diserahkan' : 'terverifikasi'} ${fmtTime(p.dispensed_at || p.verified_at || p.created_at)}): ${p.items.map(i => `${i.name} ${Number(i.qty)} ${i.unit} ${i.signa}`.trim()).join('; ')}`}>
        <b>{p.number || 'Resep'} · {p.status === 'dispensed' ? 'Diserahkan' : 'Terverifikasi'}</b><span>{p.items.map(i => `${i.name} ${Number(i.qty)} ${i.unit} ${i.signa}`).join(' · ')}</span></Pick>)}
        {!served.length && <p className="muted">Belum ada resep yang dilayani farmasi pada kunjungan aktif.</p>}</div>}
      {tab === 'pen' && <>{cats.length > 0 && <div className="seg sp-seg">{cats.map(c => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{CAT[c] || c}</button>)}</div>}
        <div className="sp-list">{d.orders.filter(o => o.category === cat).flatMap(o => (o.items || []).map(it => ({ o, it, t: resultText(o, it) }))).map(({ o, it, t }) => t
          ? <Pick key={it.id} k={it.id} text={`${CAT[o.category] || o.category} ${o.number}: ${t}`}><b>{o.number} · {it.name}</b><span>{t}</span></Pick>
          : <div key={it.id} className="sp-pk wait"><b>{o.number} · {it.name}</b><span className="muted">Belum ada hasil</span></div>)}
          {!cats.length && <p className="muted">Belum ada order penunjang pada kunjungan ini (Lab PK, Radiologi, Lab PA, Endoskopi, dll.). Order dibuat dari bagian P.</p>}</div></>}
      {tab === 'file' && <Files {...ctx} onInsert={t => ins(`f${Date.now()}`, t)} />}
      {tab === 'asm' && <>
        {finals.length > 0 && <div className="sp-list">{finals.map(a => <Pick key={a.id} k={a.id} text={`${FORM[a.form_code]?.title || a.form_code}: ${a.summary || ''}${a.score != null ? ` (skor ${Number(a.score)})` : ''}`}><b>{FORM[a.form_code]?.title}</b><span>{a.summary}</span></Pick>)}</div>}
        <div className="sp-asm"><Assessments {...ctx} /></div></>}
    </Modal>);
}
/* Unggah foto/berkas: foto dikompres di perangkat (maks 1600 px, JPEG) sebelum dikirim */
function compress(file) {
  return new Promise((res, rej) => {
    if (file.type === 'application/pdf') { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); return; }
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.82)); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Gambar tidak dapat dibaca.')); };
    img.src = url;
  });
}
function Files({ d, id, reload, toast, can, onInsert }) {
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState('');
  async function up(e) {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    if (!/^(image\/|application\/pdf)/.test(file.type)) return toast('Format tidak didukung', 'Gunakan foto (JPG/PNG/WEBP) atau PDF.', 'warn');
    setBusy(true);
    try { const data = await compress(file); const t = title.trim() || file.name.replace(/\.[^.]+$/, '');
      await api(`/api/cws/encounters/${id}/attachments`, 'POST', { title: t, data }); toast('Berkas diunggah', t); setTitle(''); onInsert(`Lampiran: ${t}`); reload(); }
    catch (er) { toast('Gagal mengunggah', er.message, 'danger'); } finally { setBusy(false); }
  }
  async function del(a) { if (!confirm(`Hapus lampiran "${a.title}"?`)) return; try { await api(`/api/cws/attachments/${a.id}`, 'DELETE'); reload(); } catch (er) { toast('Gagal', er.message, 'danger'); } }
  return (
    <div className="sp-files-up">
      {can.cppt && <div className="row"><input className="grow" value={title} onChange={e => setTitle(e.target.value)} placeholder="Judul berkas (mis. Foto luka kaki kanan)" />
        <label className={`btn primary${busy ? ' disabled' : ''}`}><ImagePlus size={15} /> {busy ? 'Mengunggah…' : 'Foto / Berkas'}<input type="file" accept="image/*,application/pdf" capture="environment" hidden onChange={up} disabled={busy} /></label></div>}
      <div className="sp-gallery">{(d.attachments || []).map(a => <figure key={a.id}>
        <a href={`/api/cws/attachments/${a.id}`} target="_blank" rel="noreferrer">{a.mime.startsWith('image/') ? <img src={`/api/cws/attachments/${a.id}`} alt={a.title} loading="lazy" /> : <span className="sp-pdf"><FileText size={28} />PDF</span>}</a>
        <figcaption><b>{a.title}</b><small>{a.uploaded_by_name} · {fmtTime(a.created_at)}</small></figcaption>
        <div className="sp-acts"><Act icon={Plus} label="Sisipkan ke O" onClick={() => onInsert(`Lampiran: ${a.title}`)} />{a.uploaded_by === d.me?.id && <Act icon={Trash2} label="Hapus" danger onClick={() => del(a)} />}</div>
      </figure>)}{!(d.attachments || []).length && <p className="muted">Belum ada berkas/foto pada kunjungan ini.</p>}</div>
      <p className="muted small">Maks 3 MB per berkas; foto dikompres otomatis. Berkas tersimpan di server RS dan hanya dapat dibuka PPA yang berhak.</p>
    </div>);
}

/* ===== Browser P: order resep, order penunjang, advice ke PPA ===== */
function BrowseP(ctx) {
  const { instruction, setInstruction, onClose } = ctx;
  const [tab, setTab] = useState('rx');
  const [adv, setAdv] = useState(instruction || '');
  const TABS = [['rx', 'Order Resep', Pill], ['pen', 'Order Penunjang', FlaskConical], ['adv', 'Advice PPA', Stethoscope]];
  return (
    <Modal title="Browser Planning" wide onClose={() => { setInstruction(adv); onClose(); }}>
      <nav className="sp-tabs">{TABS.map(([k, l, I]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><span className="sp-tic"><I size={14} /></span>{l}</button>)}</nav>
      {tab === 'rx' && <div className="sp-embed"><Prescriptions {...ctx} /></div>}
      {tab === 'pen' && <div className="sp-embed"><Services {...ctx} /></div>}
      {tab === 'adv' && <div className="sp-adv-f">
        <label>Advice / instruksi untuk PPA lain (perawat, farmasi, gizi, fisioterapi…) <span className="sp-inline-mic"><MicBtn onText={t => setAdv(v => join(v, t))} /></span>
          <textarea rows={6} value={adv} onChange={e => setAdv(e.target.value)} placeholder="Mis. Observasi TTV tiap 4 jam; lapor DPJP bila TD > 160/100…" /></label>
        <div className="row end"><button className="btn primary" onClick={() => { setInstruction(adv); onClose(); }}><Check size={15} /> Simpan ke SOAP</button></div>
        <p className="muted small">Advice tersimpan bersama SOAP saat disimpan/ditandatangani.</p>
      </div>}
    </Modal>);
}

/* ===== Penjadwalan kontrol (SKDP) ===== */
function Schedule({ d, id, toast, onDone, onClose }) {
  const tomorrow = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const [f, setF] = useState({ control_date: tomorrow, reason: '', kind: 'kontrol' });
  const [letters, setLetters] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api(`/api/cws/encounters/${id}/control`, 'GET', undefined, { background: true }).then(setLetters).catch(() => setLetters([])); }, [id]);
  const primary = d.diagnoses.find(x => x.rank === 'primary');
  async function save() {
    setBusy(true);
    try { const r = await api(`/api/cws/encounters/${id}/control`, 'POST', { ...f, diagnosis: primary ? `${primary.code} ${primary.display}` : '' });
      toast('Jadwal kontrol dibuat', `${r.letter_number} · ${r.control_date}`);
      onDone(`${f.kind === 'spri' ? 'SPRI' : 'Kontrol'} ${new Date(r.control_date).toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })} di ${r.clinic} (${r.letter_number})${f.reason ? ` — ${f.reason}` : ''}`); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  return (
    <Modal title="Penjadwalan kontrol" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}><CalendarPlus size={15} /> Buat jadwal</button></>}>
      <div className="sp-sched">
        <label>Jenis<select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value })}><option value="kontrol">Surat kontrol (SKDP)</option><option value="spri">Surat perintah rawat inap (SPRI)</option></select></label>
        <label>Tanggal<input type="date" value={f.control_date} min={new Date(Date.now() + 864e5).toISOString().slice(0, 10)} onChange={e => setF({ ...f, control_date: e.target.value })} /></label>
        <label className="span2">Keterangan / rencana<input value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} placeholder="Mis. evaluasi hasil lab, kontrol luka" /></label>
      </div>
      <p className="muted small">Poli kontrol mengikuti poli kunjungan ini; diagnosa utama ikut tercatat. Nomor SKDP dapat dipakai saat pendaftaran kunjungan berikutnya.</p>
      {letters?.length > 0 && <><h4>Jadwal tercatat</h4><ul className="plain sp-letters">{letters.map(l => <li key={l.letter_id}><b>{l.letter_number}</b> {l.control_date} · {l.clinic_name} <span className={`pill-mini${l.status === 'active' ? '' : ' warn'}`}>{l.status === 'active' ? 'Aktif' : l.status === 'used' ? 'Terpakai' : 'Batal'}</span></li>)}</ul></>}
    </Modal>);
}
