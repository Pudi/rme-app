'use client';
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, Copy, FilePlus2, Flag, History, Plus, Save, Send, ShieldCheck, Siren, Trash2, Archive, Power } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { DcHero, DOMAIN, EVENT, fmt, Empty, Skel } from './common';

/* ---------- Review pascakejadian & jejak audit (FR-017, FR-019) ---------- */
export function ConsentReview() {
  const toast = useToast();
  const canW = useCan('svc.consent.review').write;
  const [tab, setTab] = useState('exc');
  const [st, setSt] = useState('PENDING');
  const [type, setType] = useState('');
  const [rows, setRows] = useState(null);
  const [rv, setRv] = useState(null);
  const load = useCallback(async () => {
    setRows(null);
    try { const x = await api(tab === 'exc' ? `/api/dcms/review?status=${st}` : `/api/dcms/review?view=events&type=${type}`); setRows(x.rows); } catch (e) { toast('Gagal memuat', e.message, 'danger'); setRows([]); }
  }, [tab, st, type, toast]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="dc">
      <DcHero title="Review & Audit" active="svc.consent.review" sub="Review pascakejadian pengecualian gawat darurat dan jejak audit append-only seluruh aktivitas persetujuan.">
        <div className="seg dc-seg dc-hero-seg">{[['exc', 'Pengecualian darurat'], ['ev', 'Jejak audit']].map(([k, l]) => <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      </DcHero>
      <section className="card dc-tbl">
        <div className="dc-filters">{tab === 'exc' ? <div className="seg dc-seg">{[['PENDING', 'Menunggu'], ['APPROVED', 'Disetujui'], ['FLAGGED', 'Ditandai'], ['ALL', 'Semua']].map(([k, l]) => <button key={k} type="button" className={st === k ? 'on' : ''} onClick={() => setSt(k)}>{l}</button>)}</div>
          : <select value={type} onChange={e => setType(e.target.value)} aria-label="Jenis kejadian" className="dc-sel"><option value="">Semua kejadian</option>{Object.entries(EVENT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}</div>
        {!rows ? <Skel n={4} h={60} /> : rows.length === 0 ? <Empty icon={ShieldCheck} title={tab === 'exc' ? 'Tidak ada pengecualian' : 'Belum ada kejadian'} /> : tab === 'exc'
          ? <ul className="dc-rows">{rows.map((x, i) => <li key={x.exception_id} style={{ '--i': i }}><div className={`dc-excr r-${x.review_status.toLowerCase()}`}>
            <span className="dc-row-ic"><Siren size={17} /></span>
            <span className="dc-row-t"><b>{x.full_name} <small>RM {x.mrn || '-'} · {x.encounter_number}</small></b><small>{x.procedure_label || x.template_code} — {x.reason}</small><small>Dasar klinis: {x.clinical_basis}</small>
              <small>{x.authorized_by_name} · {fmt(x.created_at)} · susulan: {x.followup_number ? `${x.followup_number} (${x.followup_status})` : 'belum'}{x.review_note ? ` · catatan review: ${x.review_note}` : ''}</small></span>
            {x.review_status === 'PENDING' && canW ? <button type="button" className="btn sm primary" onClick={() => setRv(x)}>Review</button> : <span className={`dc-pill ${x.review_status === 'APPROVED' ? 'ok' : x.review_status === 'FLAGGED' ? 'bad' : 'warn'}`}>{x.review_status === 'PENDING' ? 'Menunggu' : x.review_status === 'APPROVED' ? 'Disetujui' : 'Ditandai'}</span>}
          </div></li>)}</ul>
          : <ol className="dc-audit">{rows.map((e, i) => <li key={e.event_id} style={{ '--i': i }} className={/FAIL|BLOCK|INTEGRITY|REVOK|WITHDRAW|EMERGENCY_EXC/.test(e.event_type) ? 'bad' : /SIGNED|FINALIZED|SUCCESS|APPROVE/.test(e.event_type) ? 'ok' : ''}>
            <b>{EVENT[e.event_type] || e.event_type}</b><span>{e.consent_number || '—'}{e.mrn ? ` · RM ${e.mrn}` : ''}</span><small>{fmt(e.occurred_at)} · {e.actor_name || e.actor_ref}</small></li>)}</ol>}
      </section>
      {rv && <ReviewModal x={rv} onClose={() => setRv(null)} onDone={() => { setRv(null); load(); }} />}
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
  return (
    <div className="dc">
      <DcHero title="Template & Consent Gate" active="svc.consent.template" sub="Template berversi: draft → diajukan → disahkan (pemisahan tugas). Versi yang disahkan terkunci; perubahan selalu sebagai versi baru. Aturan gate menentukan tindakan yang mewajibkan Persetujuan Tindakan." />
      {!d ? <Skel n={5} h={70} /> : <>
        <p className="nc-callout warn small"><ShieldCheck size={15} /> Isi template v1 adalah <b>baseline</b> dari Blueprint DCMS — wajib divalidasi Komite Medik/Keperawatan, Rekam Medis & Hukum sebelum ditetapkan sebagai kebijakan RS.</p>
        <section className="dc-tpls">{d.templates.map((t, i) => { const D = DOMAIN[t.domain]; const I = D.icon; const cur = t.versions.find(v => v.status === 'APPROVED'); const isOpen = openT === t.template_id; return (
          <article key={t.template_id} className={`dc-tpl t-${D.tone}${isOpen ? ' open' : ''}${t.active ? '' : ' off'}`} style={{ '--i': i }}>
            <button type="button" className="dc-tpl-h" onClick={() => setOpenT(isOpen ? null : t.template_id)} aria-expanded={isOpen}>
              <span className="dc-row-ic"><I size={17} /></span><span className="dc-row-t"><b>{t.template_name}</b><small>{t.template_code} · {D.label} · {t.service_scope.join('/')} · {cur ? `v${cur.version_no} berlaku` : 'belum ada versi berlaku'}{t.active ? '' : ' · nonaktif'}</small></span><ChevronDown size={17} /></button>
            {isOpen && <div className="dc-tpl-b dc-rise">
              <p className="small muted">{t.description}</p>
              {canW && <div className="row"><button type="button" className="btn sm" onClick={() => setEdit({ t, v: null, content: JSON.parse(JSON.stringify((t.versions[0] || {}).content || {})), note: '' })}><FilePlus2 size={14} /> Versi baru dari terakhir</button>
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
      </>}
      {edit && <VersionEditor e={edit} onClose={() => setEdit(null)} onSave={async (content, note) => { if (await act(edit.v ? { action: 'save_draft', template_id: edit.t.template_id, version_id: edit.v.id, content, note } : { action: 'new_version', template_id: edit.t.template_id, content, note }, edit.v ? 'Draft disimpan' : 'Versi draft dibuat')) setEdit(null); }} />}
      {rule && <RuleModal r={rule} d={d} onClose={() => setRule(null)} onSave={async r => { if (await act({ action: 'save_rule', ...r }, 'Aturan disimpan')) setRule(null); }} />}
      {appr && <ApproveModal v={appr} onClose={() => setAppr(null)} onSave={async ref => { if (await act({ action: 'approve', version_id: appr.id, approval_ref: ref }, 'Versi disahkan & berlaku')) setAppr(null); }} />}
    </div>
  );
}
function VersionEditor({ e, onClose, onSave }) {
  const [c, setC] = useState(e.content); const [note, setNote] = useState(e.note);
  const set = (k, v) => setC({ ...c, [k]: v });
  const secs = c.sections || []; const items = c.explain_items || [];
  return (
    <Modal title={`${e.v ? `Ubah draft v${e.v.version_no}` : 'Versi baru'} — ${e.t.template_name}`} wide onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={() => onSave(c, note)}><Save size={15} /> Simpan draft</button></>}>
      <div className="dc-editor">
        <label htmlFor="vi">Pengantar</label><textarea id="vi" rows={3} value={c.intro || ''} onChange={x => set('intro', x.target.value)} />
        <h4>Klausul <button type="button" className="btn sm" onClick={() => set('sections', [...secs, { title: '', body: '' }])}><Plus size={13} /> Klausul</button></h4>
        {secs.map((s, i) => <div key={i} className="dc-ed-row"><input value={s.title} placeholder="Judul" onChange={x => set('sections', secs.map((y, j) => (j === i ? { ...y, title: x.target.value } : y)))} aria-label={`Judul klausul ${i + 1}`} />
          <textarea rows={2} value={s.body} placeholder="Isi" onChange={x => set('sections', secs.map((y, j) => (j === i ? { ...y, body: x.target.value } : y)))} aria-label={`Isi klausul ${i + 1}`} />
          <button type="button" className="btn sm icon" onClick={() => set('sections', secs.filter((_, j) => j !== i))} aria-label="Hapus klausul"><Trash2 size={14} /></button></div>)}
        <h4>Poin penjelasan wajib <button type="button" className="btn sm" onClick={() => set('explain_items', [...items, [`p${items.length + 1}`, '', '']])}><Plus size={13} /> Poin</button></h4>
        {items.map((it, i) => <div key={i} className="dc-ed-row"><input value={it[1]} placeholder="Poin" onChange={x => set('explain_items', items.map((y, j) => (j === i ? [y[0], x.target.value, y[2]] : y)))} aria-label={`Poin ${i + 1}`} />
          <input value={it[2]} placeholder="Petunjuk" onChange={x => set('explain_items', items.map((y, j) => (j === i ? [y[0], y[1], x.target.value] : y)))} aria-label={`Petunjuk poin ${i + 1}`} />
          <button type="button" className="btn sm icon" onClick={() => set('explain_items', items.filter((_, j) => j !== i))} aria-label="Hapus poin"><Trash2 size={14} /></button></div>)}
        <label htmlFor="vs">Pernyataan keputusan</label><textarea id="vs" rows={2} value={c.statement || ''} onChange={x => set('statement', x.target.value)} />
        <label htmlFor="vn">Catatan perubahan</label><input id="vn" value={note} onChange={x => setNote(x.target.value)} placeholder="mis. revisi klausul privasi sesuai rapat Komite 12/2026" />
        <p className="small muted"><Copy size={12} /> Isian formulir & preferensi privasi mengikuti versi sebelumnya.</p>
      </div>
    </Modal>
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
