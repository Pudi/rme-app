'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight, BadgeCheck, Ban, Check, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, ClipboardList, Clock, Copy, ExternalLink, Eye, FilePlus2, FileText, FileX2,
  Filter, Hash, Hourglass, Inbox, KeyRound, Loader2, Lock, PenLine, Printer, RefreshCw, RotateCcw, Search, Send, ShieldCheck, Sparkles, Stethoscope, TriangleAlert, Undo2, UserSearch, Wand2, X,
} from 'lucide-react';
import { api } from '@/lib/client';
import { render } from '@/lib/hdm-render';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { DcHero, fmt, Empty, Skel } from './common';

/* HDM — Dokumen & Surat Pasien (surat keterangan, pengantar, pernyataan) di dalam modul Persetujuan Pasien. Prefix CSS: hd- */
export const CAT = {
  MED: { label: 'Keterangan Medis', short: 'Medis', icon: Stethoscope, tone: 'med' },
  ADM: { label: 'Administratif', short: 'Administrasi', icon: ClipboardList, tone: 'adm' },
  REF: { label: 'Pengantar & Korespondensi', short: 'Pengantar', icon: Send, tone: 'ref' },
  DEC: { label: 'Pernyataan Pasien/Keluarga', short: 'Pernyataan', icon: PenLine, tone: 'dec' },
  CON: { label: 'Persetujuan Klinis (DCMS)', short: 'Consent', icon: ShieldCheck, tone: 'con' },
};
export const ST = {
  DRAFT: ['Draft', 'mute', FileText], SUBMITTED: ['Menunggu tanda tangan', 'warn', Hourglass], NEEDS_CORRECTION: ['Perlu koreksi', 'bad', Undo2], ISSUED: ['Terbit', 'ok', BadgeCheck],
  REVOKED: ['Dicabut', 'bad', Ban], SUPERSEDED: ['Digantikan', 'mute', RotateCcw], CANCELLED: ['Dibatalkan', 'mute', FileX2],
};
const SRC = { patient: 'MPI pasien', clinical: 'RME klinis', admin: 'Episode', vital: 'TTV', default: 'Bawaan', manual: 'Petugas' };
const GROUPS = [['patient', 'Identitas pasien'], ['clinical', 'Data klinis'], ['admin', 'Episode & administrasi'], ['doc', 'Isian surat']];
const SIGNER = { DOCTOR: 'Dokter', OFFICIAL: 'Petugas', ANY: 'Dokter/Bidan', PATIENT: 'Pasien/keluarga + petugas' };
const BASIS = ['Permintaan pasien/keluarga', 'Permintaan tertulis instansi', 'Permintaan penyidik/pengadilan', 'Kepentingan pelayanan/rujukan', 'Kewajiban peraturan perundang-undangan'];
const SVC = { RI: 'Rawat Inap', RJ: 'Rawat Jalan', IGD: 'IGD' };
const EVT = { CREATED: 'Draft dibuat', SAVED: 'Isian disimpan', REFRESHED: 'Disegarkan dari RME', SUBMITTED: 'Diajukan', RETURNED: 'Dikembalikan untuk koreksi', AUTH_FAILED: 'Autentikasi gagal',
  ISSUED: 'Ditandatangani & terbit', REVOKED: 'Dicabut', SUPERSEDED: 'Digantikan', CANCELLED: 'Dibatalkan', DELIVERED: 'Diserahkan', PRINTED: 'Dicetak', PUBLIC_VERIFY: 'Diverifikasi (QR)' };

export const StPill = ({ s }) => { const [l, t, I] = ST[s] || [s, 'mute', FileText]; return <span className={`dc-pill ${t}`}><I size={12} aria-hidden="true" />{l}</span>; };
const empty = v => v == null || v === '' || (Array.isArray(v) && !v.length);

/* ================= Halaman Dokumen & Surat ================= */
export default function DocumentCenter({ initialEncounter = '', initialDoc = '' }) {
  const toast = useToast();
  const canCreate = useCan('svc.consent.docs.create').write;
  const [f, setF] = useState({ scope: '', status: '', cat: '', q: '', page: 1 });
  const [d, setD] = useState(null); const [busy, setBusy] = useState(false);
  const [term, setTerm] = useState(''); const [eps, setEps] = useState(null);
  const [newFor, setNewFor] = useState(initialEncounter || null);
  const [open, setOpen] = useState(initialDoc || null);
  const load = useCallback(async bg => {
    setBusy(true);
    try { setD(await api(`/api/hdm?view=dashboard&${new URLSearchParams(f)}`, 'GET', undefined, { background: !!bg })); } catch (e) { toast('Gagal memuat', e.message, 'danger'); } finally { setBusy(false); }
  }, [f, toast]);
  useEffect(() => { const t = setTimeout(() => load(), f.q ? 300 : 0); return () => clearTimeout(t); }, [load, f.q]);
  useEffect(() => {
    if (term.trim().length < 2) { setEps(null); return; }
    const t = setTimeout(() => api(`/api/hdm?view=episodes&q=${encodeURIComponent(term.trim())}`, 'GET', undefined, { background: true }).then(x => setEps(x.rows)).catch(() => setEps([])), 300);
    return () => clearTimeout(t);
  }, [term]);
  const k = d?.kpi;
  const KPI = k ? [
    ['inbox', 'Menunggu saya', Inbox, k.inbox ? 'warn pulse' : 'mute', () => setF({ ...f, scope: f.scope === 'inbox' ? '' : 'inbox', status: '', page: 1 }), f.scope === 'inbox', k.can_sign],
    ['draft', 'Draft', FileText, 'mute', () => setF({ ...f, status: f.status === 'DRAFT' ? '' : 'DRAFT', scope: '', page: 1 }), f.status === 'DRAFT', true],
    ['correction', 'Perlu koreksi', Undo2, k.correction ? 'bad' : 'mute', () => setF({ ...f, status: f.status === 'NEEDS_CORRECTION' ? '' : 'NEEDS_CORRECTION', scope: '', page: 1 }), f.status === 'NEEDS_CORRECTION', true],
    ['issued30', 'Terbit 30 hari', BadgeCheck, 'ok', () => setF({ ...f, status: f.status === 'ISSUED' ? '' : 'ISSUED', scope: '', page: 1 }), f.status === 'ISSUED', true],
  ].filter(x => x[6]) : [];
  return (
    <div className="dc hd">
      <DcHero title="Dokumen & Surat Pasien" active="svc.consent.docs"
        sub="Surat keterangan, pengantar, dan pernyataan pasien — isian otomatis dari RME, gate validasi, nomor otomatis, tanda tangan elektronik, QR verifikasi."
        right={<button className="btn dc-ghost" onClick={() => load()} disabled={busy} aria-label="Muat ulang"><RefreshCw size={16} className={busy ? 'spin' : ''} /></button>}>
        {canCreate && <div className="dc-find">
          <UserSearch size={18} aria-hidden="true" />
          <input value={term} onChange={e => setTerm(e.target.value)} placeholder="Buat surat: cari nama pasien, No. RM, atau No. episode…" aria-label="Cari episode pasien untuk membuat surat" />
          {eps && <ul className="dc-find-r" role="listbox">{eps.length === 0 ? <li className="muted">Tidak ditemukan</li> : eps.map(e => <li key={e.encounter_id}>
            <button type="button" onClick={() => { setNewFor(e.encounter_id); setTerm(''); setEps(null); }}><b>{e.full_name}</b><small>RM {e.mrn || '-'} · {e.encounter_number} · {e.clinic_name || e.encounter_class}</small><FilePlus2 size={15} /></button></li>)}</ul>}
        </div>}
      </DcHero>
      {!d ? <Skel n={5} h={76} /> : <>
        <section className="dc-kpis hd-kpis">{KPI.map(([key, label, I, tone, on, act], i) => <button key={key} type="button" className={`dc-kpi ${tone}${act ? ' on' : ''}`} style={{ '--i': i }} onClick={on}>
          <span><I size={18} /></span><b>{k[key] ?? 0}</b><small>{label}</small></button>)}
          <div className="dc-kpi mute hd-tat" style={{ '--i': KPI.length }}><span><Clock size={18} /></span><b>{k.tat_min == null ? '—' : k.tat_min < 60 ? `${k.tat_min}′` : `${Math.round(k.tat_min / 6) / 10} j`}</b><small>Rata-rata buat → terbit</small></div>
          {d.top.length > 0 && <div className="dc-kpi mute hd-top" style={{ '--i': KPI.length + 1 }}><small>Terbanyak 30 hari</small>{d.top.slice(0, 3).map(t => <span key={t.name}><i>{t.n}</i>{t.name}</span>)}</div>}
        </section>
        <section className="card dc-tbl">
          <div className="dc-filters">
            <div className="dc-search"><Search size={16} /><input value={f.q} onChange={e => setF({ ...f, q: e.target.value, page: 1 })} placeholder="Cari pasien, RM, nomor, atau jenis surat" aria-label="Cari surat" /></div>
            <div className="seg dc-seg">{[['', 'Semua'], ['mine', 'Saya'], ...Object.entries(CAT).filter(([c]) => c !== 'CON').map(([c, v]) => [`c:${c}`, v.short])].map(([v, l]) => {
              const on = v.startsWith('c:') ? f.cat === v.slice(2) : (v === '' ? !f.scope && !f.cat : f.scope === v);
              return <button key={v || 'all'} type="button" className={on ? 'on' : ''} onClick={() => setF(v.startsWith('c:') ? { ...f, cat: f.cat === v.slice(2) ? '' : v.slice(2), page: 1 } : { ...f, scope: v, cat: v ? f.cat : '', status: v ? f.status : '', page: 1 })}>{l}</button>; })}</div>
            <select value={f.status} onChange={e => setF({ ...f, status: e.target.value, page: 1 })} aria-label="Status"><option value="">Semua status</option>{Object.entries(ST).filter(([s]) => s !== 'CANCELLED').map(([s, [l]]) => <option key={s} value={s}>{l}</option>)}</select>
          </div>
          {d.rows.length === 0 ? <Empty icon={FileText} title={f.scope === 'inbox' ? 'Tidak ada surat menunggu tanda tangan' : 'Belum ada surat'}>{canCreate ? 'Mulai dengan mencari pasien di kolom atas, atau buat dari EHR › Persetujuan.' : 'Ubah filter pencarian.'}</Empty>
            : <ul className="dc-rows">{d.rows.map((r, i) => <DocRow key={r.document_id} r={r} i={i} onOpen={() => setOpen(r.document_id)} showPatient />)}</ul>}
          {(d.page > 1 || d.more) && <div className="kp-pager dc-pager"><button className="btn sm" disabled={d.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })} aria-label="Sebelumnya"><ChevronLeft size={15} /></button>
            <span>Hal. {d.page}</span><button className="btn sm" disabled={!d.more} onClick={() => setF({ ...f, page: f.page + 1 })} aria-label="Berikutnya"><ChevronRight size={15} /></button></div>}
        </section>
      </>}
      {newFor && <NewDoc encounterId={newFor} onClose={() => setNewFor(null)} onCreated={id => { setNewFor(null); setOpen(id); load(true); }} />}
      {open && <DocEditor id={open} onClose={() => { setOpen(null); load(true); }} onOpen={setOpen} />}
    </div>
  );
}

function DocRow({ r, i, onOpen, showPatient }) {
  const C = CAT[r.category] || CAT.ADM; const I = C.icon;
  return (
    <li style={{ '--i': i }}><button type="button" className={`dc-row hd-row t-${C.tone}`} onClick={onOpen}>
      <span className="dc-row-ic"><I size={17} /></span>
      <span className="dc-row-t">{showPatient ? <><b>{r.full_name} <small>RM {r.mrn || '-'}</small></b><small>{r.type_name}</small></> : <b>{r.type_name}</b>}
        <small>{r.doc_number || 'belum bernomor'} · {fmt(r.issued_at || r.updated_at)}{r.signer_name ? ` · ${r.signer_name}` : r.created_by_name ? ` · dibuat ${r.created_by_name}` : ''}</small>
        {r.status === 'NEEDS_CORRECTION' && r.return_reason && <small className="hd-why"><Undo2 size={12} /> {r.return_reason}</small>}</span>
      <span className="dc-row-p"><StPill s={r.status} />{r.masked && <span className="dc-pill mute"><Lock size={11} /> Terbatas</span>}</span>
      <ChevronRight size={16} className="dc-row-go" /></button></li>
  );
}

/* ================= Per episode (EHR / hub persetujuan) ================= */
export function EpisodeDocs({ encounterId }) {
  const canRead = useCan('svc.consent.docs').read;
  const canCreate = useCan('svc.consent.docs.create').write;
  const [d, setD] = useState(null); const [err, setErr] = useState(null);
  const [nw, setNw] = useState(false); const [open, setOpen] = useState(null);
  const load = useCallback(async () => { try { setD(await api(`/api/hdm?view=episode&encounter=${encounterId}`, 'GET', undefined, { background: true })); setErr(null); } catch (e) { setErr(e.message); } }, [encounterId]);
  useEffect(() => { if (canRead) load(); }, [load, canRead]);
  if (!canRead) return null;
  const quick = d ? d.catalog.filter(c => c.recommended && !c.link_target).sort((a, b) => b.used - a.used).slice(0, 4) : [];
  return (
    <section className="hd-ep">
      <h4><FileText size={16} /> Surat & dokumen <small>{d?.documents.length ?? ''}</small>
        {canCreate && <button type="button" className="btn sm primary" onClick={() => setNw(true)}><FilePlus2 size={14} /> Buat surat</button>}</h4>
      {err ? <p className="small muted">{err}</p> : !d ? <Skel n={2} h={52} /> : <>
        {canCreate && quick.length > 0 && <div className="hd-quick" aria-label="Surat yang sering dibuat untuk layanan ini">{quick.map(c => <QuickChip key={c.code} c={c} encounterId={encounterId} onCreated={id => { setOpen(id); load(); }} />)}</div>}
        {d.documents.length === 0 ? <p className="small muted hd-none">Belum ada surat pada episode ini.</p>
          : <ul className="dc-rows">{d.documents.map((r, i) => <DocRow key={r.document_id} r={r} i={i} onOpen={() => setOpen(r.document_id)} />)}</ul>}
      </>}
      {nw && <NewDoc encounterId={encounterId} pre={d} onClose={() => setNw(false)} onCreated={id => { setNw(false); setOpen(id); load(); }} />}
      {open && <DocEditor id={open} onClose={() => { setOpen(null); load(); }} onOpen={setOpen} />}
    </section>
  );
}
function QuickChip({ c, encounterId, onCreated }) {
  const toast = useToast(); const [busy, setBusy] = useState(false);
  const C = CAT[c.category] || CAT.ADM; const I = C.icon;
  const go = async () => { setBusy(true); try { const x = await api('/api/hdm', 'POST', { action: 'create', doc_type: c.code, encounter_id: encounterId, idempotency_key: `${encounterId}-${c.code}-${Date.now()}` }); onCreated(x.document.document_id); } catch (e) { toast('Gagal', e.message, 'warn'); } finally { setBusy(false); } };
  return <button type="button" className={`hd-qc t-${C.tone}`} onClick={go} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <I size={14} />}{c.name.replace(/^Surat (Keterangan|Pernyataan) /, '')}</button>;
}

/* ================= Langkah 1: pilih jenis surat ================= */
function NewDoc({ encounterId, pre, onClose, onCreated }) {
  const toast = useToast();
  const [d, setD] = useState(pre || null); const [qq, setQq] = useState(''); const [cat, setCat] = useState(''); const [busy, setBusy] = useState(null);
  const ref = useRef(null);
  useEffect(() => { if (!pre) api(`/api/hdm?view=episode&encounter=${encounterId}`).then(setD).catch(e => { toast('Gagal memuat episode', e.message, 'warn'); onClose(); }); }, [encounterId, pre]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => ref.current?.focus(), 60); return () => clearTimeout(t); }, []);
  const list = useMemo(() => {
    if (!d) return [];
    const s = qq.trim().toLowerCase();
    return d.catalog.filter(c => (!cat || c.category === cat) && (!s || `${c.name} ${c.description || ''} ${(c.aliases || []).join(' ')}`.toLowerCase().includes(s)))
      .sort((a, b) => (b.recommended - a.recommended) || (b.used - a.used) || (a.sort - b.sort));
  }, [d, qq, cat]);
  const create = async c => {
    setBusy(c.code);
    try { const x = await api('/api/hdm', 'POST', { action: 'create', doc_type: c.code, encounter_id: encounterId, idempotency_key: `${encounterId}-${c.code}-${Date.now()}` }); onCreated(x.document.document_id); }
    catch (e) { toast('Tidak dapat membuat surat', e.message, 'warn'); setBusy(null); }
  };
  const e = d?.encounter;
  return (
    <Modal title="Buat surat pasien" onClose={onClose} wide>
      {!d ? <Skel n={4} h={60} /> : <div className="hd-new">
        <Steps at={1} />
        <div className="hd-pt"><span className="hd-pt-av">{(e.full_name || '?')[0]}</span><div><b>{e.full_name}</b><small>RM {e.mrn || '-'} · {e.age != null ? `${e.age} th · ` : ''}{e.encounter_number} · {SVC[e.service]}{e.unit ? ` · ${e.unit}` : ''}</small></div></div>
        <div className="hd-pick-bar">
          <div className="dc-search"><Search size={16} /><input ref={ref} value={qq} onChange={x => setQq(x.target.value)} placeholder="Ketik: sehat, narkoba, dirawat, istirahat, pengantar…" aria-label="Cari jenis surat"
            onKeyDown={x => { if (x.key === 'Enter' && list[0] && !list[0].link_target) create(list[0]); }} /></div>
          <div className="seg dc-seg">{[['', 'Semua'], ...Object.entries(CAT).map(([c, v]) => [c, v.short])].map(([c, l]) => <button key={c || 'all'} type="button" className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{l}</button>)}</div>
        </div>
        {list.length === 0 ? <Empty icon={Search} title="Jenis surat tidak ditemukan">Coba kata lain, atau minta Rekam Medis menambahkan template lewat menu Template.</Empty>
          : <ul className="hd-types">{list.map((c, i) => { const C = CAT[c.category] || CAT.ADM; const I = C.icon; return (
            <li key={c.code} style={{ '--i': Math.min(i, 12) }}>{c.link_target ? <LinkCard c={c} encounterId={encounterId} d={d} /> :
              <button type="button" className={`hd-type t-${C.tone}`} onClick={() => create(c)} disabled={!!busy}>
                <span className="dc-row-ic">{busy === c.code ? <Loader2 size={17} className="spin" /> : <I size={17} />}</span>
                <span className="hd-type-t"><b>{c.name}</b><small>{c.description}</small>
                  <span className="hd-type-m">{c.recommended && <i className="rec"><Sparkles size={11} /> Disarankan</i>}<i className="auto"><Wand2 size={11} /> {c.auto_count}/{c.field_count} otomatis</i><i>{SIGNER[c.signer_kind] || c.signer_kind}</i>{c.used > 0 && <i>{c.used}× / 90 hr</i>}</span></span>
                <ArrowRight size={16} className="dc-row-go" /></button>}</li>); })}</ul>}
        <p className="small muted hd-foot-note"><Sparkles size={13} /> Tekan <kbd>Enter</kbd> untuk membuat jenis teratas. Persetujuan tindakan klinis tetap dikelola DCMS; SKDP/SPRI tetap di fitur Surat Kontrol — tidak ada formulir ganda.</p>
      </div>}
    </Modal>
  );
}
function LinkCard({ c, encounterId, d }) {
  const dc = c.link_target.startsWith('DCMS');
  const kind = c.link_target === 'SPRI' ? 'spri' : 'kontrol';
  const letters = !dc ? (d.control_letters || []).filter(l => l.kind === kind) : [];
  return (
    <div className="hd-type link t-con">
      <span className="dc-row-ic"><ExternalLink size={17} /></span>
      <span className="hd-type-t"><b>{c.name}</b><small>{dc ? 'Consent klinis dikelola di DCMS agar keputusan, penjelasan, saksi, dan Consent Gate tetap satu sumber.' : 'Dibuat dari EHR (Rencana tindak lanjut) atau Pendaftaran › Surat Kontrol — terhubung V-Claim.'}</small>
        {letters.length > 0 && <span className="hd-type-m">{letters.map(l => <a key={l.letter_id} href={`/cetak/skdp/${l.letter_id}`} target="_blank" rel="noreferrer"><Printer size={11} /> {l.letter_number}</a>)}</span>}</span>
      {dc ? <Link href={`/persetujuan/${encounterId}`} className="btn sm">Buka DCMS <ArrowRight size={13} /></Link> : <span className="dc-pill mute">Fitur Surat Kontrol</span>}
    </div>
  );
}
const Steps = ({ at }) => <ol className="hd-steps" aria-label="Langkah">{['Pilih jenis', 'Lengkapi isian', 'Tinjau & terbitkan'].map((l, i) => <li key={l} className={i + 1 < at ? 'done' : i + 1 === at ? 'on' : ''}><i>{i + 1 < at ? <Check size={12} /> : i + 1}</i>{l}</li>)}</ol>;

/* ================= Langkah 2–3: isian + pratinjau + terbit ================= */
function DocEditor({ id, onClose, onOpen }) {
  const toast = useToast();
  const [d, setD] = useState(null); const [form, setForm] = useState({}); const [dirty, setDirty] = useState({}); const [saving, setSaving] = useState(false);
  const [onlyTodo, setOnlyTodo] = useState(false); const [tab, setTab] = useState('form'); const [modal, setModal] = useState(null);
  const timer = useRef(null);
  const load = useCallback(async () => {
    try { const x = await api(`/api/hdm?view=detail&id=${id}`); setD(x); setForm(x.form || {}); setDirty({}); } catch (e) { toast('Gagal memuat surat', e.message, 'danger'); onClose(); }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const editable = d && ['DRAFT', 'NEEDS_CORRECTION', 'SUBMITTED'].includes(d.document.status) && d.access.can_edit;
  const save = useCallback(async (silent = true) => {
    const keys = Object.keys(dirty); if (!keys.length) return d;
    setSaving(true);
    try { const x = await api('/api/hdm', 'POST', { action: 'save', id, form_data: Object.fromEntries(keys.map(k => [k, form[k]])) }, { background: silent }); setD(x); setDirty({}); return x; }
    catch (e) { toast('Gagal menyimpan', e.message, 'warn'); return null; } finally { setSaving(false); }
  }, [dirty, form, id, d, toast]);
  useEffect(() => { if (!Object.keys(dirty).length) return undefined; clearTimeout(timer.current); timer.current = setTimeout(() => save(true), 1200); return () => clearTimeout(timer.current); }, [dirty, save]);
  const set = (k, v) => { setForm(p => ({ ...p, [k]: v })); setDirty(p => ({ ...p, [k]: 1 })); };
  const act = async (action, extra = {}, msg) => {
    if (Object.keys(dirty).length && !(await save(false))) return null;
    try { const x = await api('/api/hdm', 'POST', { action, id, ...extra }); if (msg) toast(msg, '', 'ok'); if (x?.document) { setD(x); setForm(x.form || {}); setDirty({}); } return x; }
    catch (e) { toast('Belum bisa', e.message, 'warn'); if (e.data?.gate || /checklist/.test(e.message)) load(); return null; }
  };
  if (!d) return <Modal title="Memuat surat…" onClose={onClose} wide footer={false}><Skel n={4} h={70} /></Modal>;
  const doc = d.document; const content = d.content || {}; const C = CAT[doc.category] || CAT.ADM;
  const issued = ['ISSUED', 'REVOKED', 'SUPERSEDED'].includes(doc.status);
  const preview = issued ? d.preview : render(content, form);
  const fields = content.fields || [];
  const todo = fields.filter(x => x.required && empty(form[x.key]));
  const auto = fields.filter(x => d.provenance?.[x.key] && d.provenance[x.key].source !== 'manual' && !empty(form[x.key]));
  const missingDisc = d.type.requires_disclosure && (!form._disclosure?.recipient || !form._disclosure?.basis);
  const gOf = x => (['patient', 'clinical', 'admin'].includes(x.group) ? x.group : 'doc');
  const groups = GROUPS.slice(0, 4).map(([g, l]) => [l, fields.filter(x => gOf(x) === g && (!onlyTodo || empty(form[x.key]) || dirty[x.key]))]).filter(([, l]) => l.length);
  const gateItems = d.gate?.items || [];
  const gateBlock = gateItems.some(g => g.level === 'block' && g.code !== 'REQUIRED' && g.code !== 'DISCLOSURE') || todo.length > 0 || missingDisc;
  const signerOk = !gateItems.some(g => (g.code === 'SIGNER' || g.code === 'SOD') && g.level === 'block');
  const footer = issued ? <>
    <a className="btn" href={`/cetak/surat/${doc.document_id}`} target="_blank" rel="noreferrer"><Printer size={15} /> Cetak</a>
    {doc.status === 'ISSUED' && <button type="button" className="btn" onClick={() => act('deliver', { channel: 'HANDOVER' }, 'Penyerahan dicatat')}><Send size={15} /> Catat diserahkan</button>}
    {doc.status === 'ISSUED' && d.access.can_edit && <button type="button" className="btn" onClick={async () => { const x = await act('reissue', { idempotency_key: `re-${doc.document_id}-${Date.now()}` }, 'Draft terbit ulang dibuat'); if (x?.document) onOpen(x.document.document_id); }}><RotateCcw size={15} /> Terbit ulang</button>}
    {doc.status === 'ISSUED' && d.access.can_revoke && <button type="button" className="btn danger" onClick={() => setModal({ kind: 'revoke' })}><Ban size={15} /> Cabut</button>}
    <button type="button" className="btn" onClick={onClose}>Tutup</button>
  </> : <>
    {saving ? <span className="hd-saving"><Loader2 size={13} className="spin" /> menyimpan…</span> : Object.keys(dirty).length ? <span className="hd-saving">perubahan belum tersimpan</span> : <span className="hd-saving ok"><Check size={13} /> tersimpan</span>}
    {editable && (d.access.is_creator || d.access.can_sign) && <button type="button" className="btn" onClick={() => setModal({ kind: 'cancel' })}><Ban size={15} /> Batalkan</button>}
    {doc.status === 'SUBMITTED' && d.access.can_sign && <button type="button" className="btn" onClick={() => setModal({ kind: 'return' })}><Undo2 size={15} /> Kembalikan</button>}
    {['DRAFT', 'NEEDS_CORRECTION'].includes(doc.status) && d.access.can_edit && <button type="button" className={`btn${d.access.can_sign && signerOk ? '' : ' primary'}`} disabled={gateBlock} onClick={() => act('submit', {}, 'Diajukan ke penandatangan')}><Send size={15} /> Ajukan</button>}
    {d.access.can_sign && <button type="button" className="btn primary" disabled={gateBlock || !signerOk} onClick={() => setModal({ kind: 'sign' })} title={!signerOk ? 'Penandatangan harus sesuai kewenangan' : undefined}><PenLine size={15} /> Tandatangani & terbitkan</button>}
  </>;
  return (
    <Modal wide onClose={onClose} footer={footer} title={<span className="hd-mt"><span className={`hd-mt-ic t-${C.tone}`}><C.icon size={16} /></span><span><b>{doc.type_name}</b><small>{doc.full_name} · RM {doc.mrn || '-'} · {doc.doc_number || 'belum bernomor'}</small></span><StPill s={doc.status} /></span>}>
      <div className="hd-ed">
        {!issued && <Steps at={2 + (todo.length === 0 && !missingDisc ? 1 : 0)} />}
        {doc.status === 'NEEDS_CORRECTION' && doc.return_reason && <p className="nc-callout warn small"><Undo2 size={15} /> Dikembalikan: {doc.return_reason}</p>}
        {doc.status === 'REVOKED' && <p className="nc-callout danger small"><Ban size={15} /> Dicabut: {doc.revoke_reason}</p>}
        {doc.supersedes && !issued && <p className="nc-callout small"><RotateCcw size={15} /> Terbit ulang — surat lama otomatis berstatus “Digantikan” saat surat ini terbit.</p>}
        <div className="seg hd-tabs" role="tablist">{[['form', issued ? 'Ringkasan' : 'Isian'], ['preview', 'Pratinjau surat'], ['log', 'Jejak']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className={`hd-ed-grid tab-${tab}`}>
          <div className="hd-ed-form">
            {issued ? <IssuedInfo d={d} /> : <>
              <div className="hd-sum">
                <span className="hd-sum-b ok"><Wand2 size={14} /> <b>{auto.length}</b> terisi otomatis</span>
                <span className={`hd-sum-b ${todo.length ? 'warn' : 'ok'}`}>{todo.length ? <CircleAlert size={14} /> : <CheckCircle2 size={14} />} <b>{todo.length}</b> wajib belum diisi</span>
                <label className="hd-sum-t"><input type="checkbox" checked={onlyTodo} onChange={e => setOnlyTodo(e.target.checked)} /> Hanya yang kosong</label>
                {editable && <button type="button" className="btn sm" onClick={() => act('refresh', {}, 'Data RME disegarkan')} title="Ambil ulang data otomatis dari RME tanpa menimpa isian manual"><RefreshCw size={13} /> Segarkan dari RME</button>}
              </div>
              {groups.map(([label, list]) => <fieldset key={label} className="hd-fs"><legend>{label}</legend>{list.map(fd => <Field key={fd.key} f={fd} v={form[fd.key]} prov={d.provenance?.[fd.key]} bind={fd.bind ? d.bindings?.[fd.bind] : null} dirty={!!dirty[fd.key]} disabled={!editable} onChange={v => set(fd.key, v)} />)}</fieldset>)}
              {d.type.requires_disclosure && <fieldset className="hd-fs disc"><legend><ShieldCheck size={14} /> Pengungkapan informasi (wajib)</legend>
                <label className="hd-f"><span className="hd-f-l">Penerima informasi<i>*</i></span><input value={form._disclosure?.recipient || ''} disabled={!editable} onChange={e => set('_disclosure', { ...(form._disclosure || {}), recipient: e.target.value })} placeholder="mis. Polsek Sidoarjo Kota / Puskesmas …" /></label>
                <label className="hd-f"><span className="hd-f-l">Dasar pengungkapan<i>*</i></span><select value={form._disclosure?.basis || ''} disabled={!editable} onChange={e => set('_disclosure', { ...(form._disclosure || {}), basis: e.target.value })}><option value="">— pilih —</option>{BASIS.map(b => <option key={b}>{b}</option>)}</select></label>
              </fieldset>}
              {d.gate && <Gate items={gateItems} todo={todo} missingDisc={missingDisc} />}
            </>}
          </div>
          <div className="hd-ed-prev"><Paper p={preview} doc={doc} snap={d.snapshot} /></div>
          <div className="hd-ed-log"><ol className="hd-log">{d.events.map((e, i) => <li key={i}><b>{EVT[e.event_type] || e.event_type}</b><small>{e.actor_name || 'sistem'} · {fmt(e.created_at)}{e.payload?.reason ? ` · ${e.payload.reason}` : ''}{e.payload?.doc_number ? ` · ${e.payload.doc_number}` : ''}</small></li>)}</ol>
            {d.deliveries.length > 0 && <><h5>Penyerahan</h5><ul className="hd-log">{d.deliveries.map((x, i) => <li key={i}><b>{x.channel}</b><small>{x.by_name} · {fmt(x.created_at)}{x.recipient ? ` · ${x.recipient}` : ''}</small></li>)}</ul></>}</div>
        </div>
      </div>
      {modal?.kind === 'sign' && <SignModal d={d} onClose={() => setModal(null)} onSign={async (password, intent) => { const x = await act('sign', { password, intent }, 'Surat terbit'); if (x?.document) { setModal(null); setTab('preview'); } }} />}
      {modal && ['return', 'revoke', 'cancel'].includes(modal.kind) && <ReasonModal kind={modal.kind} onClose={() => setModal(null)} onOk={async reason => {
        const x = await act(modal.kind, { reason }, { return: 'Dikembalikan ke pembuat', revoke: 'Surat dicabut', cancel: 'Draft dibatalkan' }[modal.kind]);
        if (x) { setModal(null); if (modal.kind === 'cancel') onClose(); } }} />}
    </Modal>
  );
}

function Field({ f, v, prov, bind, dirty, disabled, onChange }) {
  const src = prov?.source; const isAuto = src && src !== 'manual' && !dirty;
  const diff = bind && !empty(bind.value) && String(bind.value) !== String(v ?? '') ? bind : null;
  const id = `hdf-${f.key}`;
  const input = f.type === 'textarea' ? <textarea id={id} rows={3} value={v || ''} disabled={disabled} onChange={e => onChange(e.target.value)} />
    : f.type === 'select' ? <select id={id} value={v || ''} disabled={disabled} onChange={e => onChange(e.target.value)}><option value="">— pilih —</option>{(f.options || []).map(o => <option key={o}>{o}</option>)}</select>
      : f.type === 'multi' ? <div className="hd-multi" role="group" aria-labelledby={`${id}-l`}>{(f.options || []).map(o => { const arr = Array.isArray(v) ? v : (v ? String(v).split(', ') : []); const on = arr.includes(o); return <button key={o} type="button" disabled={disabled} className={on ? 'on' : ''} aria-pressed={on} onClick={() => onChange(on ? arr.filter(x => x !== o) : [...arr, o])}>{on && <Check size={12} />}{o}</button>; })}</div>
        : <input id={id} type={f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'} inputMode={f.type === 'number' ? 'decimal' : undefined} value={v ?? ''} disabled={disabled} list={f.suggest ? `${id}-s` : undefined} onChange={e => onChange(e.target.value)} />;
  return (
    <div className={`hd-f${isAuto ? ' auto' : ''}${f.required && empty(v) ? ' need' : ''}${f.type === 'textarea' || f.type === 'multi' ? ' wide' : ''}`}>
      <label className="hd-f-l" id={`${id}-l`} htmlFor={f.type === 'multi' ? undefined : id}>{f.label}{f.required && <i>*</i>}
        {isAuto ? <span className="hd-src" title={prov.at ? `Diambil ${fmt(prov.at)}` : undefined}><Wand2 size={10} /> {SRC[src] || src}</span> : (src === 'manual' || dirty) && <span className="hd-src man"><PenLine size={10} /> diisi</span>}</label>
      {input}
      {f.suggest && <datalist id={`${id}-s`}>{f.suggest.map(s => <option key={s} value={s} />)}</datalist>}
      {diff && !disabled && <button type="button" className="hd-diff" onClick={() => onChange(diff.value)}><RefreshCw size={11} /> Pakai data {SRC[diff.source] || 'RME'}: {String(diff.value).slice(0, 60)}</button>}
    </div>
  );
}

function Gate({ items, todo, missingDisc }) {
  const list = items.map(g => (g.code === 'REQUIRED' ? { ...g, ok: !todo.length, level: todo.length ? 'block' : 'ok', label: todo.length ? `Isian wajib belum lengkap: ${todo.map(x => x.label).join(', ')}` : 'Semua isian wajib terisi' }
    : g.code === 'DISCLOSURE' ? { ...g, ok: !missingDisc, level: missingDisc ? 'block' : 'ok' } : g));
  const bad = list.filter(g => g.level === 'block').length; const warn = list.filter(g => g.level === 'warn').length;
  return (
    <div className={`hd-gate ${bad ? 'bad' : warn ? 'warn' : 'ok'}`}>
      <b>{bad ? <><CircleAlert size={15} /> {bad} syarat belum terpenuhi</> : warn ? <><TriangleAlert size={15} /> Siap — {warn} peringatan</> : <><ShieldCheck size={15} /> Semua syarat terpenuhi</>}</b>
      <ul>{list.map(g => <li key={g.code} className={g.level}>{g.level === 'ok' ? <Check size={13} /> : g.level === 'warn' ? <TriangleAlert size={13} /> : <X size={13} />}{g.label}</li>)}</ul>
    </div>
  );
}

function Paper({ p, doc, snap }) {
  const en = p.locale === 'en-US';
  const wm = doc.status === 'REVOKED' ? 'DICABUT' : doc.status === 'SUPERSEDED' ? 'DIGANTIKAN' : !snap ? 'PRATINJAU' : '';
  return (
    <article className="hd-paper" aria-label="Pratinjau surat">
      {wm && <span className="hd-paper-wm" aria-hidden="true">{wm}</span>}
      <header className="hd-paper-k"><img src="/brand/logo-rsud-128.png" alt="" width={34} height={34} /><div><small>PEMERINTAH KABUPATEN SIDOARJO</small><b>RSUD R.T. NOTOPURO</b><small>Jl. Mojopahit No. 667 Sidoarjo</small></div></header>
      <h3>{p.title}</h3>
      <p className="hd-paper-no">{en ? 'No.' : 'Nomor'}: {doc.doc_number || <i>(otomatis saat terbit)</i>}</p>
      {p.opening && <p>{p.opening}</p>}
      {p.rows.length > 0 && <table><tbody>{p.rows.map(r => <tr key={r.key}><th>{r.label}</th><td>: {r.value || <i className="hd-blank">……………</i>}</td></tr>)}</tbody></table>}
      {p.body.map((t, i) => <p key={i} dangerouslySetInnerHTML={{ __html: esc(t).replace(/……………/g, '<i class="hd-blank">……………</i>') }} />)}
      {p.closing && <p>{p.closing}</p>}
      <footer className="hd-paper-s"><div><small>Sidoarjo, {snap ? new Date(snap.issued_at).toLocaleDateString(en ? 'en-GB' : 'id-ID', { day: '2-digit', month: 'long', year: 'numeric' }) : '……………'}</small><small>{p.signer?.kind === 'PATIENT' ? 'Petugas penerima' : p.signer?.role}</small>
        {snap ? <span className="hd-esig"><BadgeCheck size={14} /> Ditandatangani elektronik</span> : <span className="hd-esig pend">— belum ditandatangani —</span>}<b>{snap?.signer?.name || '……………'}</b></div></footer>
      {p.form_code && <small className="hd-paper-fc">{p.form_code}</small>}
    </article>
  );
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function IssuedInfo({ d }) {
  const toast = useToast(); const s = d.snapshot; const doc = d.document;
  const vurl = typeof window !== 'undefined' && doc.verify_token ? `${window.location.origin}/verifikasi/surat/${doc.verify_token}` : '';
  return (
    <div className="hd-issued">
      <div className={`hd-issued-b ${doc.status === 'ISSUED' ? 'ok' : 'bad'}`}><BadgeCheck size={22} /><div><b>{doc.doc_number}</b><small>{doc.status === 'ISSUED' ? 'Terbit' : ST[doc.status][0]} · {fmt(s?.issued_at || doc.issued_at)}</small></div></div>
      <dl>
        <dt>Penandatangan</dt><dd>{s?.signer?.name || doc.signer_name}<small>{s?.signer?.role} · metode autentikasi ulang kata sandi</small></dd>
        <dt><Hash size={12} /> SHA-256</dt><dd><code>{s?.hash}</code></dd>
        {vurl && <><dt>Verifikasi</dt><dd><button type="button" className="btn sm" onClick={() => { try { navigator.clipboard.writeText(vurl); toast('Tautan verifikasi disalin', '', 'ok'); } catch { /* clipboard tidak tersedia */ } }}><Copy size={13} /> Salin tautan QR</button> <a className="btn sm" href={vurl} target="_blank" rel="noreferrer"><Eye size={13} /> Buka</a></dd></>}
      </dl>
      <p className="small muted">Isi surat terkunci. Koreksi dilakukan dengan <b>Terbit ulang</b> — surat lama otomatis berstatus “Digantikan” dan tetap dapat ditelusuri.</p>
    </div>
  );
}

function SignModal({ d, onClose, onSign }) {
  const [pw, setPw] = useState(''); const [intent, setIntent] = useState(false); const [busy, setBusy] = useState(false);
  const warn = (d.gate?.items || []).filter(g => g.level === 'warn');
  const go = async e => { e?.preventDefault(); setBusy(true); await onSign(pw, intent); setBusy(false); };
  return (
    <Modal title="Tandatangani & terbitkan" onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Batal</button><button type="button" className="btn primary" disabled={!pw || !intent || busy} onClick={go}>{busy ? <Loader2 size={15} className="spin" /> : <PenLine size={15} />} Terbitkan</button></>}>
      <form className="hd-sign" onSubmit={go}>
        {warn.length > 0 && <div className="hd-gate warn"><b><TriangleAlert size={15} /> Perhatikan sebelum terbit</b><ul>{warn.map(g => <li key={g.code} className="warn"><TriangleAlert size={13} />{g.label}</li>)}</ul></div>}
        <label className="hd-intent"><input type="checkbox" checked={intent} onChange={e => setIntent(e.target.checked)} /> <span>Saya menyatakan isi <b>{d.document.type_name}</b> ini benar sesuai rekam medis dan saya bertanggung jawab atas penerbitannya.</span></label>
        <label className="hd-f"><span className="hd-f-l"><KeyRound size={13} /> Kata sandi akun Anda (autentikasi ulang)</span><input type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} autoFocus /></label>
        <p className="small muted">Nomor surat, sidik digital SHA-256, dan QR verifikasi dibuat otomatis saat terbit. Tanda tangan elektronik non-tersertifikasi (UU ITE & PP 71/2019).</p>
      </form>
    </Modal>
  );
}
function ReasonModal({ kind, onClose, onOk }) {
  const [r, setR] = useState(''); const [busy, setBusy] = useState(false);
  const T = { return: ['Kembalikan untuk koreksi', 'Apa yang perlu diperbaiki?', 5], revoke: ['Cabut surat terbit', 'Alasan pencabutan (min. 10 karakter) — tercatat permanen', 10], cancel: ['Batalkan draft', 'Alasan (opsional)', 0] }[kind];
  return (
    <Modal title={T[0]} onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Batal</button><button type="button" className={`btn ${kind === 'return' ? 'primary' : 'danger'}`} disabled={r.trim().length < T[2] || busy} onClick={async () => { setBusy(true); await onOk(r.trim()); setBusy(false); }}>{T[0]}</button></>}>
      <label className="hd-f"><span className="hd-f-l">{T[1]}</span><textarea rows={3} value={r} onChange={e => setR(e.target.value)} autoFocus /></label>
    </Modal>
  );
}
