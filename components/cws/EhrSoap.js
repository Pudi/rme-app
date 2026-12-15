'use client';
import { postDiagnosis } from './dx-post';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppWindow, CalendarPlus, Check, CheckCheck, ChevronDown, ClipboardCheck, ClipboardList, Eraser, PencilLine, Copy, FilePen, FileText, FlaskConical, HeartPulse, History, ImagePlus, Mic, MicOff, Paperclip, Pill, Plus, Search, Stethoscope, Trash2, X } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { CpptBoard } from './CpptBoard';
import { useVoice, voiceSupported } from '@/lib/voice';
import { FORM, levelLabel } from '@/lib/assessment-forms';
import { PLAN_TYPES } from './plan-types';
import { Assessments } from './EhrAssessment';
import { Prescriptions } from './EhrRx';
import { Services } from './EhrOrders';
import { BloodPanel, DietPanel, BgSummary } from '../bg/EhrBloodDiet';
import { Droplet, Salad } from 'lucide-react';
import { AdimeForm, SbarForm } from './EhrSbarAdime';
import { SimkepForm } from './EhrSimkep';
import { defaultDuration, planText, sikiSentence, slkiSentence } from './askep-text';
import { AdviceChips, AdviceComposer, adviceToText, useProfessions } from './AdviceComposer';

/* Workspace SOAP (v0.46) — satu layar kerja PPA:
   S  : pengkajian awal + teks bebas (suara → teks)
   O  : riwayat, "browser" (TTV, resep terlayani, hasil penunjang, foto/berkas, domain pengkajian)
   A  : dokter → ICD-10 & ICD-9-CM; perawat → SDKI (master keperawatan); riwayat diagnosa kunjungan lalu
   P  : riwayat, penjadwalan kontrol, "browser" (order resep, order penunjang, advice ke PPA lain); perawat → SLKI/SIKI & implementasi */
const BLANK = { s: '', o: '', a: '', p: '', instruction: '', note_type: 'CPPT', plan_types: [], note_format: 'SOAP', extra: {} };
const CAT = { LAB_PK: 'Lab PK', RAD: 'Radiologi', LAB_PA: 'Lab PA', MIKRO: 'Mikrobiologi', ENDO: 'Endoskopi', EKG: 'EKG', ECHO: 'Ekokardiografi', HD: 'Hemodialisis', LAIN: 'Lainnya' };
const KIND_LABEL = { doctor: 'Dokter', nurse: 'Perawat / Bidan', other: 'PPA' };
const join = (cur, add) => (cur ? `${cur.replace(/\s+$/, '')}\n${add}` : add);
const vitalText = v => `TD ${v.sbp ?? '-'}/${v.dbp ?? '-'} mmHg, N ${v.hr ?? '-'} x/m, RR ${v.rr ?? '-'} x/m, S ${v.temp ?? '-'} °C, SpO2 ${v.spo2 ?? '-'}%${v.consciousness ? `, ${v.consciousness}` : ''}${v.ews_score != null ? `, NEWS2 ${v.ews_score}` : ''}`;
const prevResText = r => `${r.name}: ${String(r.value_num ?? r.value_text ?? r.report_text ?? '').slice(0, 300)}${r.unit ? ` ${r.unit}` : ''}${r.flag && r.flag !== 'N' ? ` (${r.flag})` : ''}`;
const resultText = (o, it) => { const r = it.result; if (!r) return null; const val = r.value_num ?? r.value_text ?? r.report_text ?? ''; return `${it.name}: ${String(val).slice(0, 300)}${r.unit ? ` ${r.unit}` : ''}${r.flag && r.flag !== 'N' ? ` (${r.flag})` : ''}`; };

/* Ikon aksi kecil seragam */
const Act = ({ icon: I, label, onClick, on, disabled, danger }) => (
  <button type="button" className={`sp-act${on ? ' on' : ''}${danger ? ' danger' : ''}`} onClick={onClick} disabled={disabled} title={label} aria-label={label} aria-pressed={on === undefined ? undefined : !!on}><I size={16} /></button>);
function MicBtn({ onText }) {
  const toast = useToast();
  const v = useVoice(onText, msg => toast('Dikte suara', msg, 'warn'));
  return <span className="sp-mic"><Act icon={v.on ? MicOff : Mic} on={v.on} label={v.on ? 'Hentikan dikte suara' : 'Dikte suara (voice to text)'} onClick={v.toggle} />
    {v.on && <span className="sp-live" role="status" aria-live="polite"><i />{v.interim || 'Mendengarkan… silakan bicara'}</span>}</span>;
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
  const gizi = !!d.me?.gizi;
  const simkep = kind !== 'doctor';
  const startFmt = draft?.note_format || (gizi ? 'ADIME' : kind === 'nurse' ? 'SIMKEP' : 'SOAP');
  const [f, setF] = useState(draft ? { ...BLANK, ...draft, plan_types: draft.plan_types || [], extra: draft.extra || {} } : { ...BLANK, note_format: startFmt });
  const fmt = f.note_format || 'SOAP';
  const blankOf = nf => ({ ...BLANK, note_format: nf, extra: nf === 'SBAR' ? { mode: d.ews_open ? 'report' : 'handover' } : {} });
  function switchFmt(nf) {
    if (nf === fmt) return;
    if ((f.s || f.o || f.a || f.p) && !confirm(`Isian ${fmt} saat ini belum ditandatangani. Simpan draft dulu bila perlu. Ganti ke ${nf} dengan lembar kosong?`)) return;
    setF(blankOf(nf));
  }
  const [busy, setBusy] = useState(false);
  const [hist, setHist] = useState(null);
  const [modal, setModal] = useState(null); // 'histS'|'histO'|'histA'|'histP'|'asmS'|'browseO'|'browseP'|'sched'|'cppt'
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const add = k => t => setF(x => ({ ...x, [k]: join(x[k], t) }));
  const loadHist = useCallback(() => api(`/api/cws/encounters/${id}/history`, 'GET', undefined, { background: true }).then(setHist).catch(() => setHist({ notes: [], diagnoses: [], nursing: [] })), [id]);
  useEffect(() => { loadHist(); }, [loadHist]);
  const prevNotes = (hist?.notes || []).filter(n => n.encounter_id !== id);

  function copyNote(n, label) {
    if ((f.s || f.o || f.a || f.p) && !confirm('Isian SOAP saat ini akan diganti dengan SOAP yang disalin. Lanjutkan?')) return;
    const nf = n.note_format === 'ADIME' && !gizi ? 'SOAP' : n.note_format || 'SOAP';
    setF(x => ({ ...x, s: n.s || '', o: n.o || '', a: n.a || '', p: n.p || '', instruction: nf === 'SBAR' ? '' : n.instruction || '', plan_types: n.plan_types || [], note_format: nf, extra: nf === 'SOAP' ? (n.extra?.advice?.length ? { advice: n.extra.advice } : {}) : { ...(n.extra || {}), readback: false, tbak: undefined } }));
    toast('SOAP disalin', `${label || `Dari ${n.author_name}`} (${fmtTime(n.signed_at || n.created_at)}) — sesuaikan dengan kondisi saat ini.`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function copyLast() {
    const n = hist?.last;
    if (!n) return toast('Belum ada SOAP kunjungan lalu', 'Pasien belum memiliki CPPT bertanda tangan di kunjungan sebelumnya.', 'warn');
    copyNote(n, `Dari kunjungan ${n.encounter_number}`);
  }
  // Cadangan isian per tab (sessionStorage, hilang saat tab ditutup — aman untuk komputer bersama): SOAP tidak hilang bila halaman dimuat ulang / simpan gagal (dihapus setelah ditandatangani)
  const bk = `rme-soap:${id}:${d.me?.id || ''}`;
  useEffect(() => { try { const b = JSON.parse(sessionStorage.getItem(bk) || 'null');
    if (b && !draft && Date.now() - b.at < 864e5 && (b.s || b.o || b.a || b.p)) { setF(x => (x.s || x.o || x.a || x.p ? x : { ...x, ...b.f })); toast('Isian SOAP dipulihkan', 'Isian yang belum tersimpan dikembalikan dari perangkat ini.'); } } catch {} }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { if (f.s || f.o || f.a || f.p) sessionStorage.setItem(bk, JSON.stringify({ at: Date.now(), s: !!f.s, o: !!f.o, a: !!f.a, p: !!f.p, f: { s: f.s, o: f.o, a: f.a, p: f.p, instruction: f.instruction, plan_types: f.plan_types, id: f.id, note_format: f.note_format, extra: f.extra } })); } catch {} }, [f, bk]);
  async function save(sign, over) {
    const str = v => String(v ?? '');
    const cur = over ? { ...f, ...over } : f;
    const body = { ...cur, s: str(cur.s), o: str(cur.o), a: str(cur.a), p: str(cur.p), instruction: str(cur.instruction), plan_types: cur.plan_types || [] };
    if (fmt !== 'SOAP') return saveAlt(body, sign);
    if (sign && !body.a.trim()) body.a = autoA(d); // A otomatis dari diagnosa terpilih bila teks kosong
    if (sign && !body.p.trim() && kind === 'nurse') body.p = autoPNurse(d);
    if (sign && !(body.s.trim() || body.o.trim())) return toast('Belum dapat ditandatangani', 'Isi minimal S atau O.', 'warn');
    if (sign && !(body.a.trim() && body.p.trim())) return toast('Belum dapat ditandatangani', !body.a.trim() ? 'A kosong: tulis asesmen atau pilih diagnosa.' : 'P (Planning) wajib diisi.', 'warn');
    setBusy(true);
    const send = b => api(`/api/cws/encounters/${id}/notes`, 'POST', { ...b, sign });
    try {
      let r;
      try { r = await send(body); }
      catch (e) {
        // draft lama sudah ditandatangani/dihapus/milik PPA lain → simpan isian sekarang sebagai catatan baru, isian tidak hilang
        if (!body.id || ![403, 404, 409].includes(e.status)) throw e;
        r = await send({ ...body, id: undefined });
        toast('Disimpan sebagai catatan baru', 'Draft sebelumnya tidak dapat diubah lagi, isian Anda disimpan sebagai catatan baru.', 'warn');
      }
      toast(sign ? 'SOAP ditandatangani' : 'Draft tersimpan');
      if (sign) { setF(BLANK); try { sessionStorage.removeItem(bk); } catch {} } else setF(x => ({ ...x, id: r.id || x.id }));
      reload();
    } catch (e) { toast('Gagal menyimpan SOAP', `${e.message} Isian Anda tetap ada di layar.`, 'danger'); } finally { setBusy(false); }
  }
  async function saveAlt(body, sign) {
    setBusy(true);
    try {
      const r = await api(`/api/cws/encounters/${id}/notes`, 'POST', { ...body, sign });
      toast(sign ? `${fmt} ditandatangani` : 'Draft tersimpan', sign && body.extra?.mode === 'report' && body.instruction?.trim() ? 'DPJP mendapat notifikasi untuk memverifikasi instruksi lisan dalam 1×24 jam.' : undefined);
      if (sign) { setF(blankOf(fmt)); try { sessionStorage.removeItem(bk); } catch {} } else setF(x => ({ ...x, id: r.id || x.id, ...(body.extra ? { extra: body.extra } : {}) }));
      reload();
      return true;
    } catch (e) { toast(`Gagal menyimpan ${fmt}`, `${e.message} Isian Anda tetap ada di layar.`, 'danger'); return false; } finally { setBusy(false); }
  }
  async function delDraft() { if (!f.id || !confirm(`Hapus draft ${fmt} ini?`)) return; try { await api(`/api/cws/notes/${f.id}`, 'POST', { action: 'delete' }); setF(blankOf(fmt)); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  const lastVisit = hist?.last;

  return (
    <div className="sp">
      <div className="sp-bar">
        <div className="sp-bar-t"><div className="seg sp-fmt" role="tablist" aria-label="Format catatan">
            {[...(simkep ? ['SIMKEP'] : []), 'SOAP', 'SBAR', ...(gizi ? ['ADIME'] : [])].map(k => <button key={k} role="tab" aria-selected={fmt === k} className={fmt === k ? 'on' : ''} onClick={() => switchFmt(k)} disabled={!can.cppt && k !== fmt}>{k}</button>)}</div>
          <span className="sp-kind">{KIND_LABEL[kind]}</span>{f.id && <span className="sp-draft">Draft</span>}</div>
        <div className="sp-acts">
          <Act icon={Copy} label={lastVisit ? `Salin SOAP kunjungan terakhir (${lastVisit.encounter_number})` : 'Salin SOAP kunjungan terakhir (belum ada)'} onClick={copyLast} disabled={!hist} />
          <Act icon={History} label="Riwayat CPPT/SOAP" onClick={() => setModal('cppt')} />
        </div>
      </div>
      {!can.cppt && <p className="nc-callout warn">Anda hanya memiliki akses baca untuk CPPT/SOAP.</p>}
      {fmt === 'SOAP' && can.cppt && d.ews_open && !d.notes.some(n => n.note_format === 'SBAR' && n.status !== 'draft' && new Date(n.created_at) > new Date(d.ews_open.created_at)) &&
        <p className="nc-callout warn sp-ews">Alert EWS <b>{d.ews_open.priority}</b>{d.ews_open.score != null && ` (skor ${d.ews_open.score})`} sejak {fmtTime(d.ews_open.created_at)} belum dilaporkan dengan SBAR. <button className="btn sm" onClick={() => setF({ ...blankOf('SBAR'), extra: { mode: 'report', channel: 'telepon' } })}>Buat SBAR lapor DPJP</button></p>}
      {fmt === 'SBAR' && <SbarForm d={d} f={f} setF={setF} can={can} busy={busy} onSave={save} onDelete={delDraft} />}
      {fmt === 'SIMKEP' && <SimkepForm d={d} id={id} f={f} setF={setF} can={can} busy={busy} onSave={save} onDelete={delDraft} toast={toast} reload={reload}
        assess={<Assess {...ctx} kind="nurse" hist={hist} />} Plan={SdkiPlan} onAsm={() => setModal('asmS')} vital={d.vitals?.[0] ? `TTV: ${vitalText(d.vitals[0])}` : null} />}
      {fmt === 'ADIME' && <AdimeForm d={d} id={id} f={f} setF={setF} can={can} busy={busy} onSave={save} onDelete={delDraft} />}
      {fmt === 'SOAP' && <>

      <Sec letter="S" title="Subjektif" sub="Keluhan & anamnesis" actions={<>
        <Act icon={ClipboardCheck} label="Ambil data dari pengkajian" onClick={() => setModal('asmS')} />
        <Act icon={History} label="Riwayat S kunjungan lalu" onClick={() => setModal('histS')} />
        <MicBtn onText={add('s')} /></>}>
        {can.cppt && <AsmPullBar d={d} onOpen={() => setModal('asmS')} />}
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
        <Act icon={AppWindow} label="Browser: order resep, penunjang, darah, diet & advice PPA" onClick={() => setModal('browseP')} />
        <MicBtn onText={add('p')} /></>}>
        <BgSummary id={id} onOpen={t => setModal(`browseP:${t}`)} />
        <PlanTypes value={f.plan_types} onChange={v => set('plan_types', v)} disabled={!can.cppt} />
        {(kind === 'nurse' || (kind === 'other' && d.nursing_care?.length > 0)) && <NursePlan {...ctx} onInsert={t => setF(x => ({ ...x, p: join(x.p, t) }))} />}
        <textarea rows={4} value={f.p} onChange={e => set('p', e.target.value)} placeholder={kind === 'nurse' ? 'Rencana & implementasi keperawatan…' : 'Terapi, rencana pemeriksaan, edukasi…'} disabled={!can.cppt} />
        <AdviceChips advice={f.extra?.advice} instruction={f.instruction} onEdit={can.cppt ? () => setModal('browseP:adv') : null} />
      </Sec>

      {can.cppt && <div className="sp-save">
        {f.id && <button className="btn danger sm sp-del" onClick={delDraft} title="Hapus draft" aria-label="Hapus draft"><Trash2 size={14} /><span>Hapus draft</span></button>}
        <span className="muted small">Catatan bertanda tangan bersifat final; koreksi lewat Addendum.</span>
        <button className="btn" disabled={busy} onClick={() => save(false)}>Simpan draft</button>
        <button className="btn primary" disabled={busy} onClick={() => save(true)}><FilePen size={15} /> Tanda tangani</button>
      </div>}
      </>}

      <CpptBoard {...ctx} history={hist} onCopy={can.cppt ? n => copyNote(n) : null} />

      {modal === 'asmS' && <AsmPull {...ctx} onInsert={t => add('s')(t)} onClose={() => setModal(null)} />}
      {modal === 'cppt' && <Modal title="Riwayat CPPT / SOAP" wide onClose={() => setModal(null)}><CpptBoard {...ctx} history={hist} initialTab={prevNotes.length && !d.notes.some(n => n.status !== 'draft') ? 'history' : 'aktif'} onCopy={n => { copyNote(n); setModal(null); }} embedded /></Modal>}
      {['histS', 'histO', 'histP'].includes(modal) && <TextHistory k={modal.slice(4).toLowerCase()} d={d} notes={prevNotes} hist={hist} onPick={t => { add(modal.slice(4).toLowerCase())(t); setModal(null); }} onClose={() => setModal(null)} />}
      {modal === 'histA' && <DxHistory {...ctx} kind={kind} hist={hist} onClose={() => setModal(null)} />}
      {modal === 'browseO' && <BrowseO {...ctx} hist={hist} onInsert={t => add('o')(t)} onClose={() => setModal(null)} />}
      {modal?.startsWith('browseP') && <BrowseP {...ctx} initial={modal.split(':')[1]} instruction={f.instruction} advice={f.extra?.advice} setAdvice={(list, text) => setF(x => ({ ...x, instruction: text, extra: { ...(x.extra || {}), advice: list } }))} onInsert={t => add('p')(t)} onClose={() => setModal(null)} />}
      {modal === 'sched' && <Schedule {...ctx} onDone={t => { add('p')(t); setModal(null); }} onClose={() => setModal(null)} />}
    </div>
  );
}
const autoA = d => [...d.diagnoses.map(x => `${x.code_system === 'ICD-9-CM' ? 'Tindakan' : x.rank === 'primary' ? 'Dx utama' : 'Dx'}: ${x.code} ${x.display}`),
  ...(d.nursing_care || []).map(n => `Dx keperawatan: ${n.sdki_code} ${n.sdki_name}`)].join('\n');
/* P perawat dirangkai menjadi kalimat dari master SLKI/SIKI (v0.78) */
const autoPNurse = d => planText(d.nursing_care, defaultDuration(d));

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
      if (tab === 'ICD10') { await postDiagnosis(id, { code: x.code, display: x.display, rank }); setRank('secondary'); }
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

/* Pilih SLKI/SIKI dari mapping terbit. Tidak ada yang terpilih otomatis: perawat memilih luaran/intervensi
   beserta indikator/aktivitas yang sesuai kondisi pasien (asuhan yang sudah ada memuat pilihan tersimpan). */
function SdkiPlan({ id, reload, toast, sdki, onClose, existing }) {
  const [p, setP] = useState(null);
  const [sel, setSel] = useState({});
  const [open, setOpen] = useState({});
  const [impl, setImpl] = useState(existing?.implementation || '');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api(`/api/cws/sdki/${encodeURIComponent(sdki.code || sdki.sdki_code)}`).then(r => {
      setP(r);
      const s = {};
      const pre = [...(existing?.outcomes || []), ...(existing?.interventions || [])];
      for (const t of r.targets || []) { const ex = pre.find(x => x.code === t.code); s[t.code] = { on: !!ex, items: new Set(ex ? ex.items : []) }; }
      setSel(s);
    }).catch(e => setP({ error: e.message }));
  }, [sdki, existing]);
  const labelOf = i => i.name || i.description;
  const itemsOf = t => t.indicators || t.activities || [];
  const toggle = code => { setSel(s => ({ ...s, [code]: { ...s[code], on: !s[code]?.on } })); setOpen(o => ({ ...o, [code]: !sel[code]?.on })); };
  const toggleItem = (code, item) => setSel(s => { const c = s[code]; const items = new Set(c.items); items.has(item) ? items.delete(item) : items.add(item); return { ...s, [code]: { on: c.on || items.size > 0, items } }; });
  const setAll = (t, on) => setSel(s => ({ ...s, [t.code]: { on: on || s[t.code].on, items: new Set(on ? itemsOf(t).map(labelOf) : []) } }));
  const chosen = k => (p?.targets || []).filter(t => t.kind === k && sel[t.code]?.on);
  async function save() {
    const empty = [...chosen('SLKI'), ...chosen('SIKI')].find(t => itemsOf(t).length && !sel[t.code].items.size);
    if (empty) { setOpen(o => ({ ...o, [empty.code]: true })); return toast('Lengkapi pilihan', `Pilih minimal satu ${empty.kind === 'SLKI' ? 'indikator' : 'aktivitas'} untuk ${empty.code} ${empty.name}, atau batalkan centangnya.`, 'warn'); }
    if (!existing && !chosen('SLKI').length && !chosen('SIKI').length && !confirm('Belum ada luaran (SLKI) maupun intervensi (SIKI) yang dipilih. Simpan diagnosis saja?')) return;
    const pick = k => chosen(k).map(t => ({ code: t.code, name: t.name, items: [...sel[t.code].items] }));
    setBusy(true);
    try {
      if (existing) await api(`/api/cws/nursing-care/${existing.id}`, 'PATCH', { outcomes: pick('SLKI'), interventions: pick('SIKI'), implementation: impl });
      else await api(`/api/cws/encounters/${id}/nursing`, 'POST', { sdki_code: sdki.code, outcomes: pick('SLKI'), interventions: pick('SIKI'), implementation: impl });
      toast(existing ? 'Asuhan keperawatan diperbarui' : 'Diagnosis keperawatan ditambahkan', `${sdki.code || sdki.sdki_code} ${sdki.name || sdki.sdki_name}`); reload(); onClose();
    } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  const group = (k, title, sub) => {
    const ts = (p?.targets || []).filter(t => t.kind === k);
    const n = ts.filter(t => sel[t.code]?.on).length;
    return <section className={`sk-g k-${k.toLowerCase()}`}>
      <header><span className="sk-gk">{k}</span><div><b>{title}</b><small>{sub}</small></div><span className={`sk-cnt${n ? ' on' : ''}`}>{n}/{ts.length} dipilih</span></header>
      {!ts.length && <p className="muted small sk-none">Belum ada mapping {k} terbit untuk diagnosis ini.</p>}
      {ts.map((t, ti) => { const c = sel[t.code] || { on: false, items: new Set() }; const items = itemsOf(t); const isOpen = open[t.code] ?? false;
        return <div key={t.code} className={`sk-t${c.on ? ' on' : ''}${isOpen ? ' open' : ''}`} style={{ '--i': Math.min(ti, 12) }}>
          <div className="sk-th">
            <button type="button" className="sk-ck" role="checkbox" aria-checked={c.on} onClick={() => toggle(t.code)} aria-label={`Pilih ${t.code} ${t.name}`}><Check size={14} /></button>
            <button type="button" className="sk-tt" onClick={() => setOpen(o => ({ ...o, [t.code]: !isOpen }))} aria-expanded={isOpen}>
              <span><b>{t.code}</b> {t.name}{t.expectation && <small>Ekspektasi: {t.expectation}</small>}</span>
              <span className="sk-n">{c.items.size}/{items.length}</span><ChevronDown size={16} className="sk-chev" aria-hidden="true" />
            </button>
          </div>
          {isOpen && <div className="sk-body">
            {items.length > 0 && <div className="sk-tools"><button type="button" className="link" onClick={() => setAll(t, true)}><CheckCheck size={13} /> Pilih semua</button>
              {c.items.size > 0 && <button type="button" className="link" onClick={() => setAll(t, false)}><Eraser size={13} /> Kosongkan</button>}</div>}
            <ul>{items.map((i, n) => { const label = labelOf(i); const on = c.items.has(label); return <li key={n} style={{ '--j': Math.min(n, 14) }}>
              <button type="button" className={`sk-it${on ? ' on' : ''}`} role="checkbox" aria-checked={on} onClick={() => toggleItem(t.code, label)}>
                <span className="sk-box"><Check size={12} /></span>{i.activity_type && <span className="sp-at">{i.activity_type}</span>}<span>{label}</span></button></li>; })}</ul>
            {!items.length && <p className="muted small">Tidak ada {k === 'SLKI' ? 'indikator' : 'aktivitas'} terdaftar.</p>}
          </div>}
        </div>; })}
    </section>;
  };
  return (
    <Modal title={`${existing ? 'Rencana' : 'Tambah'}: ${sdki.code || sdki.sdki_code} ${sdki.name || sdki.sdki_name}`} wide onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={!p || p.error || busy}><Check size={15} /> Simpan</button></>}>
      {!p ? <div className="sk-skel" aria-label="Memuat luaran & intervensi"><i /><i /><i /></div> : p.error ? <p className="nc-callout warn">{p.error}</p> : <div className="sk">
        <p className="sk-hint">Centang luaran & intervensi yang sesuai, lalu pilih indikator/aktivitasnya. Tidak ada pilihan otomatis.</p>
        {group('SLKI', 'Luaran (SLKI)', 'Kriteria hasil & indikator')}
        {group('SIKI', 'Intervensi (SIKI)', 'Observasi, terapeutik, edukasi, kolaborasi')}
        <label className="sp-impl">Implementasi <ImplMic onText={t => setImpl(v => join(v, t))} /><textarea rows={3} value={impl} onChange={e => setImpl(e.target.value)} placeholder="Tindakan yang telah dilakukan, respons pasien…" /></label>
      </div>}
    </Modal>);
}
const ImplMic = ({ onText }) => <span className="sp-inline-mic"><MicBtn onText={onText} /></span>;

/* P perawat: daftar asuhan aktif → ubah SLKI/SIKI/implementasi, sisipkan ke P */
function NursePlan({ d, id, reload, toast, can, onInsert }) {
  const [edit, setEdit] = useState(null);
  const list = d.nursing_care || [];
  const dur = defaultDuration(d);
  if (!list.length) return <p className="muted small sp-np-empty">Tambahkan diagnosis keperawatan (SDKI) di bagian A — luaran SLKI & intervensi SIKI akan muncul di sini.</p>;
  return (
    <div className="sp-np">
      {list.map(n => <article key={n.id} className="sp-np-c">
        <header><b>{n.sdki_code}</b><span>{n.sdki_name}</span>
          <div className="sp-acts">{can.cppt && <Act icon={FileText} label="Ubah luaran, intervensi & implementasi" onClick={() => setEdit(n)} />}
            <Act icon={Plus} label="Sisipkan ke P" onClick={() => onInsert(planText([n], dur))} /></div></header>
        <div className="sp-np-b">
          {n.outcomes.map(o => <p key={o.code}><small>Tujuan · {o.code}</small>{slkiSentence(o, dur)}</p>)}
          {n.interventions.map(i => <p key={i.code}><small>Intervensi · {i.code}</small>{sikiSentence(i)}</p>)}
          <p><small>Implementasi</small>{n.implementation || <span className="muted">belum diisi</span>}</p>
        </div>
      </article>)}
      {edit && <SdkiPlan {...{ d, id, reload, toast }} sdki={edit} existing={edit} onClose={() => setEdit(null)} />}
    </div>);
}

/* ===== P: kategori Planning ===== */
function PlanTypes({ value = [], onChange, disabled }) {
  const tog = k => onChange(value.includes(k) ? value.filter(x => x !== k) : [...value, k]);
  return <div className="pt" role="group" aria-label="Jenis rencana (Planning)">
    <span className="pt-lbl">Jenis rencana</span>
    <div className="pt-row">{PLAN_TYPES.map((t, i) => { const on = value.includes(t.k); const I = t.icon; return (
      <button key={t.k} type="button" className={`pt-c t-${t.k}${on ? ' on' : ''}`} aria-pressed={on} disabled={disabled} onClick={() => tog(t.k)} title={t.desc} style={{ '--i': i }}>
        <span className="pt-ic"><I size={15} /></span><span className="pt-tx"><b>{t.label}</b><small>{t.desc}</small></span>{on && <Check size={14} className="pt-ok" />}
      </button>); })}</div>
  </div>;
}

/* ===== S: ambil data dari pengkajian ===== */
const ASM_SCORE = ['score', 'faces', 'scale'];
const asmVal = (x, v) => {
  if (Array.isArray(v)) return v.map(s => x.options?.find(o => String(o[0]) === String(s))?.[1] || s).join(', ');
  const o = x.options?.find(o => String(o[0]) === String(v));
  return o ? o[1] : String(v);
};
/* Rekaman terkini per form (draft milik sendiri atau final terbaru) */
function asmLatest(list) {
  const m = {};
  for (const a of list || []) {
    if (!['final', 'draft'].includes(a.status)) continue;
    const cur = m[a.form_code];
    if (!cur || new Date(a.updated_at || a.created_at) > new Date(cur.updated_at || cur.created_at)) m[a.form_code] = a;
  }
  return Object.values(m).sort((x, y) => (x.form_code === 'UMUM' ? -1 : y.form_code === 'UMUM' ? 1 : 0));
}
function asmLines(a) {
  const f = FORM[a.form_code]; const data = a.data || {};
  if (!f) return a.summary ? [`${a.form_code}: ${a.summary}`] : [];
  const fields = f.sections.filter(s => !s.show || s.show(data)).flatMap(s => s.fields.filter(x => !x.show || x.show(data)));
  const lines = [];
  if (a.score != null) lines.push(`${f.label ? `${f.title} (${f.label(data)})` : f.title}: skor ${Number(a.score)} — ${levelLabel(a)}`);
  for (const x of fields) {
    if (ASM_SCORE.includes(x.type)) continue;
    const v = data[x.key];
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
    lines.push(`${x.label}: ${asmVal(x, v)}`);
  }
  if (!lines.length && a.summary) lines.push(`${f.title}: ${a.summary}`);
  return lines;
}

function AsmPullBar({ d, onOpen }) {
  const n = asmLatest(d.assessments).length;
  return <button type="button" className={`ap-bar${n ? ' has' : ''}`} onClick={onOpen}>
    <span className="ap-bic"><ClipboardList size={15} /></span>
    <span><b>{n ? 'Ambil dari pengkajian' : 'Pengkajian belum diisi'}</b><small>{n ? `${n} form pengkajian tersedia — pilih untuk disisipkan ke S` : 'Isi pengkajian awal, lalu sisipkan ke S'}</small></span>
    {n > 0 && <span className="ap-n">{n}</span>}
  </button>;
}

function AsmPull(ctx) {
  const { d, onInsert, onClose } = ctx;
  const list = useMemo(() => asmLatest(d.assessments), [d.assessments]);
  const [tab, setTab] = useState(list.length ? 'pick' : 'form');
  const [sel, setSel] = useState(() => new Set());
  const [fields, setFields] = useState({}); // id → Set(indeks baris yang DIKECUALIKAN)
  const tog = id => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const togLine = (id, i) => setFields(f => { const n = new Set(f[id] || []); n.has(i) ? n.delete(i) : n.add(i); return { ...f, [id]: n }; });
  const textOf = a => { const ex = fields[a.id] || new Set(); const f = FORM[a.form_code]; const l = asmLines(a).filter((_, i) => !ex.has(i)); if (!l.length) return ''; return a.score != null ? l.join('\n') : [`[${f?.title || a.form_code}]`, ...l].join('\n'); };
  function insert() {
    const t = list.filter(a => sel.has(a.id)).map(textOf).filter(Boolean).join('\n');
    if (!t) return;
    onInsert(t); onClose();
  }
  return (
    <Modal title="Ambil data dari pengkajian" wide onClose={onClose}
      footer={tab === 'pick' ? <><button className="btn" onClick={onClose}>Batal</button>
        <button className="btn primary" disabled={!sel.size} onClick={insert}><Plus size={15} /> Sisipkan ke S{sel.size ? ` (${sel.size})` : ''}</button></> : undefined}>
      <nav className="sp-tabs ap-tabs">
        <button className={tab === 'pick' ? 'on' : ''} onClick={() => setTab('pick')}><span className="sp-tic"><ClipboardCheck size={14} /></span>Pilih data ({list.length})</button>
        <button className={tab === 'form' ? 'on' : ''} onClick={() => setTab('form')}><span className="sp-tic"><PencilLine size={14} /></span>Isi / ubah pengkajian</button>
      </nav>
      {tab === 'pick' && (list.length ? <div className="ap">
        <div className="ap-top"><p className="muted small">Pilih form, lalu hapus centang baris yang tidak perlu. Data dari draft ditandai.</p>
          <button type="button" className="link" onClick={() => setSel(sel.size === list.length ? new Set() : new Set(list.map(a => a.id)))}>{sel.size === list.length ? 'Batal pilih semua' : 'Pilih semua'}</button></div>
        {list.map((a, i) => { const on = sel.has(a.id); const f = FORM[a.form_code]; const lines = asmLines(a); const ex = fields[a.id] || new Set();
          return <article key={a.id} className={`ap-c${on ? ' on' : ''}`} style={{ '--i': i }}>
            <button type="button" className="ap-h" role="checkbox" aria-checked={on} onClick={() => tog(a.id)}>
              <span className="sk-box"><Check size={12} /></span>
              <span className="ap-t"><b>{f?.title || a.form_code}</b><small>{a.status === 'draft' ? 'Draft · ' : ''}{a.author_name || ''} · {fmtTime(a.finalized_at || a.updated_at || a.created_at)}</small></span>
              {a.score != null && <span className="ap-sc">{Number(a.score)}<small>{levelLabel(a)}</small></span>}
              {a.status === 'draft' && <span className="ap-dr">Draft</span>}
            </button>
            {lines.length > 0 ? <ul className="ap-l">{lines.map((l, j) => { const off = ex.has(j); return <li key={j}>
              <button type="button" className={`ap-li${off ? ' off' : ''}`} disabled={!on} onClick={() => togLine(a.id, j)} aria-pressed={!off}><span className="ap-dot" />{l}</button></li>; })}</ul>
              : <p className="muted small ap-empty">Form ini belum berisi data.</p>}
          </article>; })}
      </div> : <div className="ap-zero"><ClipboardList size={30} /><b>Belum ada pengkajian tersimpan</b><p className="muted small">Isi form pengkajian (Umum, Nyeri, Risiko jatuh, dll.) lalu simpan — datanya dapat langsung disisipkan ke S.</p>
        <button className="btn primary" onClick={() => setTab('form')}><PencilLine size={15} /> Isi pengkajian</button></div>)}
      {tab === 'form' && <><p className="muted small ap-note">Setelah menyimpan, kembali ke tab “Pilih data” untuk menyisipkan isinya ke S.</p><Assessments {...ctx} /></>}
    </Modal>);
}

/* ===== Riwayat ===== */
function TextHistory({ k, d, notes, hist, onPick, onClose }) {
  const items = [...(k === 'o' ? d.vitals.slice(0, 10).map(v => ({ id: `v${v.id}`, at: v.measured_at, who: v.recorded_by_name, tag: 'TTV', text: vitalText(v) })) : []),
    ...(k === 'o' ? (hist?.results || []).slice(0, 20).map(r => ({ id: `r${r.id}`, at: r.validated_at, who: `${CAT[r.category] || r.category} ${r.number}`, tag: r.encounter_number, text: prevResText(r) })) : []),
    ...(k === 'o' ? (hist?.assessments || []).slice(0, 15).map(a => ({ id: `a${a.id}`, at: a.finalized_at || a.created_at, who: a.author_name, tag: a.encounter_number, text: `${FORM[a.form_code]?.title || a.form_code}: ${a.summary || ''}${a.score != null ? ` (skor ${Number(a.score)})` : ''}` })) : []),
    ...[...d.notes.filter(n => n.status !== 'draft'), ...notes].filter(n => n[k]).slice(0, 30).map(n => ({ id: n.id, at: n.signed_at || n.created_at, who: n.author_name, tag: n.encounter_number || 'Kunjungan ini', text: n[k] }))];
  if (k === 'o') items.sort((x, y) => new Date(y.at || 0) - new Date(x.at || 0));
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
      else await postDiagnosis(id, { code: x.code, display: x.display, rank: 'secondary' });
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
  const { d, hist, onInsert, onClose } = ctx;
  const [tab, setTab] = useState('ttv');
  const prevRes = hist?.results || [], prevAsm = hist?.assessments || [];
  const [picked, setPicked] = useState(new Set());
  const ins = (key, text) => { onInsert(text); setPicked(s => new Set(s).add(key)); };
  const served = d.prescriptions.filter(p => ['verified', 'dispensed'].includes(p.status));
  const cats = [...new Set(d.orders.map(o => o.category))].concat(prevRes.length ? ['_prev'] : []);
  const [cat0, setCat] = useState(null);
  const cat = cats.includes(cat0) ? cat0 : cats[0] || null; // riwayat dimuat belakangan → kategori pertama yang tersedia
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
      {tab === 'pen' && <>{cats.length > 0 && <div className="seg sp-seg">{cats.map(c => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c === '_prev' ? `Kunjungan lalu (${prevRes.length})` : CAT[c] || c}</button>)}</div>}
        {cat === '_prev' ? <div className="sp-list">{prevRes.map(r => <Pick key={r.id} k={r.id} text={`${CAT[r.category] || r.category} ${r.number} (${fmtTime(r.validated_at)}): ${prevResText(r)}`}><b>{r.encounter_number} · {CAT[r.category] || r.category} · {fmtTime(r.validated_at)}</b><span>{prevResText(r)}</span></Pick>)}</div>
        : <div className="sp-list">{d.orders.filter(o => o.category === cat).flatMap(o => (o.items || []).map(it => ({ o, it, t: resultText(o, it) }))).map(({ o, it, t }) => t
          ? <Pick key={it.id} k={it.id} text={`${CAT[o.category] || o.category} ${o.number}: ${t}`}><b>{o.number} · {it.name}</b><span>{t}</span></Pick>
          : <div key={it.id} className="sp-pk wait"><b>{o.number} · {it.name}</b><span className="muted">Belum ada hasil</span></div>)}
          {!cats.length && <p className="muted">Belum ada order penunjang pada kunjungan ini maupun hasil dari kunjungan sebelumnya. Order dibuat dari bagian P.</p>}</div>}</>}
      {tab === 'file' && <Files {...ctx} onInsert={t => ins(`f${Date.now()}`, t)} />}
      {tab === 'asm' && <>
        {prevAsm.length > 0 && <details className="sp-prev"><summary>Pengkajian kunjungan lalu ({prevAsm.length})</summary><div className="sp-list">{prevAsm.map(a => <Pick key={a.id} k={a.id} text={`${FORM[a.form_code]?.title || a.form_code} (${a.encounter_number}, ${fmtTime(a.finalized_at || a.created_at)}): ${a.summary || ''}${a.score != null ? ` (skor ${Number(a.score)})` : ''}`}>
          <b>{FORM[a.form_code]?.title || a.form_code} · {a.encounter_number} · {fmtTime(a.finalized_at || a.created_at)}</b><span>{a.summary}{a.author_name ? ` — ${a.author_name}` : ''}</span></Pick>)}</div></details>}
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
  const { instruction, advice, setAdvice, onClose, initial, d } = ctx;
  const profs = useProfessions();
  const [tab, setTab] = useState(initial || 'rx');
  const [adv, setAdv] = useState(null);
  const commit = () => { if (adv) { const list = adv.filter(a => a.text.trim()).map(a => ({ ...a, text: a.text.trim() })); setAdvice(list, adviceToText(list, profs)); } };
  const close = () => { commit(); onClose(); };
  const rxN = d.prescriptions.filter(x => x.status === 'ordered').length, penN = d.orders.filter(o => ['ordered', 'accepted', 'in_progress'].includes(o.status)).length;
  const advN = (adv || advice || []).filter(a => a.text?.trim()).length || (!advice?.length && instruction ? 1 : 0);
  const TABS = [['rx', 'Resep', Pill, rxN], ['pen', 'Penunjang', FlaskConical, penN], ['darah', 'Darah', Droplet, 0], ['diet', 'Diet', Salad, 0], ['adv', 'Advice PPA', Stethoscope, advN]];
  return (
    <Modal title="Planning — order & advice" wide onClose={close} footer={tab === 'adv' ? <><span className="muted small po-foot-note">Advice tersimpan bersama SOAP saat disimpan/ditandatangani.</span><button className="btn primary" onClick={close}><Check size={15} /> Simpan ke SOAP</button></> : undefined}>
      <nav className="sp-tabs po-tabs" role="tablist">{TABS.map(([k, l, I, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => { if (tab === 'adv') commit(); setTab(k); }}><span className="sp-tic"><I size={14} /></span>{l}{n > 0 && <em className="po-tab-n">{n}</em>}</button>)}</nav>
      {tab === 'rx' && <div className="sp-embed"><Prescriptions {...ctx} /></div>}
      {tab === 'pen' && <div className="sp-embed"><Services {...ctx} /></div>}
      {tab === 'darah' && <div className="sp-embed"><BloodPanel id={ctx.id} toast={ctx.toast} can={ctx.can} go={ctx.go} onInsert={ctx.onInsert} embedded /></div>}
      {tab === 'diet' && <div className="sp-embed"><DietPanel id={ctx.id} toast={ctx.toast} can={ctx.can} onInsert={ctx.onInsert} embedded /></div>}
      {tab === 'adv' && <AdviceComposer value={adv || advice} legacy={!advice?.length ? instruction : ''} onChange={setAdv} Mic={MicBtn} />}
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
