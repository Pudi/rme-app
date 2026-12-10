'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { RefreshCw, ExternalLink, ListTodo, Info } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { PpiHero, TypeChip, Pill, CAND, SEV, fmtD, fmtDT, PHASE_LABEL } from './common';

const SRC_LABEL = {
  'vital.fever': 'Demam (TTV hari kejadian)', 'vital.hypo': 'Hipotermia', 'vital.hypotension': 'Hipotensi', 'vital.brady': 'Bradikardi', 'vital.spo2_low': 'SpO₂ rendah',
  'vital.temp_cat': 'Kategori suhu', 'lab.wbc_cat': 'Leukosit', 'lab.cult_blood': 'Kultur darah positif', 'lab.cult_urine': 'Kultur urine positif', 'lab.cult_sputum': 'Kultur sputum positif',
  'rx.antibiotic': 'Antibiotik', 'dx.primary': 'Diagnosa utama', 'lab.alb': 'Albumin', 'lab.gds_cat': 'Gula darah',
};
const STATUS = [['OPEN', 'Menunggu'], ['CONFIRMED', 'Terkonfirmasi'], ['NOT_CASE', 'Bukan kasus'], ['ALL', 'Semua']];

/* Antrean validasi kandidat HAIs (bab 9.4 & BR-005/006): keputusan IPCN wajib rasional, tercatat append-only, periode terkunci hanya via revisi */
export default function Validation() {
  const toast = useToast();
  const [st, setSt] = useState('OPEN');
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => api(`/api/ppi/candidates?status=${st}`, 'GET', undefined, { background: true }).then(x => setRows(x.rows)).catch(e => toast('Gagal memuat', e.message, 'danger')), [st, toast]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="ppi-page">
      <PpiHero title="Validasi Kandidat HAIs" active="svc.ppi.validation" sub={rows ? `${rows.length} kandidat` : 'Memuat…'}
        right={<button className="btn ppi-ghost" onClick={load} aria-label="Muat ulang"><RefreshCw size={15} /></button>}>
        <div className="ppi-filters"><div className="seg ppi-seg">{STATUS.map(([k, l]) => <button key={k} className={st === k ? 'on' : ''} onClick={() => setSt(k)}>{l}</button>)}</div></div>
      </PpiHero>
      <div className="card ppi-list">
        {rows && !rows.length && <p className="ppi-empty">Tidak ada kandidat.</p>}
        {(rows || []).map(c => (
          <button key={c.id} type="button" className="ppi-row" onClick={() => setOpen(c.id)}>
            <TypeChip code={c.type_code} label={c.short} color={c.color} />
            <span className="ppi-row-m"><b>{c.full_name}</b><small>RM {c.mrn} · {c.unit_label || '—'} · {c.rule_name || c.rule_code}</small></span>
            <span className="ppi-row-s"><small>{fmtD(c.event_date)} · hari ke-{c.device_day}</small><Pill tone={SEV[c.severity]}>{c.severity}</Pill><Pill tone={CAND[c.status][1]}>{CAND[c.status][0]}</Pill>{c.classification && <Pill>{c.classification}</Pill>}</span>
          </button>))}
      </div>
      {open && <Decide id={open} toast={toast} onClose={() => setOpen(null)} onDone={() => { setOpen(null); load(); }} />}
    </div>
  );
}

function Decide({ id, toast, onClose, onDone }) {
  const canDecide = useCan('svc.ppi.validation.decide').write;
  const canAct = useCan('svc.ppi.action').write;
  const [c, setC] = useState(null);
  const [f, setF] = useState({ status: 'CONFIRMED', classification: '', site: '', event_date: '', rationale: '', def_ref: '', revision: false });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api(`/api/ppi/candidates/${id}`).then(x => { setC(x); setF(v => ({ ...v, event_date: x.event_date, def_ref: x.def_ref || '', classification: x.classification || '', site: x.site || '' })); }).catch(e => { toast('Gagal', e.message, 'danger'); onClose(); }); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save(status = f.status) {
    setBusy(true);
    try { await api(`/api/ppi/candidates/${id}`, 'POST', { ...f, status }); toast('Keputusan tersimpan', CAND[status][0], 'ok'); onDone(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  async function rtl() {
    try { const r = await api('/api/ppi/actions', 'POST', { candidate_id: id, title: `Investigasi ${c.short} — ${c.ep_unit || c.unit_label || 'ruangan'} (${c.full_name.split(' ')[0]})`, due_date: '' }); toast('Tindak lanjut dibuat', r.number, 'ok'); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  if (!c) return <Modal title="Memuat kandidat…" onClose={onClose}><p className="muted">Memuat…</p></Modal>;
  const classes = c.classes || [];
  const ev = Object.entries(c.evidence || {}).filter(([k]) => SRC_LABEL[k]);
  return (
    <Modal wide title={`${c.short} · ${c.rule_code} — ${c.full_name}`} onClose={onClose}
      footer={<>
        <Link className="btn ghost" href={`/rme/ehr/${c.encounter_id}`}><ExternalLink size={14} aria-hidden="true" /> EHR</Link>
        {canAct && <button className="btn ghost" onClick={rtl}><ListTodo size={14} aria-hidden="true" /> Buat tindak lanjut</button>}
        {canDecide && <button className="btn primary" disabled={busy} onClick={() => save()}>Simpan keputusan</button>}
      </>}>
      <div className="ppi-dec">
        <section>
          <p className="ppi-hint"><Info size={14} aria-hidden="true" /> {c.rule_name} · terdeteksi {fmtDT(c.detected_at)} · status <b>{CAND[c.status][0]}</b></p>
          <h4>Bukti pemicu (monitoring)</h4>
          <div className="ppi-hl">{Object.entries(c.trigger?.evidence || {}).map(([k, v]) => <Pill key={k} tone="danger">{k.replaceAll('_', ' ')}: {Array.isArray(v) ? v.join(', ') : String(v)}</Pill>)}</div>
          <h4>Data pendukung dari EHR ({fmtD(c.event_date)})</h4>
          {ev.length ? <dl className="ppi-dl">{ev.map(([k, x]) => <div key={k}><dt>{SRC_LABEL[k]}</dt><dd>{Array.isArray(x.v) ? x.v.join(', ') : String(x.v)} <small>· {x.from}{x.at ? ` ${fmtDT(x.at)}` : ''}</small></dd></div>)}</dl> : <p className="muted">Tidak ada data TTV/lab/kultur pada tanggal tersebut.</p>}
          <h4>Riwayat monitoring</h4>
          <ul className="ppi-mlist">{c.monitoring.map((m, i) => <li key={i}><b>{fmtD(m.obs_date)}</b> {PHASE_LABEL[m.phase]} · bundle {m.bundle_met}/{m.bundle_eligible} · {m.author_name || '—'}</li>)}</ul>
          {c.log.length > 0 && <><h4>Jejak keputusan</h4><ul className="ppi-mlist">{c.log.map((l, i) => <li key={i}><b>{fmtDT(l.at)}</b> {l.action} · {l.actor || 'Sistem'}{l.reason ? ` — ${l.reason}` : ''}</li>)}</ul></>}
        </section>
        {canDecide ? (
          <section className="ppi-dec-form">
            <h4>Keputusan IPCN</h4>
            <div className="ppi-opts wrap">{[['CONFIRMED', 'Konfirmasi HAIs'], ['NOT_CASE', 'Bukan kasus'], ['PENDING_EVIDENCE', 'Butuh bukti'], ...(c.status !== 'OPEN' ? [['OPEN', 'Buka ulang']] : [])].map(([k, l]) =>
              <button key={k} type="button" className={f.status === k ? 'on' : ''} onClick={() => setF({ ...f, status: k })}>{l}</button>)}</div>
            {f.status === 'CONFIRMED' && classes.length > 0 && <label>Klasifikasi<select className="field" value={f.classification} onChange={e => setF({ ...f, classification: e.target.value, site: '' })}><option value="">— pilih —</option>{classes.map(x => <option key={x.k} value={x.l}>{x.l}</option>)}</select></label>}
            {f.status === 'CONFIRMED' && classes.find(x => x.l === f.classification)?.sites && <label>Lokasi spesifik<select className="field" value={f.site} onChange={e => setF({ ...f, site: e.target.value })}><option value="">—</option>{(classes.find(x => x.l === f.classification)?.sites || []).map(s => <option key={s}>{s}</option>)}</select></label>}
            <label>Tanggal kejadian (event date)<input type="date" className="field" value={f.event_date} onChange={e => setF({ ...f, event_date: e.target.value })} /></label>
            <label>Rasional & bukti (wajib)<textarea className="field" rows={4} value={f.rationale} onChange={e => setF({ ...f, rationale: e.target.value })} placeholder="Kriteria definisi kasus yang terpenuhi/tidak, hasil kultur, penilaian klinis…" /></label>
            <label>Acuan definisi kasus<input className="field" value={f.def_ref} onChange={e => setF({ ...f, def_ref: e.target.value })} placeholder="mis. SK Komite PPI No. …/2026 (CDC/NHSN)" /></label>
            <label className="ppi-check"><input type="checkbox" checked={f.revision} onChange={e => setF({ ...f, revision: e.target.checked })} /> Revisi periode terkunci (tercatat sebagai revisi resmi)</label>
          </section>
        ) : <p className="ppi-hint">Anda dapat melihat kandidat. Keputusan hanya oleh IPCN / Komite PPI.</p>}
      </div>
    </Modal>
  );
}
