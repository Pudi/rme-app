'use client';
import { useCallback, useEffect, useState } from 'react';
import { GitCompareArrows } from 'lucide-react';
import { api, fmtDate } from '@/lib/client';
import { useToast } from '../ui';
import { ACT_LABEL, Code, EXPECT_LABEL, KIND, KindPill, PRIORITY, Panel, RevisionDiff, StatusBadge, Stepper, TYPE_LABEL, Timeline, WorkflowActions } from './common';

const DIFF_FIELDS = {
  SDKI: [['name', 'Nama'], ['diagnosis_type', 'Jenis'], ['definition', 'Definisi'], ['etiologies', 'Penyebab'], ['symptoms', 'Gejala & tanda'], ['risk_factors', 'Faktor risiko'], ['conditions', 'Kondisi klinis'], ['aliases', 'Sinonim'], ['notes', 'Keterangan']],
  SLKI: [['name', 'Nama'], ['expectation', 'Ekspektasi'], ['definition', 'Definisi'], ['indicators', 'Indikator'], ['aliases', 'Sinonim'], ['notes', 'Keterangan']],
  SIKI: [['name', 'Nama'], ['definition', 'Definisi'], ['activities', 'Aktivitas'], ['aliases', 'Sinonim'], ['notes', 'Keterangan']],
};

export default function TermDetail({ kind, id, meta, onClose, onEdit, onChanged }) {
  const toast = useToast();
  const [t, setT] = useState(null);
  const load = useCallback(() => api(`/api/nursing/terms/${kind}/${id}`).then(setT).catch(e => { toast('Gagal memuat', e.message, 'danger'); onClose(); }), [kind, id, toast, onClose]);
  useEffect(() => { load(); }, [load]);

  if (!t) return <Panel title="Memuat…" onClose={onClose}><p className="muted">Memuat…</p></Panel>;
  const sym = (lv, dt) => t.symptoms?.filter(s => s.level === lv && s.data_type === dt) || [];
  return (
    <Panel wide onClose={onClose}
      title={<span className="nc-detail-title"><Code kind={kind}>{t.code}</Code> {t.name}</span>}
      sub={<><KindPill kind={kind}>{KIND[kind].long}</KindPill> <StatusBadge status={t.status} /> <span>{t.version_label} · revisi {t.revision_no}</span></>}
      footer={meta.can.editor ? <WorkflowActions item={t} endpoint={`/api/nursing/terms/${kind}/${t.id}`} can={meta.can} userId={meta.user_id} authorCan={meta.can.author}
        onEdit={() => onEdit(t)} onDone={(a, r) => { if (a === 'delete') { onChanged(); onClose(); } else if (a === 'revise') onChanged(r.id); else { load(); onChanged(); } }} /> : null}>
      {meta.can.editor && <Stepper status={t.status} />}
      {t.status === 'draft' && t.review_note && <div className="nc-callout warn"><b>Catatan reviewer:</b> {t.review_note}</div>}
      {t.status === 'deprecated' && <div className="nc-callout"><b>Tidak berlaku.</b> {t.deprecated_reason}</div>}
      <RevisionDiff cur={t} prev={t.previous} fields={DIFF_FIELDS[kind]} />

      <dl className="nc-facts">
        {kind === 'SDKI' && <><dt>Jenis</dt><dd>{TYPE_LABEL[t.diagnosis_type]}</dd><dt>Kategori</dt><dd>{t.category_name || '—'}{t.subcategory_name ? ` › ${t.subcategory_name}` : ''}</dd></>}
        {kind === 'SLKI' && <><dt>Ekspektasi</dt><dd><span className={`nc-expect e-${t.expectation}`}>{EXPECT_LABEL[t.expectation]}</span></dd></>}
        <dt>Sumber</dt><dd>{t.source_title ? `${t.source_title}${t.source_edition ? `, edisi ${t.source_edition}` : ''}` : <span className="muted">belum diisi</span>}</dd>
        {t.effective_date && <><dt>Berlaku</dt><dd>{fmtDate(t.effective_date)}</dd></>}
        {t.aliases?.length > 0 && <><dt>Sinonim</dt><dd>{t.aliases.map(a => <span key={a} className="nc-alias">{a}</span>)}</dd></>}
      </dl>

      <section className="nc-sec"><h4>Definisi</h4><p className="nc-def">{t.definition || <span className="muted">Belum diisi.</span>}</p></section>

      {kind === 'SDKI' && t.diagnosis_type !== 'risiko' && <section className="nc-sec"><h4>Penyebab</h4>
        {groupList(t.etiologies, 'etiology_group')}</section>}
      {kind === 'SDKI' && t.diagnosis_type === 'risiko' && <section className="nc-sec"><h4>Faktor risiko</h4>{plainList(t.risk_factors)}</section>}
      {kind === 'SDKI' && t.diagnosis_type !== 'risiko' && ['mayor', 'minor'].map(lv => (
        <section key={lv} className="nc-sec"><h4>Gejala & tanda {lv}</h4>
          <div className="nc-two"><div><h5>Subjektif</h5>{plainList(sym(lv, 'subjektif'))}</div><div><h5>Objektif</h5>{plainList(sym(lv, 'objektif'))}</div></div></section>))}
      {kind === 'SDKI' && t.conditions?.length > 0 && <section className="nc-sec"><h4>Kondisi klinis terkait</h4>{plainList(t.conditions)}</section>}

      {kind === 'SLKI' && <section className="nc-sec"><h4>Indikator & skala ({t.indicators.length})</h4>
        {!t.indicators.length ? <p className="muted small">Belum ada indikator.</p> : <div className="nc-ind">
          {t.indicators.map(i => (
            <div key={i.id} className="nc-ind-row"><div className="nc-ind-name">{i.name}{i.unit && <span className="muted small"> · {i.unit}</span>}</div>
              <ol className="nc-scale">{i.scales.map(s => <li key={s.score}><b>{s.score}</b><span>{s.description}</span></li>)}</ol></div>))}</div>}</section>}

      {kind === 'SIKI' && <section className="nc-sec"><h4>Aktivitas ({t.activities.length})</h4>
        <div className="nc-acts">{Object.entries(ACT_LABEL).map(([k, l]) => {
          const list = t.activities.filter(a => a.activity_type === k);
          return list.length ? <div key={k} className={`nc-act a-${k}`}><h5>{l}</h5><ol>{list.map(a => <li key={a.id}>{a.description}{a.implementation_text && a.implementation_text.toLowerCase() !== a.description.toLowerCase() && <div className="nc-impl">Implementasi: {a.implementation_text}</div>}</li>)}</ol></div> : null;
        })}</div>{!t.activities.length && <p className="muted small">Belum ada aktivitas.</p>}</section>}

      <section className="nc-sec"><h4><GitCompareArrows size={15} aria-hidden="true" /> {kind === 'SDKI' ? 'Luaran & intervensi terkait' : 'Dipakai pada diagnosis'}</h4>
        {kind === 'SDKI' ? (!t.mappings.length ? <p className="muted small">Belum ada mapping.</p> : <div className="nc-two">
          {['SLKI', 'SIKI'].map(k => <div key={k}><h5>{k === 'SLKI' ? 'Luaran SLKI' : 'Intervensi SIKI'}</h5><ul className="nc-maplist">
            {t.mappings.filter(m => m.target_kind === k).map(m => <li key={m.id}><Code kind={k}>{m.target_code}</Code> {m.slki_name || m.siki_name} <span className="muted small">{PRIORITY[m.priority]}</span> <StatusBadge status={m.status} small /></li>)}
          </ul></div>)}</div>)
          : (!t.mappings.length ? <p className="muted small">Belum dipakai mapping.</p> : <ul className="nc-maplist">{t.mappings.map(m => <li key={m.id}><Code kind="SDKI">{m.sdki_code}</Code> {m.sdki_name} <StatusBadge status={m.status} small /></li>)}</ul>)}
        {kind === 'SDKI' && <a className="btn sm" href={`/nursing/mapping?sdki=${t.id}`} style={{ marginTop: 8 }}>Buka di Clinical Mapping</a>}
      </section>

      {t.notes && <section className="nc-sec"><h4>Keterangan</h4><p>{t.notes}</p></section>}

      {meta.can.editor && <section className="nc-sec"><h4>Tata kelola</h4>
        <dl className="nc-facts small">
          <dt>Penyusun</dt><dd>{t.created_by_nama || '—'}{t.updated_by_nama && t.updated_by_nama !== t.created_by_nama ? ` · diubah ${t.updated_by_nama}` : ''}</dd>
          <dt>Reviewer</dt><dd>{t.reviewed_by_nama || '—'}</dd><dt>Approver</dt><dd>{t.approved_by_nama || '—'}</dd><dt>Penerbit</dt><dd>{t.published_by_nama || '—'}</dd>
          <dt>Revisi</dt><dd>{t.revisions.map(r => <span key={r.id} className="nc-rev"><b>{r.revision_no}</b> <StatusBadge status={r.status} small /></span>)}</dd>
        </dl>
        <Timeline events={t.events} /></section>}
    </Panel>
  );
}

function plainList(list) {
  if (!list?.length) return <p className="muted small">—</p>;
  return <ul className="nc-bullets">{list.map(x => <li key={x.id}>{x.description}</li>)}</ul>;
}
function groupList(list, key) {
  if (!list?.length) return <p className="muted small">—</p>;
  const groups = list.reduce((a, x) => { (a[x[key] || ''] ||= []).push(x); return a; }, {});
  return Object.entries(groups).map(([g, items]) => <div key={g}>{g && <h5>{g}</h5>}{plainList(items)}</div>);
}
