'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Target, ShieldCheck, ClipboardCheck, Ban, SlidersHorizontal, Plus, History, Route, Info } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '@/components/ui';
import { useCan, ReadOnlyBadge } from '@/components/Shell';
import { MppHero, CARE, fmtD, Skel } from './common';

const TABS = [['targets', 'Expected LOS', Target], ['criteria', 'Kriteria skrining', ShieldCheck], ['claims', 'Checklist klaim', ClipboardCheck], ['barriers', 'Kategori hambatan', Ban], ['settings', 'Ambang & metode', SlidersHorizontal]];
const SCOPE = { ICD: 'Kelompok diagnosis (ICD-10)', CARE: 'Jenis perawatan', DEFAULT: 'Default' };

export default function Config() {
  const toast = useToast();
  const write = useCan('svc.mpp.config').write;
  const [tab, setTab] = useState('targets');
  const [d, setD] = useState(null);
  const [modal, setModal] = useState(null);
  const load = useCallback(async () => { try { setD(await api('/api/mpp/config')); } catch (e) { toast('Gagal memuat', e.message, 'danger'); } }, [toast]);
  useEffect(() => { load(); }, [load]);
  const save = async (payload, msg) => { try { await api('/api/mpp/config', 'POST', payload); toast('Tersimpan', msg, 'ok'); setModal(null); load(); return true; } catch (e) { toast('Gagal', e.message, 'danger'); return false; } };
  if (!d) return <div className="mp"><MppHero title="Konfigurasi MPP" active="svc.mpp.config" /><Skel n={5} h={60} /></div>;
  const latest = Object.values(d.targets.reduce((m, t) => { if (!m[t.code]) m[t.code] = t; return m; }, {}));

  return (
    <div className="mp">
      <MppHero title="Konfigurasi MPP" active="svc.mpp.config" sub="Master konfigurasi terpisah dari transaksi: setiap aturan memiliki versi & masa berlaku sehingga histori perhitungan lama tetap dapat ditelusuri (BR-005/006). Nilai bawaan adalah contoh — wajib disahkan pemilik proses."
        right={<ReadOnlyBadge code="svc.mpp.config" />}>
        <nav className="mp-chips" role="tablist">{TABS.map(([k, l, I]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><I size={14} />{l}</button>)}</nav>
      </MppHero>

      {tab === 'targets' && (
        <section className="card mp-card">
          <header className="mp-card-h"><h3><Target size={17} /> Master Expected LOS</h3>{write && <button className="btn sm primary" onClick={() => setModal({ t: 'target' })}><Plus size={14} /> Target</button>}</header>
          <div className="mp-srcnote"><Info size={15} /> Urutan penentuan: <b>Clinical Pathway aktif</b> (target LOS dari <Link href="/clinical-pathway">master CP</Link>) → kelompok diagnosis → jenis perawatan → default. Mengubah target = membuat versi baru.</div>
          {!!d.pathways.length && <><h4 className="mp-h4"><Route size={14} /> Dari Clinical Pathway (dibaca, tidak diduplikasi)</h4>
            <ul className="mp-cfg">{d.pathways.map(p => <li key={p.code}><span className="mp-bm"><b>{p.code} · {p.name}</b><small>v{p.version} · ICD {p.icd10_codes.join(', ') || '—'}</small></span><span className="mp-big">{p.target_los}<small> hr</small></span></li>)}</ul></>}
          <h4 className="mp-h4">Target MPP</h4>
          <ul className="mp-cfg">{latest.map(t => {
            const versions = d.targets.filter(x => x.code === t.code);
            return (
              <li key={t.id} className={t.is_active ? '' : 'off'}>
                <span className="mp-bm"><b>{t.label} <code>{t.code}</code></b>
                  <small>{SCOPE[t.scope]}{t.scope === 'ICD' ? ` · ${t.icd_prefixes.join(', ')}` : t.scope === 'CARE' ? ` · ${t.care_types.map(c => CARE[c] || c).join(', ')}` : ''}</small>
                  <small>Sumber: {t.source} · v{t.version} berlaku {fmtD(t.effective_from)}{t.effective_to ? ` s.d. ${fmtD(t.effective_to)}` : ''}{t.verified ? ' · disahkan' : ' · belum disahkan'}</small></span>
                <span className="mp-big">{t.expected_los}<small> hr</small></span>
                <span className="row" style={{ flexWrap: 'nowrap' }}>
                  {versions.length > 1 && <button className="btn sm" onClick={() => setModal({ t: 'hist', list: versions })} title="Riwayat versi"><History size={14} /> {versions.length}</button>}
                  {write && <button className="btn sm" onClick={() => setModal({ t: 'target', cur: t })}>Versi baru</button>}
                  {write && <button className="btn sm" onClick={() => save({ kind: 'target_toggle', id: t.id, is_active: !t.is_active }, t.is_active ? 'Target dinonaktifkan.' : 'Target diaktifkan.')}>{t.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button>}</span>
              </li>);
          })}</ul>
        </section>
      )}

      {tab === 'criteria' && (
        <section className="card mp-card">
          <header className="mp-card-h"><h3><ShieldCheck size={17} /> Kriteria skrining</h3>{write && <button className="btn sm primary" onClick={() => setModal({ t: 'crit' })}><Plus size={14} /> Kriteria manual</button>}</header>
          <p className="mp-note">Skor = jumlah bobot kriteria terpenuhi. Risiko SEDANG ≥ {d.settings.screening.medium}, TINGGI ≥ {d.settings.screening.high}. Versi rule saat ini: v{d.settings.screening._v}. <b>AUTO</b> dihitung dari data sumber; <b>MANUAL</b> dinilai MPP.</p>
          <ul className="mp-cfg">{d.criteria.map(c => (
            <li key={c.code} className={c.is_active ? '' : 'off'}>
              <span className={`mp-pill ${c.kind === 'AUTO' ? 'mp-c-act' : 'mp-c-mon'}`}>{c.kind}</span>
              <span className="mp-bm"><b>{c.label}</b><small>{c.domain} · {c.description}{Object.keys(c.params || {}).length ? ` · parameter ${JSON.stringify(c.params)}` : ''}</small></span>
              <span className="mp-big">+{c.weight}</span>
              {write && <button className="btn sm" onClick={() => setModal({ t: 'crit', cur: c })}>Ubah</button>}
            </li>))}</ul>
        </section>
      )}

      {tab === 'claims' && (
        <section className="card mp-card">
          <header className="mp-card-h"><h3><ClipboardCheck size={17} /> Checklist claim readiness</h3>{write && <button className="btn sm primary" onClick={() => setModal({ t: 'claim' })}><Plus size={14} /> Item</button>}</header>
          <p className="mp-note">Item ber-aturan diperiksa otomatis dari modul sumber (Pendaftaran, EHR, Penunjang, Farmasi, CP). Item tanpa aturan dikonfirmasi manual oleh pemilik dokumen/Casemix.</p>
          <ul className="mp-cfg">{d.claims.map(c => (
            <li key={c.code} className={c.is_active ? '' : 'off'}>
              <span className={`mp-pill ${c.rule ? 'mp-c-act' : 'mp-c-mon'}`}>{c.rule ? 'AUTO' : 'MANUAL'}</span>
              <span className="mp-bm"><b>{c.label}</b><small>Pemilik: {c.owner || '—'} · {c.required ? 'Wajib' : 'Opsional'}{c.payer_scope === 'JKN' ? ' · khusus JKN' : ''}</small></span>
              {write && <button className="btn sm" onClick={() => setModal({ t: 'claim', cur: c })}>Ubah</button>}
            </li>))}</ul>
        </section>
      )}

      {tab === 'barriers' && (
        <section className="card mp-card">
          <header className="mp-card-h"><h3><Ban size={17} /> Kategori hambatan</h3>{write && <button className="btn sm primary" onClick={() => setModal({ t: 'bar' })}><Plus size={14} /> Kategori</button>}</header>
          <ul className="mp-cfg">{d.barriers.map(c => (
            <li key={c.code} className={c.is_active ? '' : 'off'}>
              <span className="mp-bm"><b>{c.label} <code>{c.code}</code></b><small>Pemilik umum: {c.owner_hint || '—'}{c.is_discharge ? ' · hambatan pemulangan' : ''}</small></span>
              {write && <button className="btn sm" onClick={() => setModal({ t: 'bar', cur: c })}>Ubah</button>}
            </li>))}</ul>
        </section>
      )}

      {tab === 'settings' && <Settings s={d.settings} write={write} save={save} />}

      {modal?.t === 'target' && <TargetModal cur={modal.cur} care={d.care_types} onClose={() => setModal(null)} save={save} />}
      {modal?.t === 'hist' && <Modal title="Riwayat versi target" onClose={() => setModal(null)}><ul className="mp-hist-l">{modal.list.map(v => <li key={v.id}><b>v{v.version} · {v.expected_los} hari</b><small>{fmtD(v.effective_from)} – {v.effective_to ? fmtD(v.effective_to) : 'sekarang'} · {v.source}{v.created_by_name ? ` · ${v.created_by_name}` : ''}</small></li>)}</ul></Modal>}
      {modal?.t === 'crit' && <CritModal cur={modal.cur} onClose={() => setModal(null)} save={save} />}
      {modal?.t === 'claim' && <ClaimModal cur={modal.cur} onClose={() => setModal(null)} save={save} />}
      {modal?.t === 'bar' && <BarModal cur={modal.cur} onClose={() => setModal(null)} save={save} />}
    </div>
  );
}

function Settings({ s, write, save }) {
  const [sc, setSc] = useState(s.screening); const [los, setLos] = useState(s.los); const [tk, setTk] = useState(s.task);
  return (
    <div className="mp-grid">
      <section className="card mp-card"><header className="mp-card-h"><h3>Ambang skrining</h3><small className="muted">v{s.screening._v}</small></header>
        <fieldset disabled={!write} className="mp-form">
          <label>Skor minimal risiko SEDANG<input type="number" className="field" value={sc.medium} onChange={e => setSc({ ...sc, medium: e.target.value })} /></label>
          <label>Skor minimal risiko TINGGI<input type="number" className="field" value={sc.high} onChange={e => setSc({ ...sc, high: e.target.value })} /></label>
          <label>Batas validasi case (jam)<input type="number" className="field" value={sc.overdue_hours} onChange={e => setSc({ ...sc, overdue_hours: e.target.value })} /></label>
          {write && <button type="button" className="btn primary" onClick={() => save({ kind: 'setting', key: 'screening', value: sc }, 'Ambang skrining tersimpan (versi baru).')}>Simpan</button>}
        </fieldset></section>
      <section className="card mp-card"><header className="mp-card-h"><h3>Metode & alert LOS</h3><small className="muted">v{s.los._v}</small></header>
        <fieldset disabled={!write} className="mp-form">
          <label>Metode hitung LOS<select className="field" value={los.method} onChange={e => setLos({ ...los, method: e.target.value })}><option value="MIDNIGHT">Pergantian tengah malam (tgl pulang − tgl masuk)</option><option value="HOURS">Jam / 24 (dibulatkan ke atas)</option></select></label>
          <label>Peringatan pada (% Expected LOS)<input type="number" className="field" value={los.warn_pct} onChange={e => setLos({ ...los, warn_pct: e.target.value })} /></label>
          <label>Eskalasi bila lewat target (hari)<input type="number" className="field" value={los.escalate_days} onChange={e => setLos({ ...los, escalate_days: e.target.value })} /></label>
          <label>Expected LOS default (hari)<input type="number" className="field" value={los.default_los} onChange={e => setLos({ ...los, default_los: e.target.value })} /></label>
          {write && <button type="button" className="btn primary" onClick={() => save({ kind: 'setting', key: 'los', value: los }, 'Pengaturan LOS tersimpan (versi baru).')}>Simpan</button>}
        </fieldset></section>
      <section className="card mp-card"><header className="mp-card-h"><h3>Tugas</h3><small className="muted">v{s.task._v}</small></header>
        <fieldset disabled={!write} className="mp-form">
          <label>Tenggat default (jam)<input type="number" className="field" value={tk.default_due_hours} onChange={e => setTk({ ...tk, default_due_hours: e.target.value })} /></label>
          {write && <button type="button" className="btn primary" onClick={() => save({ kind: 'setting', key: 'task', value: tk }, 'Pengaturan tugas tersimpan.')}>Simpan</button>}
        </fieldset></section>
    </div>
  );
}
function TargetModal({ cur, care, onClose, save }) {
  const [f, setF] = useState(() => cur ? { code: cur.code, label: cur.label, scope: cur.scope, icd_prefixes: cur.icd_prefixes.join(', '), care_types: cur.care_types, expected_los: cur.expected_los, source: cur.source, effective_from: new Date().toISOString().slice(0, 10), verified: cur.verified, note: '' }
    : { code: '', label: '', scope: 'ICD', icd_prefixes: '', care_types: [], expected_los: 5, source: 'Kebijakan internal RS', effective_from: new Date().toISOString().slice(0, 10), verified: false, note: '' });
  return (
    <Modal title={cur ? `Versi baru: ${cur.label}` : 'Target Expected LOS'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={() => save({ kind: 'target', ...f }, cur ? 'Versi baru target tersimpan.' : 'Target ditambahkan.')}>Simpan</button></>}>
      <div className="mp-frow"><label>Kode<input className="field" value={f.code} disabled={!!cur} onChange={e => setF({ ...f, code: e.target.value })} placeholder="ICD-PNEU" /></label>
        <label>Cakupan<select className="field" value={f.scope} disabled={!!cur} onChange={e => setF({ ...f, scope: e.target.value })}>{Object.entries(SCOPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></div>
      <label>Nama<input className="field" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} /></label>
      {f.scope === 'ICD' && <label>Awalan kode ICD-10 (pisahkan koma)<input className="field" value={f.icd_prefixes} onChange={e => setF({ ...f, icd_prefixes: e.target.value })} placeholder="J18, J15" /></label>}
      {f.scope === 'CARE' && <div className="mp-chk-grid">{care.map(c => <label key={c} className="mp-check"><input type="checkbox" checked={f.care_types.includes(c)} onChange={e => setF({ ...f, care_types: e.target.checked ? [...f.care_types, c] : f.care_types.filter(x => x !== c) })} /> {CARE[c] || c}</label>)}</div>}
      <div className="mp-frow"><label>Expected LOS (hari)<input type="number" min={1} className="field" value={f.expected_los} onChange={e => setF({ ...f, expected_los: e.target.value })} /></label>
        <label>Berlaku mulai<input type="date" className="field" value={f.effective_from} onChange={e => setF({ ...f, effective_from: e.target.value })} /></label></div>
      <label>Sumber (pedoman/SK/PPK)<input className="field" value={f.source} onChange={e => setF({ ...f, source: e.target.value })} /></label>
      <label className="mp-check"><input type="checkbox" checked={f.verified} onChange={e => setF({ ...f, verified: e.target.checked })} /> Sudah disahkan pemilik proses</label>
    </Modal>
  );
}
function CritModal({ cur, onClose, save }) {
  const [f, setF] = useState(() => ({ code: cur?.code || '', label: cur?.label || '', domain: cur?.domain || 'SOSIAL', weight: cur?.weight ?? 1, description: cur?.description || '', is_active: cur ? cur.is_active : true, params: cur?.params || {} }));
  const auto = cur?.kind === 'AUTO';
  return (
    <Modal title={cur ? `Ubah kriteria: ${cur.label}` : 'Kriteria manual'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={() => save({ kind: 'criterion', ...f }, 'Kriteria tersimpan (versi rule baru).')}>Simpan</button></>}>
      <div className="mp-frow"><label>Kode<input className="field" value={f.code} disabled={!!cur} onChange={e => setF({ ...f, code: e.target.value })} /></label>
        <label>Domain<select className="field" value={f.domain} onChange={e => setF({ ...f, domain: e.target.value })}>{['KLINIS', 'LOS', 'SOSIAL', 'ADMINISTRASI', 'PULANG', 'UTILISASI'].map(x => <option key={x}>{x}</option>)}</select></label></div>
      <label>Nama<input className="field" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} /></label>
      <label>Keterangan<input className="field" value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
      <div className="mp-frow"><label>Bobot<input type="number" min={0} max={10} className="field" value={f.weight} onChange={e => setF({ ...f, weight: e.target.value })} /></label>
        <label className="mp-check"><input type="checkbox" checked={f.is_active} onChange={e => setF({ ...f, is_active: e.target.checked })} /> Aktif</label></div>
      {auto && Object.keys(f.params).map(k => <label key={k}>Parameter: {k}<input className="field" value={Array.isArray(f.params[k]) ? f.params[k].join(', ') : f.params[k]} onChange={e => setF({ ...f, params: { ...f.params, [k]: Array.isArray(f.params[k]) ? e.target.value.split(/\s*,\s*/).filter(Boolean) : Number(e.target.value) || e.target.value } })} /></label>)}
    </Modal>
  );
}
function ClaimModal({ cur, onClose, save }) {
  const [f, setF] = useState(() => ({ code: cur?.code || '', label: cur?.label || '', owner: cur?.owner || '', required: cur ? cur.required : true, payer_scope: cur?.payer_scope || 'ALL', is_active: cur ? cur.is_active : true }));
  return (
    <Modal title={cur ? `Ubah item: ${cur.label}` : 'Item checklist manual'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={() => save({ kind: 'claim_item', ...f }, 'Item checklist tersimpan.')}>Simpan</button></>}>
      <div className="mp-frow"><label>Kode<input className="field" value={f.code} disabled={!!cur} onChange={e => setF({ ...f, code: e.target.value })} /></label><label>Pemilik dokumen<input className="field" value={f.owner} onChange={e => setF({ ...f, owner: e.target.value })} /></label></div>
      <label>Nama item<input className="field" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} /></label>
      <div className="mp-frow"><label className="mp-check"><input type="checkbox" checked={f.required} onChange={e => setF({ ...f, required: e.target.checked })} /> Wajib</label>
        <label className="mp-check"><input type="checkbox" checked={f.payer_scope === 'JKN'} onChange={e => setF({ ...f, payer_scope: e.target.checked ? 'JKN' : 'ALL' })} /> Khusus JKN</label>
        <label className="mp-check"><input type="checkbox" checked={f.is_active} onChange={e => setF({ ...f, is_active: e.target.checked })} /> Aktif</label></div>
    </Modal>
  );
}
function BarModal({ cur, onClose, save }) {
  const [f, setF] = useState(() => ({ code: cur?.code || '', label: cur?.label || '', owner_hint: cur?.owner_hint || '', is_discharge: !!cur?.is_discharge, is_active: cur ? cur.is_active : true }));
  return (
    <Modal title={cur ? `Ubah kategori: ${cur.label}` : 'Kategori hambatan'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={() => save({ kind: 'barrier_cat', ...f }, 'Kategori tersimpan.')}>Simpan</button></>}>
      <div className="mp-frow"><label>Kode<input className="field" value={f.code} disabled={!!cur} onChange={e => setF({ ...f, code: e.target.value })} /></label><label>Pemilik umum<input className="field" value={f.owner_hint} onChange={e => setF({ ...f, owner_hint: e.target.value })} /></label></div>
      <label>Nama kategori<input className="field" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} /></label>
      <div className="mp-frow"><label className="mp-check"><input type="checkbox" checked={f.is_discharge} onChange={e => setF({ ...f, is_discharge: e.target.checked })} /> Hambatan pemulangan</label>
        <label className="mp-check"><input type="checkbox" checked={f.is_active} onChange={e => setF({ ...f, is_active: e.target.checked })} /> Aktif</label></div>
    </Modal>
  );
}
