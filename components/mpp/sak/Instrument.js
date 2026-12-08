'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpenCheck, GitBranch, Send, BadgeCheck, Undo2, Trash2, Pencil, Dice5, Filter, Gauge, ListTodo, Cpu, Building2, Search, Lock, Info } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast, Modal } from '@/components/ui';
import { Skel, fmtD } from '../common';
import { TypeTag, MODE } from './common';
import { ReasonModal } from './Sessions';

const VSTATUS = { DRAFT: ['Draft', 'sa-s-draft'], REVIEW: ['Menunggu pengesahan', 'sa-s-review'], APPROVED: ['Disetujui', 'sa-s-sampled'], PUBLISHED: ['Berlaku', 'sa-s-final'], RETIRED: ['Tidak berlaku', 'sa-s-cancel'] };
const SHEETS = ['', 'GDH', 'TULIP', 'TERATAI', 'MAWAR KUNING', 'MAWAR MERAH PUTIH', 'IPIT', 'PERISTI IBU', 'PERISTI BAYI', 'MAWAR PINK', 'IGD', 'HD', 'IPKT', 'POLI SPESIALIS', 'POLI EKSEKUTIF'];

export default function Instrument() {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [vid, setVid] = useState('');
  const [sub, setSub] = useState('ind');
  const [editing, setEditing] = useState(null);
  const [reject, setReject] = useState(false);
  const load = useCallback(async () => {
    try { const x = await api(`/api/mpp/sak?view=instrument${vid ? `&id=${vid}` : ''}`); setD(x); } catch (e) { toast('Gagal memuat instrumen', e.message, 'danger'); }
  }, [vid, toast]);
  useEffect(() => { load(); }, [load]);
  const vact = async (action, extra = {}, msg) => {
    try { await api('/api/mpp/sak', 'POST', { ...extra, action: 'version', id: d.current.id, sub: action }); toast(msg, '', 'ok'); await load(); return true; }
    catch (e) { toast('Gagal', e.message, 'danger'); return null; }
  };
  if (!d) return <Skel n={4} h={90} />;
  const me = d.me; const v = d.current;
  const draft = v?.status === 'DRAFT' && me.instrument;
  return (
    <div className="sa-ins">
      <div className="sa-toolbar card">
        <div className="seg sa-seg" role="tablist">
          {[['ind', 'Instrumen', BookOpenCheck], ['set', 'Parameter', Dice5], ['unit', 'Unit layanan', Building2]].map(([k, l, I]) => <button key={k} role="tab" aria-selected={sub === k} className={sub === k ? 'on' : ''} onClick={() => setSub(k)}><I size={14} /> {l}</button>)}
        </div>
        {sub === 'ind' && <label className="sa-period"><span>Versi</span>
          <select className="field" value={v?.id || ''} onChange={e => setVid(e.target.value)}>{d.versions.map(x => <option key={x.id} value={x.id}>v{x.version_no} · {VSTATUS[x.status][0]}</option>)}</select></label>}
      </div>

      {sub === 'ind' && v && <>
        <section className="card sa-vh">
          <div>
            <span className="sa-svh-meta"><span className={`sa-pill ${VSTATUS[v.status][1]}`}>{VSTATUS[v.status][0]}</span>{v.used > 0 && <span className="sa-pill"><Lock size={11} /> Dipakai {v.used} sesi · immutable</span>}</span>
            <h2>{v.instrument_name} — v{v.version_no}</h2>
            <p className="muted small">{v.notes}</p>
            <p className="muted small">Berlaku {v.effective_from ? fmtD(v.effective_from) : '—'}{v.effective_to ? ` s.d. ${fmtD(v.effective_to)}` : ''}{v.approved_name ? ` · disahkan ${v.approved_name}` : ''} · {v.indicators.length} indikator · Ya = 1, Tidak = 0</p>
          </div>
          <div className="sa-vh-a">
            {me.instrument && ['PUBLISHED', 'RETIRED'].includes(v.status) && !d.versions.some(x => ['DRAFT', 'REVIEW'].includes(x.status)) && <button className="btn" onClick={async () => { try { const r = await api('/api/mpp/sak', 'POST', { action: 'version_clone', id: v.id }); toast('Draft dibuat', `v${r.version_no}`, 'ok'); setVid(String(r.id)); } catch (e) { toast('Gagal', e.message, 'danger'); } }}><GitBranch size={15} /> Buat draft versi baru</button>}
            {draft && <><button className="btn primary" onClick={() => vact('submit', {}, 'Diajukan untuk pengesahan')}><Send size={15} /> Ajukan pengesahan</button><button className="btn sa-danger-t" onClick={() => vact('discard', {}, 'Draft dibatalkan')}><Trash2 size={15} /></button></>}
            {v.status === 'REVIEW' && me.approve && <><button className="btn primary" onClick={() => vact('publish', {}, 'Versi disahkan & berlaku')}><BadgeCheck size={15} /> Sahkan & terbitkan</button><button className="btn" onClick={() => setReject(true)}><Undo2 size={15} /> Kembalikan</button></>}
          </div>
        </section>
        {v.status === 'PUBLISHED' && <p className="sa-note"><Info size={15} /> Versi terbit tidak dapat diubah agar hasil historis tetap sah (BR-006). Untuk revisi definisi/aturan, buat draft versi baru lalu ajukan pengesahan — pengaju tidak boleh menjadi approver tunggal.</p>}
        {v.domains.map(dm => (
          <section key={dm.id} className="card sa-dom">
            <header><span className="sa-dcode">{dm.code}</span><h3>{dm.name}</h3><small className="muted">{v.indicators.filter(x => x.domain_code === dm.code).length} indikator</small></header>
            {v.indicators.filter(x => x.domain_code === dm.code).map(x => (
              <article key={x.id} className="sa-ind sa-ind-ro">
                <div className="sa-ind-h">
                  <span className="sa-ind-code">{x.code}</span>
                  <div className="sa-ind-t"><b>{x.text}</b>
                    <span className="sa-ind-meta"><span className="sa-mode">{MODE[x.mode]}</span><span className="sa-pill"><Cpu size={11} /> {x.rule?.type}</span>{x.service_types.map(t => <TypeTag key={t} t={t} />)}{x.na_allowed && <span className="sa-pill">N/A diizinkan</span>}</span>
                  </div>
                  {draft && <button className="btn sm" onClick={() => setEditing(x)} aria-label={`Ubah ${x.code}`}><Pencil size={14} /></button>}
                </div>
                <p className="sa-ind-note"><b>Definisi operasional:</b> {x.definition}</p>
                {x.guidance && <p className="sa-ind-note muted">Petunjuk auditor: {x.guidance}</p>}
              </article>
            ))}
          </section>
        ))}
      </>}
      {sub === 'set' && <Settings d={d} onSaved={load} />}
      {sub === 'unit' && <Units d={d} onSaved={load} />}
      {editing && <EditIndicator x={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
      {reject && <ReasonModal title="Kembalikan draft" label="Alasan pengembalian" onClose={() => setReject(false)} onSave={r => vact('reject', { reason: r }, 'Dikembalikan ke draft')} />}
    </div>
  );
}

function EditIndicator({ x, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ text: x.text, definition: x.definition, guidance: x.guidance, mode: x.mode, service_types: x.service_types, na_allowed: x.na_allowed });
  const save = async () => { try { await api('/api/mpp/sak', 'POST', { action: 'indicator', id: x.id, ...f }); toast('Indikator disimpan', x.code, 'ok'); onDone(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return (
    <Modal wide title={`Ubah indikator ${x.code}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="sa-form">
        <label>Uraian indikator<textarea className="field" rows={2} value={f.text} onChange={e => setF({ ...f, text: e.target.value })} /></label>
        <label>Definisi operasional<textarea className="field" rows={3} value={f.definition} onChange={e => setF({ ...f, definition: e.target.value })} /></label>
        <label>Petunjuk auditor<textarea className="field" rows={2} value={f.guidance} onChange={e => setF({ ...f, guidance: e.target.value })} /></label>
        <div className="sa-2">
          <label>Mode evaluasi<select className="field" value={f.mode} onChange={e => setF({ ...f, mode: e.target.value })}>{Object.entries(MODE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <fieldset className="sa-roots"><legend>Berlaku untuk</legend>{['IGD', 'RJ', 'RI'].map(t => <label key={t} className={`sa-chip${f.service_types.includes(t) ? ' on' : ''}`}><input type="checkbox" checked={f.service_types.includes(t)} onChange={e => setF({ ...f, service_types: e.target.checked ? [...f.service_types, t] : f.service_types.filter(y => y !== t) })} />{t === 'RJ' ? 'Rawat Jalan' : t === 'RI' ? 'Rawat Inap' : 'IGD'}</label>)}</fieldset>
        </div>
        <label className="sa-chk"><input type="checkbox" checked={f.na_allowed} onChange={e => setF({ ...f, na_allowed: e.target.checked })} /> Auditor boleh menyatakan "Tidak berlaku" (keluar dari penyebut, BR-009)</label>
        <p className="muted small">Mode Otomatis: hasil deterministik boleh dikonfirmasi massal. Hybrid: mesin memberi usulan, auditor memvalidasi. Manual: selalu Perlu Review. Aturan mesin ({x.rule?.type}) dikelola pengembang.</p>
      </div>
    </Modal>
  );
}

function Settings({ d, onSaved }) {
  const toast = useToast();
  const me = d.me; const S = d.settings;
  const [f, setF] = useState(S);
  useEffect(() => setF(S), [S]);
  const can = me.instrument || me.approve;
  const save = async key => { try { await api('/api/mpp/sak', 'POST', { action: 'setting', key, value: f[key] }); toast('Pengaturan disimpan', '', 'ok'); onSaved(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const set = (k, patch) => setF(p => ({ ...p, [k]: { ...p[k], ...patch } }));
  const n = N => { const { z, p, e } = f.sampling; const n0 = (z * z * p * (1 - p)) / (e * e); return Math.min(N, Math.ceil(n0 / (1 + (n0 - 1) / N))); };
  const Appr = ({ k }) => <label className={`sa-appr${f[k].approved ? ' on' : ''}`}><input type="checkbox" disabled={!me.approve} checked={!!f[k].approved} onChange={e => set(k, { approved: e.target.checked })} /> {f[k].approved ? 'Disahkan' : 'Usulan — belum disahkan'}{!me.approve && <small> (approver)</small>}</label>;
  return (
    <div className="mp-cols">
      <section className="card mp-card">
        <header className="mp-card-h"><h3><Dice5 size={17} aria-hidden="true" /> Sampling dinamis</h3><Appr k="sampling" /></header>
        <div className="sa-form">
          <div className="sa-3">
            <label>Z (kepercayaan)<select className="field" disabled={!can} value={f.sampling.z} onChange={e => set('sampling', { z: +e.target.value, confidence: { 1.645: 0.9, 1.96: 0.95, 2.576: 0.99 }[e.target.value] })}><option value={1.645}>1,645 (90%)</option><option value={1.96}>1,96 (95%)</option><option value={2.576}>2,576 (99%)</option></select></label>
            <label>p<input className="field" type="number" step="0.05" min="0.05" max="0.95" disabled={!can} value={f.sampling.p} onChange={e => set('sampling', { p: +e.target.value })} /></label>
            <label>Margin error (e)<input className="field" type="number" step="0.01" min="0.01" max="0.3" disabled={!can} value={f.sampling.e} onChange={e => set('sampling', { e: +e.target.value })} /></label>
          </div>
          <div className="sa-3">
            <label>Cadangan (%)<input className="field" type="number" min="0" max="100" disabled={!can} value={Math.round(f.sampling.reserve_pct * 100)} onChange={e => set('sampling', { reserve_pct: +e.target.value / 100 })} /></label>
            <label>Min. n<input className="field" type="number" min="1" disabled={!can} value={f.sampling.min_n || ''} onChange={e => set('sampling', { min_n: e.target.value || null })} placeholder="—" /></label>
            <label>Maks. n<input className="field" type="number" min="1" disabled={!can} value={f.sampling.max_n || ''} onChange={e => set('sampling', { max_n: e.target.value || null })} placeholder="—" /></label>
          </div>
          <div className="sa-sim"><b>Simulasi</b>{[20, 50, 100, 140, 300, 1000].map(N => <span key={N}><small>N {N}</small><b>{n(N)}</b></span>)}</div>
          {can && <button className="btn primary" onClick={() => save('sampling')}>Simpan sampling</button>}
        </div>
      </section>
      <section className="card mp-card">
        <header className="mp-card-h"><h3><Filter size={17} aria-hidden="true" /> Kriteria populasi</h3><Appr k="eligibility" /></header>
        <div className="sa-form">
          {['IGD', 'RJ', 'RI'].map(t => (
            <div key={t} className="sa-elig"><TypeTag t={t} /><span className="muted small">{f.eligibility[t]?.label}</span>
              <label className="sa-chk"><input type="checkbox" disabled={!can} checked={!!f.eligibility[t]?.finished_only} onChange={e => set('eligibility', { [t]: { ...f.eligibility[t], finished_only: e.target.checked } })} /> Hanya episode selesai</label></div>
          ))}
          <p className="muted small">Episode batal, pasien merge, dan registrasi dibatalkan selalu dikeluarkan. Rawat inap dihitung per segmen ruangan (pindah ruang tidak dihitung ganda dalam satu ruangan).</p>
          {can && <button className="btn primary" onClick={() => save('eligibility')}>Simpan kriteria</button>}
        </div>
      </section>
      <section className="card mp-card">
        <header className="mp-card-h"><h3><Gauge size={17} aria-hidden="true" /> Ambang kategori mutu</h3><Appr k="thresholds" /></header>
        <div className="sa-form">
          {f.thresholds.bands.map((b, i) => (
            <div key={i} className="sa-3"><label>Skor ≥<input className="field" type="number" min="0" max="100" disabled={!can} value={b.min} onChange={e => set('thresholds', { bands: f.thresholds.bands.map((y, k) => (k === i ? { ...y, min: +e.target.value } : y)) })} /></label>
              <label>Label<input className="field" disabled={!can} value={b.label} onChange={e => set('thresholds', { bands: f.thresholds.bands.map((y, k) => (k === i ? { ...y, label: e.target.value } : y)) })} /></label>
              <label>Warna<select className="field" disabled={!can} value={b.tone} onChange={e => set('thresholds', { bands: f.thresholds.bands.map((y, k) => (k === i ? { ...y, tone: e.target.value } : y)) })}><option value="ok">Hijau</option><option value="warn">Kuning</option><option value="danger">Merah</option></select></label></div>
          ))}
          <p className="muted small">Label & warna hanya tampil di dashboard setelah disahkan (BR-015).</p>
          {can && <button className="btn primary" onClick={() => save('thresholds')}>Simpan ambang</button>}
        </div>
      </section>
      <section className="card mp-card">
        <header className="mp-card-h"><h3><ListTodo size={17} aria-hidden="true" /> Temuan, RTL & aturan mesin</h3></header>
        <div className="sa-form">
          <div className="sa-3">
            <label>Target RTL (hari)<input className="field" type="number" min="1" disabled={!can} value={f.rtl.default_due_days} onChange={e => set('rtl', { default_due_days: +e.target.value })} /></label>
            <label>Prioritas tinggi ≥ % Tidak<input className="field" type="number" disabled={!can} value={f.rtl.severity_high_pct} onChange={e => set('rtl', { severity_high_pct: +e.target.value })} /></label>
            <label>Sedang ≥ % Tidak<input className="field" type="number" disabled={!can} value={f.rtl.severity_medium_pct} onChange={e => set('rtl', { severity_medium_pct: +e.target.value })} /></label>
          </div>
          <label className="sa-chk"><input type="checkbox" disabled={!can} checked={!!f.rtl.auto_findings} onChange={e => set('rtl', { auto_findings: e.target.checked })} /> Bentuk temuan otomatis saat finalisasi</label>
          <label className="sa-chk"><input type="checkbox" disabled={!can} checked={!!f.rtl.independent_verify} onChange={e => set('rtl', { independent_verify: e.target.checked })} /> Verifikator RTL harus berbeda dari pengaju</label>
          {can && <button className="btn" onClick={() => save('rtl')}>Simpan RTL</button>}
          <div className="sa-3">
            <label>Kelengkapan pengkajian min. (%)<input className="field" type="number" disabled={!can} value={f.rules.completeness_min} onChange={e => set('rules', { completeness_min: +e.target.value })} /></label>
            <label>Jendela pengkajian awal (jam)<input className="field" type="number" disabled={!can} value={f.rules.admit_window_h} onChange={e => set('rules', { admit_window_h: +e.target.value })} /></label>
            <label>Jendela sebelum pulang (jam)<input className="field" type="number" disabled={!can} value={f.rules.discharge_window_h} onChange={e => set('rules', { discharge_window_h: +e.target.value })} /></label>
          </div>
          {can && <button className="btn" onClick={() => save('rules')}>Simpan aturan mesin</button>}
        </div>
      </section>
    </div>
  );
}

function Units({ d, onSaved }) {
  const toast = useToast();
  const [qq, setQ] = useState(''); const [type, setType] = useState('');
  const can = d.me.instrument;
  const list = useMemo(() => d.units.filter(u => (!type || u.type === type) && (!qq || u.name.toLowerCase().includes(qq.toLowerCase()))), [d, qq, type]);
  const save = async (u, patch) => { try { await api('/api/mpp/sak', 'POST', { action: 'unit', key: u.key, ...patch }); onSaved(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const on = d.units.filter(u => u.enabled).length;
  return (
    <section className="card mp-card">
      <header className="mp-card-h"><h3><Building2 size={17} aria-hidden="true" /> Unit layanan yang dievaluasi ({on}/{d.units.length})</h3>
        <label className="field kp-search sa-search"><Search size={16} aria-hidden="true" /><input type="search" value={qq} onChange={e => setQ(e.target.value)} placeholder="Cari unit…" aria-label="Cari unit" /></label></header>
      <div className="seg sa-seg sm">{[['', 'Semua'], ['IGD', 'IGD'], ['RJ', 'Rawat Jalan'], ['RI', 'Rawat Inap']].map(([v, l]) => <button key={v} className={type === v ? 'on' : ''} onClick={() => setType(v)}>{l}</button>)}</div>
      <p className="muted small">Satu master instrumen SAK A dipetakan ke semua unit (bukan 14 formulir terpisah). Kolom "Worksheet asal" menautkan unit ke worksheet workbook sumber.</p>
      <div className="sa-units">
        {list.map(u => (
          <div key={u.key} className={`sa-unit${u.enabled ? '' : ' off'}`}>
            <label className="sa-switch"><input type="checkbox" disabled={!can} checked={u.enabled} onChange={e => save(u, { enabled: e.target.checked })} aria-label={`Evaluasi ${u.name}`} /><i /></label>
            <span className="sa-unit-t"><b>{u.name}</b><small><TypeTag t={u.type} /> {u.sub}</small></span>
            <select className="field sa-sel" disabled={!can} value={u.sheet} onChange={e => save(u, { sheet: e.target.value })} aria-label="Worksheet asal">{SHEETS.map(s => <option key={s} value={s}>{s || '— worksheet —'}</option>)}</select>
          </div>
        ))}
      </div>
    </section>
  );
}
