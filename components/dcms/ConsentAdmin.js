'use client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlignLeft, Archive, ArrowDown, ArrowRight, ArrowUp, BadgeCheck, Ban, CalendarDays, CheckCircle2, ChevronDown, Clock, Copy, Eye, FileCheck2, FilePlus2, FileText, Flag, GitCompareArrows, History, Hourglass, Info, KeyRound, Layers, ListChecks, ListOrdered, Loader2, Lock, MessageSquareText, OctagonX, PenLine, Plus, Power, Quote, RefreshCw, Save, Search, Send, ShieldAlert, ShieldCheck, Siren, SlidersHorizontal, Stamp, StickyNote, Stethoscope, TimerOff, Trash2, TriangleAlert, Undo2, UserRound, X } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { DcHero, DOMAIN, EVENT, fmt, Empty, Skel } from './common';
import { LetterTemplates, LetterImport } from './LetterAdmin';

/* ---------- Review pascakejadian & jejak audit (FR-017, FR-019) ---------- */
const XST = { PENDING: ['Menunggu review', 'warn', Hourglass], APPROVED: ['Sesuai kriteria', 'ok', CheckCircle2], FLAGGED: ['Ditandai', 'bad', Flag] };
// ikon & nada per jenis kejadian audit
const EVI = {
  CREATED: [FilePlus2, 'info'], STEP_SAVED: [Save, 'mute'], DECISION_CAPTURED: [ListChecks, 'info'], AUTH_SUCCESS: [KeyRound, 'ok'], AUTH_FAILED: [KeyRound, 'bad'],
  AUTH_EXPIRED: [TimerOff, 'warn'], OTP_SENT: [Send, 'info'], SIGNED: [PenLine, 'ok'], FINALIZED: [BadgeCheck, 'ok'], WITHDRAWN: [Undo2, 'bad'], REVOKED: [Ban, 'bad'],
  DRAFT_VOIDED: [Trash2, 'mute'], EXPIRED: [TimerOff, 'warn'], INTEGRITY_FAILED: [ShieldAlert, 'bad'], DOCUMENT_ACCESSED: [Eye, 'mute'], GATE_BLOCKED: [OctagonX, 'bad'],
  GATE_WARNED: [TriangleAlert, 'warn'], EMERGENCY_EXCEPTION: [Siren, 'bad'], EMERGENCY_REVIEWED: [ShieldCheck, 'ok'], TEMPLATE_SUBMIT: [Send, 'info'],
  TEMPLATE_APPROVE: [Stamp, 'ok'], TEMPLATE_RETIRE: [Archive, 'mute'], GATE_RULE_SAVED: [SlidersHorizontal, 'info'],
};
const EVG = [['', 'Semua', Layers], ['sign', 'Tanda tangan', PenLine, ['SIGNED', 'FINALIZED', 'AUTH_SUCCESS', 'AUTH_FAILED', 'AUTH_EXPIRED', 'OTP_SENT', 'DECISION_CAPTURED']],
  ['risk', 'Perlu perhatian', ShieldAlert, ['INTEGRITY_FAILED', 'GATE_BLOCKED', 'GATE_WARNED', 'EMERGENCY_EXCEPTION', 'WITHDRAWN', 'REVOKED', 'AUTH_FAILED']],
  ['doc', 'Dokumen', FileText, ['CREATED', 'STEP_SAVED', 'DRAFT_VOIDED', 'DOCUMENT_ACCESSED', 'EXPIRED', 'EMERGENCY_REVIEWED']],
  ['cfg', 'Template & gate', SlidersHorizontal, ['TEMPLATE_SUBMIT', 'TEMPLATE_APPROVE', 'TEMPLATE_RETIRE', 'GATE_RULE_SAVED']]];
const dayKey = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
const dayLabel = k => { const today = dayKey(Date.now()); const y = dayKey(Date.now() - 864e5); return k === today ? 'Hari ini' : k === y ? 'Kemarin' : new Date(`${k}T12:00:00+07:00`).toLocaleDateString('id-ID', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }); };
const hhmm = t => new Date(t).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' });

export function ConsentReview() {
  const toast = useToast();
  const canW = useCan('svc.consent.review').write;
  const [tab, setTab] = useState('exc');
  const [st, setSt] = useState('PENDING');
  const [exc, setExc] = useState(null);
  const [ev, setEv] = useState(null); const [evPage, setEvPage] = useState(1); const [evMore, setEvMore] = useState(false);
  const [grp, setGrp] = useState(''); const [q, setQ] = useState('');
  const [rv, setRv] = useState(null);
  const loadExc = useCallback(async () => { try { setExc((await api('/api/dcms/review?status=ALL', 'GET', undefined, { background: true })).rows); } catch (e) { toast('Gagal memuat', e.message, 'danger'); setExc([]); } }, [toast]);
  const loadEv = useCallback(async (page = 1) => {
    if (page === 1) setEv(null);
    try { const x = await api(`/api/dcms/review?view=events&page=${page}`, 'GET', undefined, { background: true }); setEv(prev => (page === 1 ? x.rows : [...(prev || []), ...x.rows])); setEvMore(x.rows.length >= 50); setEvPage(page); }
    catch (e) { toast('Gagal memuat', e.message, 'danger'); setEv(prev => prev || []); }
  }, [toast]);
  useEffect(() => { loadExc(); }, [loadExc]);
  useEffect(() => { if (tab === 'ev' && !ev) loadEv(1); }, [tab, ev, loadEv]);
  const cnt = useMemo(() => { const c = { ALL: 0, PENDING: 0, APPROVED: 0, FLAGGED: 0 }; (exc || []).forEach(x => { c.ALL += 1; c[x.review_status] = (c[x.review_status] || 0) + 1; }); return c; }, [exc]);
  const excRows = (exc || []).filter(x => st === 'ALL' || x.review_status === st);
  const evRows = useMemo(() => {
    const set = EVG.find(g => g[0] === grp)?.[3]; const t = q.trim().toLowerCase();
    return (ev || []).filter(e => (!set || set.includes(e.event_type)) && (!t || [e.consent_number, e.mrn, e.actor_name, e.actor_ref, EVENT[e.event_type]].some(v => String(v || '').toLowerCase().includes(t))));
  }, [ev, grp, q]);
  const days = useMemo(() => { const m = new Map(); evRows.forEach(e => { const k = dayKey(e.occurred_at); if (!m.has(k)) m.set(k, []); m.get(k).push(e); }); return [...m]; }, [evRows]);
  const TABS = [['exc', 'Pengecualian darurat', Siren, cnt.PENDING], ['ev', 'Jejak audit', History, null]];
  return (
    <div className="dc">
      <DcHero title="Review & Audit" active="svc.consent.review" sub="Review pascakejadian pengecualian gawat darurat dan jejak audit append-only seluruh aktivitas persetujuan.">
        <div className="dc-tabs" role="tablist" aria-label="Bagian review" style={{ '--n': TABS.length, '--x': TABS.findIndex(t => t[0] === tab) }}>
          <span className="dc-tabs-ind" aria-hidden="true" />
          {TABS.map(([k, l, I, n]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            <I size={17} aria-hidden="true" /><span>{l}</span>{n ? <em className="dc-tabs-n">{n}</em> : null}</button>)}
        </div>
      </DcHero>
      {tab === 'exc' ? <section className="card dc-tbl dc-rise" key="exc">
        <div className="dc-chips" role="group" aria-label="Status review">
          {[['PENDING', 'Menunggu', Hourglass, 'warn'], ['APPROVED', 'Sesuai', CheckCircle2, 'ok'], ['FLAGGED', 'Ditandai', Flag, 'bad'], ['ALL', 'Semua', Layers, 'mute']].map(([k, l, I, tone]) =>
            <button key={k} type="button" className={`dc-chip ${tone}${st === k ? ' on' : ''}`} aria-pressed={st === k} onClick={() => setSt(k)}><I size={15} aria-hidden="true" />{l}<b>{cnt[k] || 0}</b></button>)}
        </div>
        {!exc ? <Skel n={3} h={110} /> : excRows.length === 0 ? <Empty icon={ShieldCheck} title={st === 'PENDING' ? 'Semua pengecualian sudah direview' : 'Tidak ada pengecualian'}>Pengecualian gawat darurat dicatat dari tab Persetujuan di EHR pasien.</Empty>
          : <ul className="dc-xcards">{excRows.map((x, i) => { const [lbl, tone, SI] = XST[x.review_status] || XST.PENDING; return (
            <li key={x.exception_id} className={`dc-xcard s-${tone}`} style={{ '--i': i }}>
              <div className="dc-xcard-h">
                <span className="dc-xcard-ic" aria-hidden="true"><Siren size={19} /></span>
                <div className="dc-xcard-t"><b>{x.procedure_label || x.template_code}</b><small>{x.full_name} · RM {x.mrn || '-'} · {x.encounter_number}</small></div>
                <span className={`dc-pill ${tone}`}><SI size={13} aria-hidden="true" />{lbl}</span>
              </div>
              <p className="dc-xcard-r">{x.reason}</p>
              <div className="dc-xcard-basis"><Stethoscope size={15} aria-hidden="true" /><span><small>Dasar klinis</small>{x.clinical_basis}</span></div>
              <div className="dc-xcard-meta">
                <span><UserRound size={14} aria-hidden="true" />{x.authorized_by_name}</span>
                <span><Clock size={14} aria-hidden="true" />{fmt(x.created_at)}</span>
                <span className={x.followup_number ? (x.followup_status === 'ACTIVE' ? 'ok' : 'warn') : 'bad'}><FileCheck2 size={14} aria-hidden="true" />{x.followup_number ? `Susulan ${x.followup_number}` : 'Persetujuan susulan belum ada'}</span>
              </div>
              {x.review_note && <div className={`dc-xcard-note ${tone}`}><MessageSquareText size={15} aria-hidden="true" /><span><small>Catatan review{x.reviewed_by_name ? ` · ${x.reviewed_by_name}` : ''}{x.reviewed_at ? ` · ${fmt(x.reviewed_at)}` : ''}</small>{x.review_note}</span></div>}
              {x.review_status === 'PENDING' && canW && <div className="dc-xcard-a"><button type="button" className="btn primary" onClick={() => setRv(x)}><ShieldCheck size={16} aria-hidden="true" /> Review sekarang</button></div>}
            </li>); })}</ul>}
      </section>
        : <section className="card dc-tbl dc-rise" key="ev">
          <div className="dc-ev-tools">
            <div className="dc-search"><Search size={16} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari no. dokumen, RM, atau petugas" aria-label="Cari jejak audit" /></div>
            <button type="button" className="btn dc-ev-ref" onClick={() => loadEv(1)} aria-label="Muat ulang"><RefreshCw size={16} className={ev ? '' : 'spin'} /></button>
          </div>
          <div className="dc-chips" role="group" aria-label="Kelompok kejadian">{EVG.map(([k, l, I]) => <button key={k || 'all'} type="button" className={`dc-chip${grp === k ? ' on' : ''}`} aria-pressed={grp === k} onClick={() => setGrp(k)}><I size={15} aria-hidden="true" />{l}</button>)}</div>
          {!ev ? <Skel n={5} h={56} /> : evRows.length === 0 ? <Empty icon={History} title="Tidak ada kejadian">Ubah filter atau kata kunci pencarian.</Empty> : <div className="dc-evlog">
            {days.map(([k, list]) => <section key={k}><h5><CalendarDays size={14} aria-hidden="true" />{dayLabel(k)}<small>{list.length} kejadian</small></h5>
              <ol>{list.map((e, i) => { const [I, tone] = EVI[e.event_type] || [Info, 'mute']; return (
                <li key={e.event_id} className={`t-${tone}`} style={{ '--i': i }}>
                  <span className="dc-ev-ic" aria-hidden="true"><I size={16} /></span>
                  <div className="dc-ev-b"><b>{EVENT[e.event_type] || e.event_type}</b>
                    <span className="dc-ev-m">{e.consent_number && <code>{e.consent_number}</code>}{e.mrn && <span>RM {e.mrn}</span>}<span><UserRound size={12} aria-hidden="true" />{e.actor_name || (e.actor_ref === 'system' ? 'Sistem' : e.actor_ref)}</span></span></div>
                  <time dateTime={e.occurred_at}>{hhmm(e.occurred_at)}</time>
                </li>); })}</ol></section>)}
            {evMore && <button type="button" className="btn dc-more" onClick={() => loadEv(evPage + 1)}><ChevronDown size={16} /> Muat kejadian sebelumnya</button>}
            <p className="dc-ev-foot"><Lock size={13} aria-hidden="true" /> Jejak audit bersifat append-only — tidak dapat diubah atau dihapus.</p>
          </div>}
        </section>}
      {rv && <ReviewModal x={rv} onClose={() => setRv(null)} onDone={() => { setRv(null); loadExc(); }} />}
    </div>
  );
}
function ReviewModal({ x, onClose, onDone }) {
  const toast = useToast(); const [st, setSt] = useState(''); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await api('/api/dcms/review', 'POST', { exception_id: x.exception_id, status: st, note }); toast('Review tersimpan', '', 'ok'); onDone(); } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); } };
  return (
    <Modal title="Review pengecualian gawat darurat" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !st || !note.trim()} onClick={save}>Simpan review</button></>}>
      <p><b>{x.full_name}</b> · {x.encounter_number}<br /><small className="muted">{x.procedure_label} — {x.reason}</small></p>
      <div className="dc-choice2 sm">
        <button type="button" className={st === 'APPROVED' ? 'on' : ''} onClick={() => setSt('APPROVED')}><CheckCircle2 size={22} /><b>Sesuai kriteria</b><span>Pengecualian dapat diterima</span></button>
        <button type="button" className={st === 'FLAGGED' ? 'on bad' : ''} onClick={() => setSt('FLAGGED')}><Flag size={22} /><b>Tandai</b><span>Tidak sesuai / perlu tindak lanjut</span></button></div>
      <label htmlFor="rn">Catatan review <em>*</em></label><textarea id="rn" rows={3} value={note} onChange={e => setNote(e.target.value)} />
    </Modal>
  );
}

/* ---------- Template berversi & aturan Consent Gate (FR-002, bab 17) ---------- */
const VSTAT = { DRAFT: ['Draft', 'mute'], REVIEW: ['Diajukan', 'warn'], APPROVED: ['Berlaku', 'ok'], RETIRED: ['Pensiun', 'mute'] };
export function ConsentTemplates() {
  const toast = useToast();
  const canW = useCan('svc.consent.template').write;
  const [d, setD] = useState(null);
  const [openT, setOpenT] = useState(null);
  const [edit, setEdit] = useState(null);
  const [rule, setRule] = useState(null);
  const [appr, setAppr] = useState(null);
  const load = useCallback(async () => { try { setD(await api('/api/dcms/templates')); } catch (e) { toast('Gagal memuat', e.message, 'danger'); } }, [toast]);
  useEffect(() => { load(); }, [load]);
  const act = async (payload, msg) => { try { await api('/api/dcms/templates', 'POST', payload); toast(msg, '', 'ok'); load(); return true; } catch (e) { toast('Gagal', e.message, 'warn'); return false; } };
  const [tab, setTab] = useState('consent');
  useEffect(() => { try { const t = new URLSearchParams(window.location.search).get('tab'); if (['consent', 'letters', 'import'].includes(t)) setTab(t); } catch { /* abaikan */ } }, []);
  const go = t => { setTab(t); try { const u = new URL(window.location.href); u.searchParams.set('tab', t); window.history.replaceState(null, '', u); } catch { /* abaikan */ } };
  return (
    <div className="dc">
      <DcHero title="Template & Consent Gate" active="svc.consent.template" sub="Template berversi: draft → diajukan → disahkan (pemisahan tugas). Versi yang disahkan terkunci; perubahan selalu sebagai versi baru. Consent klinis, surat keterangan, dan impor formulir dikelola di satu tempat.">
        <div className="seg hd-adm-tabs" role="tablist">{[['consent', 'Consent & Gate', ShieldCheck], ['letters', 'Template Surat', FileText], ['import', 'Impor PDF/ZIP', FilePlus2]].map(([k, l, I]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => go(k)}><I size={14} /> {l}</button>)}</div>
      </DcHero>
      {tab === 'letters' && <LetterTemplates />}
      {tab === 'import' && <LetterImport onDone={() => go('letters')} />}
      {tab === 'consent' && (!d ? <Skel n={5} h={70} /> : <>
        <p className="nc-callout warn small"><ShieldCheck size={15} /> Isi template v1 adalah <b>baseline</b> dari Blueprint DCMS — wajib divalidasi Komite Medik/Keperawatan, Rekam Medis & Hukum sebelum ditetapkan sebagai kebijakan RS.</p>
        <section className="dc-tpls">{d.templates.map((t, i) => { const D = DOMAIN[t.domain]; const I = D.icon; const cur = t.versions.find(v => v.status === 'APPROVED'); const isOpen = openT === t.template_id; return (
          <article key={t.template_id} className={`dc-tpl t-${D.tone}${isOpen ? ' open' : ''}${t.active ? '' : ' off'}`} style={{ '--i': i }}>
            <button type="button" className="dc-tpl-h" onClick={() => setOpenT(isOpen ? null : t.template_id)} aria-expanded={isOpen}>
              <span className="dc-row-ic"><I size={17} /></span><span className="dc-row-t"><b>{t.template_name}</b><small>{t.template_code} · {D.label} · {t.service_scope.join('/')} · {cur ? `v${cur.version_no} berlaku` : 'belum ada versi berlaku'}{t.active ? '' : ' · nonaktif'}</small></span><ChevronDown size={17} /></button>
            {isOpen && <div className="dc-tpl-b dc-rise">
              <p className="small muted">{t.description}</p>
              {canW && <div className="row"><button type="button" className="btn sm" onClick={() => setEdit({ t, v: null, base: cur || t.versions.find(v => v.status !== 'RETIRED') || t.versions[0], content: JSON.parse(JSON.stringify((cur || t.versions.find(v => v.status !== 'RETIRED') || t.versions[0] || {}).content || {})), note: '' })}><FilePlus2 size={14} /> Versi baru dari v{(cur || t.versions.find(v => v.status !== 'RETIRED') || t.versions[0] || {}).version_no || 0}</button>
                <button type="button" className="btn sm" onClick={() => act({ action: 'toggle_template', template_id: t.template_id }, t.active ? 'Template dinonaktifkan' : 'Template diaktifkan')}><Power size={14} /> {t.active ? 'Nonaktifkan' : 'Aktifkan'}</button></div>}
              <ol className="dc-vers">{t.versions.map(v => { const [lbl, tone] = VSTAT[v.status]; return <li key={v.id} className={`s-${tone}`}>
                <b>v{v.version_no}</b><span className={`dc-pill ${tone}`}>{lbl}</span><small>{v.note || ''}</small><small>dibuat {v.created_by || 'sistem'} {fmt(v.created_at)}{v.approved_by ? ` · disahkan ${v.approved_by} ${fmt(v.approved_at)}` : ''} · dipakai {v.used} dokumen · hash {v.content_hash.slice(0, 10)}…</small>
                {canW && <span className="dc-vers-a">
                  {v.status === 'DRAFT' && <><button type="button" className="btn sm" onClick={() => setEdit({ t, v, content: JSON.parse(JSON.stringify(v.content)), note: v.note || '' })}>Ubah</button><button type="button" className="btn sm" onClick={() => act({ action: 'submit', version_id: v.id }, 'Diajukan untuk pengesahan')}><Send size={13} /> Ajukan</button></>}
                  {v.status === 'REVIEW' && <button type="button" className="btn sm primary" onClick={() => setAppr(v)}><CheckCircle2 size={13} /> Sahkan</button>}
                  {['DRAFT', 'REVIEW'].includes(v.status) && <button type="button" className="btn sm" onClick={() => act({ action: 'retire', version_id: v.id }, 'Versi dipensiunkan')}><Archive size={13} /></button>}
                </span>}</li>; })}</ol>
            </div>}
          </article>); })}</section>
        <section className="card dc-rules"><h4><ShieldCheck size={17} /> Aturan Consent Gate {canW && <button type="button" className="btn sm" onClick={() => setRule({ match_type: 'SERVICE_CATEGORY', match_value: '', template_code: 'SC-TINDAKAN', mode: 'WARN', note: '', active: true })}><Plus size={14} /> Aturan</button>}</h4>
          <p className="small muted">WARN: tindakan tetap dapat dilanjutkan tetapi tercatat sebagai pelanggaran gate. BLOCK: hard stop sampai Persetujuan Tindakan valid atau ada pengecualian gawat darurat. Tetapkan BLOCK setelah disahkan Komite Medik.</p>
          {d.rules.length === 0 ? <Empty title="Belum ada aturan" /> : <ul className="dc-rows">{d.rules.map(r => <li key={r.rule_id}><button type="button" className={`dc-rule${r.active ? '' : ' off'}`} onClick={() => canW && setRule({ ...r })} disabled={!canW}>
            <span className={`dc-pill ${r.mode === 'BLOCK' ? 'bad' : 'warn'}`}>{r.mode}</span><b>{r.match_type === 'SERVICE_CATEGORY' ? 'Kategori' : 'Kode layanan'} {r.match_value}</b><span>→ {r.template_code}</span><small>{r.note || ''}{r.active ? '' : ' · nonaktif'}</small></button></li>)}</ul>}
        </section>
      </>)}
      {edit && <VersionEditor e={edit} onClose={() => setEdit(null)} onSave={async (content, note) => { if (await act(edit.v ? { action: 'save_draft', template_id: edit.t.template_id, version_id: edit.v.id, content, note } : { action: 'new_version', template_id: edit.t.template_id, content, note }, edit.v ? 'Draft disimpan' : 'Versi draft dibuat')) setEdit(null); }} />}
      {rule && <RuleModal r={rule} d={d} onClose={() => setRule(null)} onSave={async r => { if (await act({ action: 'save_rule', ...r }, 'Aturan disimpan')) setRule(null); }} />}
      {appr && <ApproveModal v={appr} onClose={() => setAppr(null)} onSave={async ref => { if (await act({ action: 'approve', version_id: appr.id, approval_ref: ref }, 'Versi disahkan & berlaku')) setAppr(null); }} />}
    </div>
  );
}
/* Editor versi template: layar penuh, pratinjau langsung, penanda perubahan terhadap versi dasar */
function AutoText({ value, onChange, minRows = 2, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => { const t = ref.current; if (!t) return; t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; }, [value]);
  return <textarea ref={ref} rows={minRows} value={value} onChange={onChange} {...rest} />;
}
const diffOf = (base, cur, key) => { const b = base || []; const c = cur || []; let added = 0, changed = 0;
  c.forEach((x, i) => { if (i >= b.length) added += 1; else if (JSON.stringify(x) !== JSON.stringify(b[i])) changed += 1; });
  return { added, changed, removed: Math.max(0, b.length - c.length), key }; };
function VersionEditor({ e, onClose, onSave }) {
  const D = DOMAIN[e.t.domain]; const I = D.icon;
  const base = e.content; const baseV = e.v || e.base;
  const nextNo = e.v ? e.v.version_no : Math.max(0, ...e.t.versions.map(v => v.version_no)) + 1;
  const [c, setC] = useState(() => JSON.parse(JSON.stringify(base)));
  const [note, setNote] = useState(e.note); const [view, setView] = useState('edit'); const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(null);
  const bodyRef = useRef(null);
  const set = (k, v) => setC(x => ({ ...x, [k]: v }));
  const secs = c.sections || []; const items = c.explain_items || [];
  const dS = diffOf(base.sections, secs); const dI = diffOf(base.explain_items, items);
  const textChanged = ['intro', 'statement'].filter(k => (c[k] || '') !== (base[k] || '')).length;
  const total = dS.added + dS.changed + dS.removed + dI.added + dI.changed + dI.removed + textChanged;
  const dirty = total > 0 || note !== e.note;
  const close = useCallback(() => { if (!dirty || window.confirm('Perubahan belum disimpan. Tutup editor?')) onClose(); }, [dirty, onClose]);
  useEffect(() => { const k = ev => ev.key === 'Escape' && close(); window.addEventListener('keydown', k); document.body.classList.add('dc-lock'); return () => { window.removeEventListener('keydown', k); document.body.classList.remove('dc-lock'); }; }, [close]);
  const stat = (baseArr, x, i) => (!baseArr || i >= baseArr.length ? 'new' : JSON.stringify(x) !== JSON.stringify(baseArr[i]) ? 'chg' : '');
  const move = (k, arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return; const n = [...arr]; [n[i], n[j]] = [n[j], n[i]]; set(k, n); setFlash(`${k}-${j}`); setTimeout(() => setFlash(null), 600); };
  const add = (k, arr, v) => { set(k, [...arr, v]); setFlash(`${k}-${arr.length}`); setTimeout(() => { bodyRef.current?.querySelector(`[data-k="${k}-${arr.length}"] input`)?.focus(); }, 60); setTimeout(() => setFlash(null), 900); };
  const jump = id => bodyRef.current?.querySelector(`#${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const save = async () => { setBusy(true); try { await onSave(c, note); } finally { setBusy(false); } };
  const noteReq = !e.v && !note.trim();
  return (
    <div className="dc-wz-bg" onMouseDown={ev => ev.target === ev.currentTarget && close()}>
      <div className={`dc-wz dc-ve t-${D.tone}`} role="dialog" aria-modal="true" aria-label={`Editor versi ${e.t.template_name}`}>
        <header className="dc-wz-h">
          <span className="dc-wz-ic" aria-hidden="true"><I size={20} /></span>
          <div className="dc-wz-t"><small>{D.label} · {e.t.template_code}</small><h3>{e.t.template_name}</h3>
            <span className="dc-ve-ver"><em>{baseV ? `v${baseV.version_no}` : 'kosong'}</em><ArrowRight size={13} aria-hidden="true" /><em className="new">v{nextNo} {e.v ? 'draft' : 'baru'}</em></span></div>
          <button type="button" className="dc-x" onClick={close} aria-label="Tutup"><X size={18} /></button>
        </header>
        <div className="dc-ve-bar">
          <nav className="dc-ve-nav" aria-label="Bagian template">
            <button type="button" onClick={() => jump('ve-intro')}><AlignLeft size={14} aria-hidden="true" />Pengantar</button>
            <button type="button" onClick={() => jump('ve-sec')}><ListOrdered size={14} aria-hidden="true" />Klausul <b>{secs.length}</b></button>
            <button type="button" onClick={() => jump('ve-exp')}><ListChecks size={14} aria-hidden="true" />Poin <b>{items.length}</b></button>
            <button type="button" onClick={() => jump('ve-stm')}><Quote size={14} aria-hidden="true" />Pernyataan</button>
          </nav>
          <div className="seg dc-ve-mode" role="tablist" aria-label="Tampilan">{[['edit', 'Edit', PenLine], ['preview', 'Pratinjau', Eye]].map(([k, l, Ic]) => <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}><Ic size={14} aria-hidden="true" /> {l}</button>)}</div>
        </div>
        <div className={`dc-ve-diff${total ? ' on' : ''}`} aria-live="polite">
          <GitCompareArrows size={15} aria-hidden="true" />
          {total ? <>{dS.added + dI.added > 0 && <span className="ok">+{dS.added + dI.added} baru</span>}{dS.changed + dI.changed + textChanged > 0 && <span className="warn">{dS.changed + dI.changed + textChanged} diubah</span>}{dS.removed + dI.removed > 0 && <span className="bad">−{dS.removed + dI.removed} dihapus</span>}<small>dibanding {baseV ? `v${baseV.version_no}` : 'awal'}</small></>
            : <small>Belum ada perubahan dari {baseV ? `v${baseV.version_no}` : 'awal'} — ubah isi di bawah.</small>}
        </div>
        <div className={`dc-ve-body v-${view}`} ref={bodyRef}>
          <div className="dc-ve-edit">
            <section id="ve-intro" className="dc-ve-sec"><h4><span><AlignLeft size={16} aria-hidden="true" /></span>Pengantar{(c.intro || '') !== (base.intro || '') && <i className="dc-ve-tag chg">diubah</i>}</h4>
              <AutoText value={c.intro || ''} onChange={x => set('intro', x.target.value)} aria-label="Pengantar" placeholder="Kalimat pembuka dokumen…" /></section>
            <section id="ve-sec" className="dc-ve-sec"><h4><span><ListOrdered size={16} aria-hidden="true" /></span>Klausul<small>{secs.length} klausul</small></h4>
              <ol className="dc-ve-list">{secs.map((x, i) => { const s2 = stat(base.sections, x, i); return (
                <li key={i} data-k={`sections-${i}`} className={`dc-ve-card${s2 ? ` ${s2}` : ''}${flash === `sections-${i}` ? ' flash' : ''}`}>
                  <div className="dc-ve-card-h"><span className="dc-acc-n">{i + 1}</span>
                    <input value={x.title} placeholder="Judul klausul" onChange={v => set('sections', secs.map((y, j) => (j === i ? { ...y, title: v.target.value } : y)))} aria-label={`Judul klausul ${i + 1}`} />
                    {s2 && <i className={`dc-ve-tag ${s2}`}>{s2 === 'new' ? 'baru' : 'diubah'}</i>}
                    <span className="dc-ve-tools">
                      <button type="button" className="btn sm icon" disabled={i === 0} onClick={() => move('sections', secs, i, -1)} aria-label="Naikkan"><ArrowUp size={14} /></button>
                      <button type="button" className="btn sm icon" disabled={i === secs.length - 1} onClick={() => move('sections', secs, i, 1)} aria-label="Turunkan"><ArrowDown size={14} /></button>
                      <button type="button" className="btn sm icon dc-ghost-d" onClick={() => set('sections', secs.filter((_, j) => j !== i))} aria-label={`Hapus klausul ${i + 1}`}><Trash2 size={14} /></button></span></div>
                  <AutoText value={x.body} placeholder="Isi klausul…" onChange={v => set('sections', secs.map((y, j) => (j === i ? { ...y, body: v.target.value } : y)))} aria-label={`Isi klausul ${i + 1}`} />
                </li>); })}</ol>
              <button type="button" className="dc-ve-add" onClick={() => add('sections', secs, { title: '', body: '' })}><Plus size={16} aria-hidden="true" /> Tambah klausul</button></section>
            <section id="ve-exp" className="dc-ve-sec"><h4><span><ListChecks size={16} aria-hidden="true" /></span>Poin penjelasan wajib<small>dicentang petugas saat menjelaskan</small></h4>
              <ol className="dc-ve-list">{items.map((it, i) => { const s2 = stat(base.explain_items, it, i); return (
                <li key={i} data-k={`explain_items-${i}`} className={`dc-ve-card pt${s2 ? ` ${s2}` : ''}${flash === `explain_items-${i}` ? ' flash' : ''}`}>
                  <div className="dc-ve-card-h"><span className="dc-ve-chk" aria-hidden="true"><CheckCircle2 size={16} /></span>
                    <input value={it[1]} placeholder="Poin yang wajib dijelaskan" onChange={v => set('explain_items', items.map((y, j) => (j === i ? [y[0], v.target.value, y[2]] : y)))} aria-label={`Poin ${i + 1}`} />
                    {s2 && <i className={`dc-ve-tag ${s2}`}>{s2 === 'new' ? 'baru' : 'diubah'}</i>}
                    <span className="dc-ve-tools">
                      <button type="button" className="btn sm icon" disabled={i === 0} onClick={() => move('explain_items', items, i, -1)} aria-label="Naikkan"><ArrowUp size={14} /></button>
                      <button type="button" className="btn sm icon" disabled={i === items.length - 1} onClick={() => move('explain_items', items, i, 1)} aria-label="Turunkan"><ArrowDown size={14} /></button>
                      <button type="button" className="btn sm icon dc-ghost-d" onClick={() => set('explain_items', items.filter((_, j) => j !== i))} aria-label={`Hapus poin ${i + 1}`}><Trash2 size={14} /></button></span></div>
                  <input className="dc-ve-hint" value={it[2] || ''} placeholder="Petunjuk untuk petugas (opsional)" onChange={v => set('explain_items', items.map((y, j) => (j === i ? [y[0], y[1], v.target.value] : y)))} aria-label={`Petunjuk poin ${i + 1}`} />
                </li>); })}</ol>
              <button type="button" className="dc-ve-add" onClick={() => add('explain_items', items, [`p${Date.now().toString(36)}`, '', ''])}><Plus size={16} aria-hidden="true" /> Tambah poin</button></section>
            <section id="ve-stm" className="dc-ve-sec"><h4><span><Quote size={16} aria-hidden="true" /></span>Pernyataan keputusan{(c.statement || '') !== (base.statement || '') && <i className="dc-ve-tag chg">diubah</i>}</h4>
              <AutoText value={c.statement || ''} onChange={x => set('statement', x.target.value)} aria-label="Pernyataan keputusan" placeholder="Kalimat yang dinyatakan pasien/wakil…" />
              <p className="dc-ve-info"><Copy size={13} aria-hidden="true" /> Isian formulir & preferensi privasi mengikuti versi sebelumnya.</p></section>
          </div>
          <aside className="dc-ve-prev" aria-label="Pratinjau dokumen">
            <div className="dc-ve-paper">
              <small className="dc-ve-wm">PRATINJAU · v{nextNo}</small>
              <h5>{e.t.template_name}</h5>
              {c.intro && <p>{c.intro}</p>}
              {secs.map((x, i) => <div key={i} className={stat(base.sections, x, i) ? 'hl' : ''}><b>{i + 1}. {x.title || <em>(tanpa judul)</em>}</b><p>{x.body}</p></div>)}
              {items.length > 0 && <><b>Penjelasan yang diberikan</b><ul>{items.map((it, i) => <li key={i} className={stat(base.explain_items, it, i) ? 'hl' : ''}>☐ {it[1] || <em>(kosong)</em>}</li>)}</ul></>}
              {c.statement && <p className="dc-ve-stm">{c.statement}</p>}
            </div>
          </aside>
        </div>
        <footer className="dc-ve-foot">
          <div className={`dc-ve-note${noteReq ? ' req' : ''}`}><StickyNote size={16} aria-hidden="true" />
            <input value={note} onChange={x => setNote(x.target.value)} placeholder="Catatan perubahan, mis. revisi klausul privasi sesuai rapat Komite 12/2026" aria-label="Catatan perubahan" /></div>
          <div className="dc-ve-act"><button type="button" className="btn" onClick={close}>Batal</button>
            <button type="button" className="btn primary dc-next" disabled={busy || noteReq || (!e.v && total === 0)} onClick={save} title={!e.v && total === 0 ? 'Belum ada perubahan' : noteReq ? 'Isi catatan perubahan' : undefined}>
              {busy ? <Loader2 size={16} className="spin" /> : <Save size={16} />} {e.v ? 'Simpan draft' : `Buat draft v${nextNo}`}</button></div>
        </footer>
      </div>
    </div>
  );
}
function RuleModal({ r: r0, d, onClose, onSave }) {
  const [r, setR] = useState(r0);
  const sc = d.templates.filter(t => t.domain === 'SPECIAL');
  return (
    <Modal title={r.rule_id ? 'Ubah aturan gate' : 'Aturan gate baru'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={!r.match_value} onClick={() => onSave(r)}>Simpan</button></>}>
      <div className="dc-grid2">
        <div><label htmlFor="mt">Jenis</label><select id="mt" value={r.match_type} disabled={!!r.rule_id} onChange={e => setR({ ...r, match_type: e.target.value })}><option value="SERVICE_CATEGORY">Kategori penunjang</option><option value="SERVICE_CODE">Kode layanan</option></select></div>
        <div><label htmlFor="mv">Nilai</label>{r.match_type === 'SERVICE_CATEGORY' ? <select id="mv" value={r.match_value} disabled={!!r.rule_id} onChange={e => setR({ ...r, match_value: e.target.value })}><option value="">Pilih…</option>{d.categories.map(c => <option key={c.category}>{c.category}</option>)}</select>
          : <input id="mv" value={r.match_value} disabled={!!r.rule_id} onChange={e => setR({ ...r, match_value: e.target.value })} />}</div>
        <div><label htmlFor="tc">Template</label><select id="tc" value={r.template_code} disabled={!!r.rule_id} onChange={e => setR({ ...r, template_code: e.target.value })}>{sc.map(t => <option key={t.template_code} value={t.template_code}>{t.template_name}</option>)}</select></div>
        <div><label>Mode</label><div className="seg dc-seg">{['WARN', 'BLOCK'].map(m => <button key={m} type="button" className={r.mode === m ? 'on' : ''} onClick={() => setR({ ...r, mode: m })}>{m === 'WARN' ? 'Peringatan' : 'Blokir'}</button>)}</div></div>
      </div>
      <label htmlFor="rn2">Catatan / dasar</label><input id="rn2" value={r.note || ''} onChange={e => setR({ ...r, note: e.target.value })} />
      {r.rule_id && <label className="dc-check sm"><input type="checkbox" checked={r.active} onChange={e => setR({ ...r, active: e.target.checked })} /><span>Aktif</span></label>}
    </Modal>
  );
}
function ApproveModal({ v, onClose, onSave }) {
  const [ref, setRef] = useState('');
  return (
    <Modal title={`Sahkan v${v.version_no}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={!ref.trim()} onClick={() => onSave(ref)}><CheckCircle2 size={15} /> Sahkan & berlakukan</button></>}>
      <p className="small">Versi berlaku sebelumnya otomatis dipensiunkan. Dokumen yang sudah ditandatangani tetap terikat ke versi lamanya.</p>
      <label htmlFor="ar">Nomor/dasar pengesahan <em>*</em></label><input id="ar" value={ref} onChange={e => setRef(e.target.value)} placeholder="mis. SK Direktur No. …/2026 atau notulen Komite Medik" />
      <p className="small muted"><History size={12} /> Penyusun versi tidak dapat mengesahkan versinya sendiri.</p>
    </Modal>
  );
}
