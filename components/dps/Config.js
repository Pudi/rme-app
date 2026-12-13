'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, Plus, SlidersHorizontal } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { DPS_DOMAINS, READY_DOMAINS, CX_LABEL } from '@/lib/dps-const';

/* Konfigurasi Pemulangan: pengaturan umum + aturan skrining berversi (bab 6.5). Mengubah aturan = membuat versi baru, riwayat tidak ditimpa. */
export default function Config() {
  const toast = useToast();
  const W = useCan('svc.pulang.config').write;
  const [d, setD] = useState(null);
  const [s, setS] = useState(null);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api('/api/dps/config').then(x => { setD(x); setS(x.settings); }).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  if (!d || !s) return <div className="dps-page"><p className="muted">Memuat…</p></div>;
  const latest = Object.values(d.rules.reduce((m, r) => (m[r.code] && m[r.code].version > r.version ? m : { ...m, [r.code]: r }), {}));
  const saveS = async () => { try { await api('/api/dps/config', 'POST', { kind: 'settings', settings: s }); toast('Pengaturan tersimpan'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const setAge = (i, j, v) => setS(x => ({ ...x, age_groups: x.age_groups.map((g, k) => (k === i ? g.map((y, z) => (z === j ? (j >= 2 ? Number(v) : v) : y)) : g)) }));
  return (
    <div className="dps-page">
      <section className="dps-hero compact">
        <div className="dps-hero-top">
          <Link className="btn dps-ghost" href="/pemulangan" aria-label="Kembali"><ArrowLeft size={16} /></Link>
          <div className="dps-hero-t"><small>Pemulangan Pasien</small><h2>Konfigurasi</h2><span>Aturan skrining berversi, kelompok usia, dan syarat kesiapan pulang.</span></div>
        </div>
      </section>
      <section className="card dps-sec">
        <h4><SlidersHorizontal size={16} /> Pengaturan umum</h4>
        <div className="dps-form2">
          <label className="dps-f"><span>Batas waktu skrining (jam sejak masuk)</span><input type="number" min={1} max={168} className="field" disabled={!W} value={s.screening_hours} onChange={e => setS(x => ({ ...x, screening_hours: e.target.value }))} /></label>
          <label className="dps-check"><input type="checkbox" disabled={!W} checked={!!s.require_summary_before_discharge} onChange={e => setS(x => ({ ...x, require_summary_before_discharge: e.target.checked }))} /> Wajib resume pulang final sebelum status pulang disimpan</label>
        </div>
        <div className="dps-f"><span>Domain kesiapan yang wajib</span><div className="dps-chips">{READY_DOMAINS.map(([k, l]) => { const on = s.readiness_required.includes(k); return <button key={k} type="button" disabled={!W} className={on ? 'on' : ''}
          onClick={() => setS(x => ({ ...x, readiness_required: on ? x.readiness_required.filter(y => y !== k) : [...x.readiness_required, k] }))}>{l}</button>; })}</div></div>
        <div className="dps-f"><span>Kelompok usia (hari) — segmentasi operasional</span>
          <div className="dps-ages">{s.age_groups.map((g, i) => <div key={g[0]}><b>{g[1]}</b><input type="number" className="field" disabled={!W} value={g[2]} onChange={e => setAge(i, 2, e.target.value)} aria-label={`${g[1]} dari`} /><span>–</span><input type="number" className="field" disabled={!W} value={g[3]} onChange={e => setAge(i, 3, e.target.value)} aria-label={`${g[1]} sampai`} /></div>)}</div></div>
        {W && <div className="row end"><button className="btn primary" onClick={saveS}><Check size={15} /> Simpan pengaturan</button></div>}
      </section>
      <section className="card dps-sec">
        <h4>Aturan skrining <small>{latest.filter(r => r.active).length} aktif · versi terbaru per kode</small>{W && <button className="btn sm" onClick={() => setEdit({ logic: '{"any":["..."]}', complexity: 'ENHANCED', domains: [], active: true })}><Plus size={14} /> Aturan baru</button>}</h4>
        <ul className="dps-rules">{latest.sort((a, b) => a.code.localeCompare(b.code)).map(r => <li key={r.code} className={r.active ? '' : 'off'}>
          <div><b>{r.name}</b><small><code>{r.code}</code> v{r.version} · {CX_LABEL[r.complexity]} · berlaku {String(r.effective_from).slice(0, 10)}{r.ss_code ? ` · SATUSEHAT ${r.ss_code}` : ''}</small>
            <small className="muted">{r.action} · {r.owner}{r.change_reason ? ` · ${r.change_reason}` : ''}</small><code className="dps-logic">{JSON.stringify(r.logic)}</code></div>
          {W && <button className="btn sm" onClick={() => setEdit({ ...r, logic: JSON.stringify(r.logic), change_reason: '' })}>Versi baru</button>}
        </li>)}</ul>
      </section>
      {edit && <RuleModal r={edit} ss={d.ss_criteria} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} toast={toast} />}
    </div>
  );
}
function RuleModal({ r, ss, onClose, onSaved, toast }) {
  const [f, setF] = useState({ code: r.code || '', name: r.name || '', logic: r.logic, complexity: r.complexity, action: r.action || '', domains: r.domains || [], ss_code: r.ss_code || '', active: r.active !== false, effective_from: '', owner: r.owner || '', change_reason: '' });
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  const save = async () => { try { const x = await api('/api/dps/config', 'POST', { kind: 'rule', ...f }); toast('Aturan tersimpan', `Versi ${x.version}`); onSaved(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return (
    <Modal title={r.code ? `Versi baru — ${r.code}` : 'Aturan skrining baru'} onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan versi</button></>}>
      <div className="dps-form">
        <div className="dps-form2">
          <label className="dps-f"><span>Kode</span><input className="field" disabled={!!r.code} value={f.code} onChange={set('code')} /></label>
          <label className="dps-f"><span>Kompleksitas</span><select className="field" value={f.complexity} onChange={set('complexity')}>{Object.entries(CX_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <label className="dps-f"><span>Nama aturan</span><input className="field" value={f.name} onChange={set('name')} /></label>
        <label className="dps-f"><span>Logika (JSON: any/all/eq/in/and/or atas fakta skrining)</span><textarea className="field mono" rows={3} value={f.logic} onChange={set('logic')} /></label>
        <label className="dps-f"><span>Aksi / alasan pemicu</span><input className="field" value={f.action} onChange={set('action')} /></label>
        <div className="dps-f"><span>Domain asesmen</span><div className="dps-chips">{DPS_DOMAINS.map(([k, l]) => { const on = f.domains.includes(k); return <button key={k} type="button" className={on ? 'on' : ''} onClick={() => setF(x => ({ ...x, domains: on ? x.domains.filter(y => y !== k) : [...x.domains, k] }))}>{l}</button>; })}</div></div>
        <div className="dps-form2">
          <label className="dps-f"><span>Kriteria SATUSEHAT (OC000055)</span><select className="field" value={f.ss_code} onChange={set('ss_code')}><option value="">— tidak dikirim —</option>{Object.entries(ss).filter(([k]) => k !== 'OV000073').map(([k, v]) => <option key={k} value={k}>{k} · {v[1]}</option>)}</select></label>
          <label className="dps-f"><span>Berlaku mulai</span><input type="date" className="field" value={f.effective_from} onChange={set('effective_from')} /></label>
          <label className="dps-f"><span>Pemilik klinis</span><input className="field" value={f.owner} onChange={set('owner')} /></label>
          <label className="dps-check"><input type="checkbox" checked={f.active} onChange={e => setF(x => ({ ...x, active: e.target.checked }))} /> Aktif</label>
        </div>
        <label className="dps-f"><span>Alasan perubahan / dasar pengesahan *</span><input className="field" value={f.change_reason} onChange={set('change_reason')} placeholder="Mis. disahkan Komite Medis rapat 12/2026" /></label>
      </div>
    </Modal>
  );
}
