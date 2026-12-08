'use client';
import { useCallback, useEffect, useState } from 'react';
import { AlertOctagon, ArrowRight, CheckCircle2, ChevronRight, FilePlus2, Loader2, LockKeyhole, Plus, RefreshCw, ShieldAlert, ShieldCheck, Siren, Stethoscope, TriangleAlert } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import ConsentWizard from './ConsentWizard';
import { EpisodeDocs } from './DocumentCenter';
import { DOMAIN, DECISION, LIFE, VERIFY, Pill, decisionOf, fmt, Empty, Skel } from './common';

/* Hub persetujuan per episode — dipakai di EHR (tab Persetujuan) & halaman /persetujuan/[episode].
   Empat domain ditampilkan terpisah agar tidak saling menggantikan (bab 5). */
const PREF_LABEL = { NOTICE: 'Pemberitahuan privasi', COMM_REMINDER: 'Pengingat & informasi', DISCLOSURE_FAMILY: 'Info ke keluarga', SECONDARY_RESEARCH: 'Data untuk penelitian', SECONDARY_EDU: 'Data untuk pendidikan' };
const GATE_TONE = { VALID: 'ok', BLOCKED: 'bad', EMERGENCY_EXCEPTION: 'warn' };

export default function ConsentHub({ encounterId, compact }) {
  const toast = useToast();
  const canSign = useCan('svc.consent.dashboard.sign').write;
  const canSpecial = useCan('svc.consent.dashboard.special').write;
  const canEmerg = useCan('svc.consent.dashboard.emergency').write;
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState(null);
  const [pick, setPick] = useState(null); // domain atau 'ALL'
  const [emerg, setEmerg] = useState(null);
  const [filter, setFilter] = useState('');
  const load = useCallback(async bg => { try { setD(await api(`/api/dcms/encounters/${encounterId}`, 'GET', undefined, { background: !!bg })); setErr(null); } catch (e) { setErr(e); } }, [encounterId]);
  useEffect(() => { load(); }, [load]);
  const create = async (tpl, extra = {}) => {
    try {
      const x = await api(`/api/dcms/encounters/${encounterId}`, 'POST', { action: 'create', template_code: tpl, idempotency_key: `${encounterId}:${tpl}:${extra.order_id || extra.procedure_label || ''}:${Date.now()}`, ...extra });
      if (x.existing) toast(x.status === 'ACTIVE' ? 'Sudah ada persetujuan aktif' : 'Melanjutkan draft', x.status === 'ACTIVE' ? 'Tidak dibuat ganda (AC-002). Membuka dokumen yang ada.' : '', 'ok');
      setPick(null); setOpen(x.consent_id); load(true);
    } catch (e) { toast('Tidak dapat membuat', e.message, 'warn'); }
  };
  if (err) return <p className="nc-callout warn"><ShieldAlert size={16} /> {err.message}</p>;
  if (!d) return <Skel n={4} h={90} />;
  const s = d.summary;
  const recs = d.records.filter(r => !filter || r.domain === filter);
  const cards = [
    ['GENERAL', s.GENERAL === 'VALID' ? 'Valid episode ini' : s.GENERAL === 'DRAFT' ? 'Draft — belum ditandatangani' : s.GENERAL === 'REJECTED' ? 'Pasien menolak' : 'Belum ada', s.GENERAL === 'VALID' ? 'ok' : s.GENERAL === 'MISSING' ? 'bad' : 'warn'],
    ['INFORM', s.INFORM ? `${s.INFORM} informasi tercatat` : 'Belum ada', s.INFORM ? 'ok' : 'mute'],
    ['PRIVACY', s.PRIVACY === 'VALID' ? 'Preferensi tercatat' : 'Belum ditetapkan', s.PRIVACY === 'VALID' ? 'ok' : 'warn'],
    ['SPECIAL', s.SPECIAL.blocked ? `${s.SPECIAL.blocked} tindakan terblokir gate` : s.SPECIAL.valid ? `${s.SPECIAL.valid} tindakan disetujui` : 'Belum ada', s.SPECIAL.blocked ? 'bad' : s.SPECIAL.rejected ? 'warn' : s.SPECIAL.valid ? 'ok' : 'mute'],
  ];
  return (
    <div className={`dc-hub${compact ? ' compact' : ''}`}>
      <div className="dc-hub-h">
        <div><h3>Persetujuan & Hak Pasien</h3><small>{d.encounter.encounter_number} · {d.encounter.service} {d.encounter.clinic_name ? `· ${d.encounter.clinic_name}` : ''} · {d.encounter.payer_name || d.encounter.payer_code || ''}</small></div>
        <div className="dc-hub-act"><button type="button" className="btn icon" onClick={() => load()} aria-label="Muat ulang"><RefreshCw size={16} /></button>
          {canSign && <button type="button" className="btn primary" onClick={() => setPick('ALL')}><FilePlus2 size={16} /> <span>Buat persetujuan</span></button>}</div>
      </div>
      {!d.access.clinical && <p className="nc-callout small"><LockKeyhole size={15} /> Akses pendaftaran: Anda dapat memproses Persetujuan Umum, Informasi & Privasi. Persetujuan tindakan oleh tenaga medis.</p>}
      <div className="dc-cards">{cards.map(([k, txt, tone], i) => { const D = DOMAIN[k]; const I = D.icon; return (
        <button key={k} type="button" className={`dc-card t-${D.tone} s-${tone}${filter === k ? ' on' : ''}`} style={{ '--i': i }} onClick={() => setFilter(filter === k ? '' : k)} aria-pressed={filter === k}>
          <span className="dc-card-ic"><I size={20} /></span><span className="dc-card-t"><small>{D.short}</small><b>{D.label}</b><em>{tone === 'ok' ? <CheckCircle2 size={13} /> : tone === 'bad' ? <TriangleAlert size={13} /> : null}{txt}</em></span>
          {canSign && (k !== 'SPECIAL' || canSpecial) && <span className="dc-card-add" role="button" tabIndex={0} aria-label={`Buat ${D.label}`} onClick={e => { e.stopPropagation(); setPick(k); }} onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); setPick(k); } }}><Plus size={16} /></span>}
        </button>); })}</div>

      {d.gate.length > 0 && <section className="dc-gate">
        <h4><ShieldCheck size={17} /> Consent Gate <small>tindakan yang mensyaratkan Persetujuan Tindakan</small></h4>
        <ul>{d.gate.map((g, i) => <li key={`${g.order.id}-${g.rule.template_code}`} className={`g-${GATE_TONE[g.gate.gate_status] || 'mute'}`} style={{ '--i': i }}>
          <span className="dc-gate-ic">{g.gate.gate_status === 'VALID' ? <ShieldCheck size={18} /> : g.gate.gate_status === 'EMERGENCY_EXCEPTION' ? <Siren size={18} /> : <AlertOctagon size={18} />}</span>
          <span className="dc-gate-t"><b>{g.order.names}</b><small>{g.order.number} · {g.order.category} · aturan {g.rule.mode === 'BLOCK' ? 'WAJIB (blokir)' : 'peringatan'}</small><em>{g.message}{g.gate.consent_number ? ` — ${g.gate.consent_number}` : ''}</em></span>
          <span className="dc-gate-a">
            {g.gate.consent_id && <button type="button" className="btn sm" onClick={() => setOpen(g.gate.consent_id)}>Buka</button>}
            {g.gate.gate_status !== 'VALID' && canSpecial && !['CONSENT_PENDING'].includes(g.gate.code) && <button type="button" className="btn sm primary" onClick={() => create(g.rule.template_code, { order_id: g.order.id, reconsent: true })}><Stethoscope size={14} /> Buat persetujuan</button>}
            {g.gate.gate_status === 'BLOCKED' && canEmerg && <button type="button" className="btn sm danger" onClick={() => setEmerg(g)}><Siren size={14} /> Darurat</button>}
          </span></li>)}</ul>
      </section>}

      {d.exceptions.length > 0 && <section className="dc-exc"><h4><Siren size={16} /> Pengecualian gawat darurat</h4>
        {d.exceptions.map(x => <div key={x.exception_id} className={`dc-exc-row r-${x.review_status.toLowerCase()}`}><b>{x.procedure_label || x.template_code}</b><span>{x.reason}</span>
          <small>{x.authorized_by_name} · {fmt(x.created_at)} · review: {x.review_status === 'PENDING' ? 'menunggu' : x.review_status === 'APPROVED' ? `disetujui ${x.reviewed_by_name || ''}` : 'ditandai'}{x.followup_consent_id ? ' · persetujuan susulan dibuat' : ''}</small>
          {!x.followup_consent_id && canSpecial && <button type="button" className="btn sm" onClick={() => create(x.template_code || 'SC-TINDAKAN', { procedure_label: x.procedure_label || 'Tindakan gawat darurat (persetujuan susulan)', order_id: x.source_ref || undefined, exception_id: x.exception_id, reconsent: true })}>Persetujuan susulan</button>}</div>)}
      </section>}

      {d.privacy.length > 0 && <section className="dc-priv"><h4><LockKeyhole size={16} /> Preferensi privasi aktif</h4>
        <div>{d.privacy.map(p => <span key={`${p.purpose_code}${p.channel || ''}`} className={`dc-pref-chip ${p.choice === 'OPT_OUT' ? 'out' : 'in'}`}>{p.choice === 'OPT_OUT' ? '✕' : '✓'} {PREF_LABEL[p.purpose_code] || p.purpose_code}{p.channel ? ` · ${p.channel}` : ''}{p.recipient_ref ? ` · ${p.recipient_ref}` : ''}</span>)}</div></section>}

      <section className="dc-list">
        <h4>Dokumen {filter ? DOMAIN[filter].label : 'persetujuan'} <small>{recs.length}</small>{filter && <button type="button" className="btn-ghost" onClick={() => setFilter('')}>Tampilkan semua</button>}</h4>
        {recs.length === 0 ? <Empty title="Belum ada dokumen">{canSign ? 'Tekan “Buat persetujuan” atau tombol + pada kartu domain.' : 'Belum ada persetujuan pada episode ini.'}</Empty>
          : <ul>{recs.map((r, i) => { const D = DOMAIN[r.domain]; const I = D.icon; return <li key={r.consent_id} style={{ '--i': i }}>
            <button type="button" className={`dc-row t-${D.tone}`} onClick={() => setOpen(r.consent_id)}>
              <span className="dc-row-ic"><I size={17} /></span>
              <span className="dc-row-t"><b>{r.template_name}</b><small>{r.consent_number} · v{r.version_no}{r.procedure_label ? ` · ${r.procedure_label}` : ''} · {fmt(r.finalized_at || r.created_at)}</small></span>
              <span className="dc-row-p"><Pill map={DECISION} v={decisionOf(r)} /><Pill map={LIFE} v={r.lifecycle_status} />{r.lifecycle_status !== 'DRAFT' && <Pill map={VERIFY} v={r.verification_status} />}</span>
              <ChevronRight size={16} className="dc-row-go" /></button></li>; })}</ul>}
      </section>

      <EpisodeDocs encounterId={encounterId} />

      {pick && <TemplatePicker d={d} domain={pick} canSpecial={canSpecial} onClose={() => setPick(null)} onCreate={create} />}
      {emerg && <EmergencyModal g={emerg} encounterId={encounterId} onClose={() => setEmerg(null)} onDone={() => { setEmerg(null); load(); }} />}
      {open && <ConsentWizard id={open} onClose={() => { setOpen(null); load(true); }} onChanged={() => load(true)} />}
    </div>
  );
}

function TemplatePicker({ d, domain, canSpecial, onClose, onCreate }) {
  const [proc, setProc] = useState('');
  const [busy, setBusy] = useState(null);
  const list = d.templates.filter(t => (domain === 'ALL' || t.domain === domain) && (t.domain !== 'SPECIAL' || (canSpecial && d.access.clinical)));
  const groups = ['GENERAL', 'INFORM', 'PRIVACY', 'SPECIAL'].map(k => [k, list.filter(t => t.domain === k)]).filter(([, l]) => l.length);
  const go = async (t) => { setBusy(t.template_code); await onCreate(t.template_code, t.domain === 'SPECIAL' ? { procedure_label: proc } : {}); setBusy(null); };
  return (
    <Modal title="Pilih dokumen persetujuan" onClose={onClose} wide>
      <div className="dc-pick">
        {groups.length === 0 && <Empty title="Tidak ada template yang dapat Anda gunakan" />}
        {groups.map(([k, l]) => { const D = DOMAIN[k]; const I = D.icon; return <section key={k} className={`t-${D.tone}`}>
          <h4><I size={16} /> {D.label}<small>{D.hint}</small></h4>
          {k === 'SPECIAL' && <div className="dc-proc"><label htmlFor="pp">Tindakan yang dimintakan persetujuan</label><input id="pp" value={proc} onChange={e => setProc(e.target.value)} placeholder="mis. Pemasangan kateter vena sentral" />
            {d.gate.some(g => g.gate.gate_status !== 'VALID') && <small className="muted">Untuk order penunjang yang terkena Consent Gate, gunakan tombol “Buat persetujuan” pada panel Consent Gate agar cakupan terikat ke order.</small>}</div>}
          <div className="dc-pick-g">{l.map((t, i) => { const exists = d.records.find(r => r.template_code === t.template_code && ['ACTIVE', 'DRAFT'].includes(r.lifecycle_status) && t.domain !== 'SPECIAL');
            return <button key={t.template_code} type="button" style={{ '--i': i }} disabled={!!busy || (k === 'SPECIAL' && !proc.trim())} onClick={() => go(t)}>
              <b>{t.template_name}</b><small>{t.description}</small>
              <span>{t.requires_witness && <em>Saksi</em>}{t.explainer_kind === 'DOCTOR' && <em>Dijelaskan dokter</em>}{t.validity === 'PATIENT' && <em>Berlaku lintas kunjungan</em>}{t.validity === 'HOURS' && <em>Berlaku {t.validity_hours} jam</em>}
                {exists && <em className="ok">{exists.lifecycle_status === 'ACTIVE' ? 'Sudah aktif' : 'Ada draft'}</em>}</span>
              {busy === t.template_code ? <Loader2 size={16} className="spin" /> : <ArrowRight size={16} />}</button>; })}</div>
        </section>; })}
      </div>
    </Modal>
  );
}

function EmergencyModal({ g, encounterId, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ reason: '', clinical_basis: '', confirm: false });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/dcms/encounters/${encounterId}`, 'POST', { action: 'emergency', template_code: g.rule.template_code, order_id: g.order.id, procedure_label: g.order.names, ...f }); toast('Pengecualian dicatat', 'Tindakan dapat dilanjutkan. Wajib review pascakejadian & persetujuan susulan.', 'warn'); onDone(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Pengecualian gawat darurat" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn danger" disabled={busy || !f.reason.trim() || !f.clinical_basis.trim() || !f.confirm} onClick={save}><Siren size={16} /> Catat pengecualian</button></>}>
      <p className="nc-callout danger small"><Siren size={15} /> Hanya bila menunda tindakan membahayakan nyawa/organ dan pasien/wakil tidak dapat dimintai persetujuan tepat waktu. Tercatat permanen & wajib direview.</p>
      <p><b>{g.order.names}</b> <small className="muted">{g.order.number}</small></p>
      <label htmlFor="er">Alasan kegawatdaruratan <em>*</em></label><textarea id="er" rows={2} value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} />
      <label htmlFor="eb">Dasar klinis (temuan, kondisi) <em>*</em></label><textarea id="eb" rows={2} value={f.clinical_basis} onChange={e => setF({ ...f, clinical_basis: e.target.value })} />
      <label className={`dc-check${f.confirm ? ' on' : ''}`}><input type="checkbox" checked={f.confirm} onChange={e => setF({ ...f, confirm: e.target.checked })} /><span><b>Kondisi memenuhi kriteria gawat darurat sesuai SOP</b><small>Pasien/wakil akan diberi penjelasan & persetujuan susulan sesegera mungkin.</small></span></label>
    </Modal>
  );
}
