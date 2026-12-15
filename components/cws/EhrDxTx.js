'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, History, Plus, Search, Star, Stethoscope, Syringe, Trash2, X } from 'lucide-react';
import { api, fmtDate, fmtTime } from '@/lib/client';
import { Modal } from '../ui';

/* Diagnosa & Tindakan (v0.95.0) — satu form untuk diagnosa ICD-10 dan tindakan ICD-9-CM, dengan:
   - "Sering Anda gunakan": diagnosa/tindakan yang paling sering dicatat pengguna yang sedang login,
   - Riwayat kunjungan sebelumnya yang bisa disalin ke kunjungan aktif (server memvalidasi ulang tiap kode),
   - konfirmasi alasan klinis bila kode di luar master / tidak sesuai jenis kelamin atau usia (aturan CWS-DX-EDIT). */
const PROC = 'ICD-9-CM';
const sysOf = x => ((x.code_system || x.system) === PROC ? PROC : 'ICD-10');
const keyOf = x => `${sysOf(x)}:${x.code}`;
const CLASS = { AMB: 'Rawat jalan', EMER: 'IGD', IMP: 'Rawat inap' };
const TYPES = [['all', 'Semua'], ['icd10', 'Diagnosa'], ['icd9', 'Tindakan']];

export function DiagnosaTindakan({ d, id, reload, toast, can }) {
  const rows = d.diagnoses || [];
  const dx = rows.filter(x => sysOf(x) !== PROC), px = rows.filter(x => sysOf(x) === PROC);
  const have = useMemo(() => new Set(rows.map(keyOf)), [rows]);
  const hasPrimary = dx.some(x => x.rank === 'primary');
  const [term, setTerm] = useState('');
  const [type, setType] = useState('all');
  const [res, setRes] = useState(null);
  const [rank, setRank] = useState(hasPrimary ? 'secondary' : 'primary');
  const [freq, setFreq] = useState(null);
  const [hist, setHist] = useState(null);
  const [sel, setSel] = useState(() => new Set());
  const [open, setOpen] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null);
  useEffect(() => { setRank(hasPrimary ? 'secondary' : 'primary'); }, [hasPrimary]);

  // Pencarian otomatis saat mengetik (debounce); satu kolom untuk diagnosa & tindakan
  useEffect(() => {
    const t = term.trim();
    if (t.length < 2) { setRes(null); return undefined; }
    let live = true;
    const h = setTimeout(() => api(`/api/cws/dx/search?q=${encodeURIComponent(t)}&type=${type}`, 'GET', undefined, { background: true })
      .then(r => live && setRes(r)).catch(() => live && setRes({ diagnoses: [], procedures: [] })), 250);
    return () => { live = false; clearTimeout(h); };
  }, [term, type]);

  // "Sering digunakan" milik pengguna ini & riwayat kunjungan sebelumnya
  useEffect(() => {
    if (!can.cppt) return;
    api('/api/cws/dx/frequent', 'GET', undefined, { background: true }).then(setFreq).catch(() => setFreq({ diagnoses: [], procedures: [] }));
    api(`/api/cws/encounters/${id}/dx-history`, 'GET', undefined, { background: true })
      .then(r => { setHist(r); setOpen(new Set(r.encounters.slice(0, 1).map(e => e.encounter_id))); }).catch(() => setHist({ encounters: [] }));
  }, [id, can.cppt]);

  /* Kirim satu diagnosa/tindakan; bila server meminta konfirmasi (CWS-DX-EDIT) tampilkan dialog alasan klinis */
  const post = useCallback(async (x, extra = {}, rk = 'secondary') => {
    const proc = sysOf(x) === PROC;
    const url = `/api/cws/encounters/${id}/${proc ? 'procedures' : 'diagnoses'}`;
    const body = proc ? { code: x.code, display: x.display, ...extra } : { code: x.code, display: x.display, rank: rk, ...extra };
    setBusy(true);
    try {
      const r = await api(url, 'POST', body);
      toast(r?.queued ? 'Disimpan di perangkat' : proc ? 'Tindakan ditambahkan' : rk === 'primary' ? 'Diagnosa utama ditetapkan' : 'Diagnosa ditambahkan', r?.queued ? `${x.code} akan dikirim saat online.` : `${x.code} ${x.display}`);
      if (!proc && rk === 'primary') setRank('secondary');
      setTerm(''); setRes(null); reload();
    } catch (e) {
      if (e.code === 'CWS-DX-EDIT') setAsk({ title: `Konfirmasi ${x.code}`, intro: e.message, items: [x], min: 10, label: 'Alasan klinis (min. 10 karakter)', cta: 'Simpan dengan alasan',
        run: reason => post(x, { confirm_edit: true, edit_reason: reason }, rk) });
      else toast('Gagal', e.message, 'danger');
    } finally { setBusy(false); }
  }, [id, reload, toast]);

  function remove(x) {
    setAsk({ title: `Hapus ${x.code}?`, intro: `${x.code} ${x.display} akan ditandai salah input dan tidak lagi tampil di episode ini.`, items: [], min: 1, label: 'Alasan penghapusan', cta: 'Hapus', danger: true,
      run: async reason => { try { await api(`/api/cws/diagnoses/${x.id}`, 'DELETE', { reason }); toast('Dihapus', `${x.code} ${x.display}`); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } } });
  }

  /* Salin dari riwayat → kunjungan aktif. Item yang perlu alasan klinis dikumpulkan lalu dikonfirmasi sekaligus. */
  const copy = useCallback(async (ids, extra = {}) => {
    if (!ids.length) return;
    setBusy(true);
    try {
      const r = await api(`/api/cws/encounters/${id}/dx-copy`, 'POST', { ids, ...extra });
      const why = [...new Set(r.skipped.map(s => s.reason))].join(' ');
      if (r.added.length) toast('Disalin ke kunjungan ini', `${r.added.length} item ditambahkan${r.skipped.length ? `, ${r.skipped.length} dilewati. ${why}` : '.'}`, 'ok');
      else if (r.skipped.length) toast('Tidak ada yang disalin', why, 'warn');
      const done = new Set([...r.added, ...r.skipped].map(x => x.id));
      setSel(s => new Set([...s].filter(k => !done.has(k))));
      if (r.added.length) reload();
      if (r.confirm.length) setAsk({ title: `Konfirmasi ${r.confirm.length} kode`, intro: 'Kode berikut perlu alasan klinis sebelum disalin. Satu alasan berlaku untuk semuanya.', items: r.confirm, notes: true, min: 10, label: 'Alasan klinis (min. 10 karakter)', cta: 'Salin dengan alasan',
        run: reason => copy(r.confirm.map(x => x.id), { confirm_edit: true, edit_reason: reason }) });
    } catch (e) { toast('Gagal menyalin', e.message, 'danger'); } finally { setBusy(false); }
  }, [id, reload, toast]);

  const toggle = rid => setSel(s => { const n = new Set(s); n.has(rid) ? n.delete(rid) : n.add(rid); return n; });
  const toggleOpen = eid => setOpen(s => { const n = new Set(s); n.has(eid) ? n.delete(eid) : n.add(eid); return n; });
  const addable = e => e.items.filter(i => !have.has(keyOf(i)));

  const list = can.cppt && <>
    <section className="ehr-card dt-form">
      <header><h3><Stethoscope size={16} /> Tambah Diagnosa & Tindakan</h3><small className="muted">Satu form: diagnosa ICD-10 dan tindakan ICD-9-CM</small></header>
      <div className="dt-bar">
        <div className="seg dt-seg" role="tablist" aria-label="Jenis kode">{TYPES.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={type === k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{l}</button>)}</div>
        <label className="dt-rank">Catat diagnosa sebagai
          <select value={rank} onChange={e => setRank(e.target.value)} aria-label="Jenis diagnosa"><option value="primary">Diagnosa utama</option><option value="secondary">Diagnosa sekunder</option></select></label>
      </div>
      <label className="search-box dt-search"><Search size={16} aria-hidden="true" />
        <input value={term} onChange={e => setTerm(e.target.value)} placeholder="Ketik kode atau nama: diagnosa (A09, demam berdarah) atau tindakan (96.04, pasang infus)…" aria-label="Cari diagnosa atau tindakan" />
        {term && <button type="button" className="dt-x" aria-label="Hapus pencarian" onClick={() => { setTerm(''); setRes(null); }}><X size={14} /></button>}</label>
      {res && <div className="dt-res">
        {type !== 'icd9' && <PickGroup title="Diagnosa (ICD-10)" icon={Stethoscope} items={res.diagnoses} have={have} busy={busy} onPick={x => post(x, {}, rank)} />}
        {type !== 'icd10' && <PickGroup title="Tindakan (ICD-9-CM)" icon={Syringe} items={res.procedures} have={have} busy={busy} onPick={x => post(x)} />}
      </div>}
      <div className="dt-freq">
        <h4><Star size={14} aria-hidden="true" /> Sering Anda gunakan <small className="muted">12 bulan terakhir · klik untuk menambahkan</small></h4>
        {!freq ? <p className="muted small">Memuat…</p>
          : !freq.diagnoses.length && !freq.procedures.length ? <p className="muted small">Belum ada data. Daftar ini terisi otomatis dari diagnosa dan tindakan yang Anda catat.</p>
            : <>
              <FreqRow label="Diagnosa" items={freq.diagnoses} have={have} busy={busy} onPick={x => post(x, {}, rank)} />
              <FreqRow label="Tindakan" items={freq.procedures} have={have} busy={busy} onPick={x => post(x)} proc />
            </>}
      </div>
    </section>
  </>;

  return (
    <div className="ehr-stack dt">
      {list}
      <section className="ehr-card">
        <header><h3><Stethoscope size={16} /> Diagnosa & Tindakan Episode Ini</h3><small className="muted">Diagnosa utama wajib sebelum status pulang (resume & klaim)</small></header>
        <h4 className="dt-sub">Diagnosa (ICD-10) <em>{dx.length}</em></h4>
        <ul className="dt-list">{dx.map(x => <li key={x.id} className={`dt-row${x.rank === 'primary' ? ' pri' : ''}`}>
          <span className="code">{x.code}</span>
          <span className="dt-t"><b>{x.display}</b><small className="muted">{x.rank === 'primary' ? 'Diagnosa utama' : 'Sekunder'}{x.kind === 'final' ? ' · Final' : ''} · {x.recorded_by_name || '-'} · {fmtTime(x.created_at)}</small>{x.note && <small className="dt-note">{x.note}</small>}</span>
          {can.cppt && <span className={`dt-acts${x.rank === 'primary' || x._pending ? ' solo' : ''}`}>{x.rank !== 'primary' && !x._pending && <button type="button" className="btn sm" disabled={busy} onClick={() => post(x, {}, 'primary')} title="Jadikan diagnosa utama">Jadikan utama</button>}
            {!x._pending && <button type="button" className="icon-btn" onClick={() => remove(x)} title="Hapus" aria-label={`Hapus ${x.code}`}><Trash2 size={14} /></button>}</span>}
        </li>)}
        {!dx.length && <li className="muted">Belum ada diagnosa.</li>}</ul>
        <h4 className="dt-sub">Tindakan (ICD-9-CM) <em>{px.length}</em></h4>
        <ul className="dt-list">{px.map(x => <li key={x.id} className="dt-row proc">
          <span className="code alt">{x.code}</span>
          <span className="dt-t"><b>{x.display}</b><small className="muted">{x.recorded_by_name || '-'} · {fmtTime(x.created_at)}</small>{x.note && <small className="dt-note">{x.note}</small>}</span>
          {can.cppt && !x._pending && <span className="dt-acts solo"><button type="button" className="icon-btn" onClick={() => remove(x)} title="Hapus" aria-label={`Hapus ${x.code}`}><Trash2 size={14} /></button></span>}
        </li>)}
        {!px.length && <li className="muted">Belum ada tindakan.</li>}</ul>
      </section>
      {can.cppt && <section className="ehr-card dt-hist">
        <header><h3><History size={16} /> Riwayat Kunjungan Sebelumnya</h3><small className="muted">Centang lalu salin ke kunjungan ini. Setiap kode diperiksa ulang oleh sistem.</small></header>
        {!hist ? <p className="muted small">Memuat riwayat…</p>
          : !hist.encounters.length ? <p className="muted small">Belum ada diagnosa atau tindakan di kunjungan sebelumnya.</p>
            : <div className="dt-encs">{hist.encounters.map(e => {
              const n = addable(e).length, isOpen = open.has(e.encounter_id);
              return <div key={e.encounter_id} className={`dt-enc${isOpen ? ' open' : ''}`}>
                <div className="dt-enc-h">
                  <button type="button" className="dt-enc-t" onClick={() => toggleOpen(e.encounter_id)} aria-expanded={isOpen}>
                    {isOpen ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                    <b>{e.encounter_number}</b><span className="pill-mini">{CLASS[e.encounter_class] || e.encounter_class}</span>
                    <span className="muted small">{e.clinic ? `${e.clinic} · ` : ''}{fmtDate(e.at)} · {e.items.length} item</span></button>
                  <button type="button" className="btn sm" disabled={busy || !n} onClick={() => copy(addable(e).map(i => i.id))} title={n ? 'Salin semua yang belum ada' : 'Semua sudah ada di kunjungan ini'}><Copy size={14} /> Salin semua{n ? ` (${n})` : ''}</button>
                </div>
                {isOpen && <ul className="dt-hlist">{e.items.map(i => {
                  const there = have.has(keyOf(i)), proc = sysOf(i) === PROC;
                  return <li key={i.id}><label className={`dt-hrow${there ? ' there' : ''}`}>
                    <input type="checkbox" disabled={there} checked={!there && sel.has(i.id)} onChange={() => toggle(i.id)} aria-label={`Pilih ${i.code}`} />
                    <span className={`code${proc ? ' alt' : ''}`}>{i.code}</span>
                    <span className="dt-t"><b>{i.display}</b><small className="muted">{proc ? 'Tindakan' : i.rank === 'primary' ? 'Diagnosa utama' : 'Diagnosa'}{i.kind === 'final' ? ' · Final' : ''}{i.recorded_by_name ? ` · ${i.recorded_by_name}` : ''}</small></span>
                    {there && <span className="pill-mini ok"><Check size={11} aria-hidden="true" /> Sudah ada</span>}
                  </label></li>;
                })}</ul>}
              </div>;
            })}</div>}
        {sel.size > 0 && <div className="dt-copybar" role="status"><span><b>{sel.size}</b> dipilih</span>
          <button type="button" className="btn" onClick={() => setSel(new Set())}>Batal pilih</button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => copy([...sel])}><Copy size={14} /> Salin ke kunjungan ini</button></div>}
      </section>}
      {ask && <AskReason ask={ask} onClose={() => setAsk(null)} />}
    </div>
  );
}

function PickGroup({ title, icon: I, items, have, busy, onPick }) {
  return <div className="dt-grp"><h5><I size={13} aria-hidden="true" /> {title} <em>{items.length}</em></h5>
    {items.length ? <ul className="dt-pick">{items.map((x, i) => {
      const there = have.has(keyOf(x));
      return <li key={x.code + i}><button type="button" disabled={there || busy} onClick={() => onPick(x)}>
        <span className={`code${sysOf(x) === PROC ? ' alt' : ''}`}>{x.code}</span>
        <span className="dt-t"><b>{x.display}</b>{x.hint && <small className="muted">Master Tindakan: {x.hint}</small>}</span>
        <small className="muted dt-src">{x.src === 'klinis' ? 'Diagnosa klinis' : x.src}</small>
        {there ? <span className="pill-mini ok"><Check size={11} aria-hidden="true" /> Sudah ada</span> : <Plus size={14} aria-hidden="true" />}
      </button></li>;
    })}</ul> : <p className="muted small dt-none">Tidak ditemukan.</p>}</div>;
}

function FreqRow({ label, items, have, busy, onPick, proc }) {
  if (!items.length) return null;
  return <div className="dt-frow"><span className="dt-flbl">{label}</span><div className="dt-chips">{items.map(x => {
    const there = have.has(keyOf(x));
    return <button key={x.code} type="button" className={`dt-chip${proc ? ' proc' : ''}${there ? ' there' : ''}`} disabled={there || busy} onClick={() => onPick(x)}
      title={`${x.code} ${x.display} — dicatat ${x.n}× · terakhir ${fmtDate(x.last_at)}`}>
      <b>{x.code}</b><span>{x.display}</span><em>{there ? <Check size={12} aria-label="Sudah ada" /> : `${x.n}×`}</em></button>;
  })}</div></div>;
}

/* Dialog alasan: dipakai untuk konfirmasi kode (alasan klinis) dan penghapusan */
function AskReason({ ask, onClose }) {
  const [reason, setReason] = useState('');
  const ok = reason.trim().length >= ask.min;
  const go = () => { if (!ok) return; onClose(); ask.run(reason.trim()); };
  return <Modal title={ask.title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className={`btn ${ask.danger ? 'danger' : 'primary'}`} disabled={!ok} onClick={go}>{ask.cta}</button></>}>
    <p className="dt-intro">{ask.intro}</p>
    {ask.items?.length > 0 && <ul className="dt-ask">{ask.items.map(x => <li key={x.id || x.code}><span className={`code${sysOf(x) === PROC ? ' alt' : ''}`}>{x.code}</span><span>{x.display}{ask.notes && x.message ? <small className="muted">{x.message}</small> : null}</span></li>)}</ul>}
    <label className="dt-reason">{ask.label}<textarea rows={3} value={reason} onChange={e => setReason(e.target.value)} autoFocus /></label>
  </Modal>;
}
