'use client';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, History, Plus, Search, Star, Stethoscope, Syringe, Trash2, X } from 'lucide-react';
import { api, fmtDate, fmtTime } from '@/lib/client';
import { Modal } from '../ui';

/* Diagnosa & Tindakan (v0.95.0, tampilan dirombak v0.97.0) — satu kolom cari untuk diagnosa ICD-10 dan tindakan ICD-9-CM.
   - Hasil cari bisa dipilih dengan panah + Enter; diagnosa pertama otomatis menjadi diagnosa utama.
   - "Sering dipakai": pintasan milik pengguna yang sedang login; yang sudah tercatat otomatis disembunyikan.
   - Riwayat kunjungan sebelumnya: salin per item atau per kunjungan (server memvalidasi ulang tiap kode).
   - Kode di luar master / tidak sesuai jenis kelamin atau usia tetap meminta alasan klinis (aturan CWS-DX-EDIT). */
const PROC = 'ICD-9-CM';
const sysOf = x => ((x.code_system || x.system) === PROC ? PROC : 'ICD-10');
const keyOf = x => `${sysOf(x)}:${x.code}`;
const CLASS = { AMB: 'Rawat jalan', EMER: 'IGD', IMP: 'Rawat inap' };
const CHIPS = 8;
const wide = () => { try { return window.matchMedia('(min-width: 641px)').matches; } catch { return true; } };

export function DiagnosaTindakan({ d, id, reload, toast, can }) {
  const rows = d.diagnoses || [];
  const dx = rows.filter(x => sysOf(x) !== PROC).sort((a, b) => (b.rank === 'primary') - (a.rank === 'primary'));
  const px = rows.filter(x => sysOf(x) === PROC);
  const have = useMemo(() => new Set(rows.map(keyOf)), [rows]);
  const hasPrimary = dx.some(x => x.rank === 'primary');
  const [term, setTerm] = useState('');
  const [res, setRes] = useState(null);
  const [hi, setHi] = useState(-1);
  const [rank, setRank] = useState(hasPrimary ? 'secondary' : 'primary');
  const [freq, setFreq] = useState(null);
  const [moreChips, setMoreChips] = useState(false);
  const [hist, setHist] = useState(null);
  const [open, setOpen] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null);
  const [fresh, setFresh] = useState(() => new Set());
  const inputRef = useRef(null);
  const freshTimer = useRef(null);
  useEffect(() => { setRank(hasPrimary ? 'secondary' : 'primary'); }, [hasPrimary]);
  useEffect(() => () => clearTimeout(freshTimer.current), []);

  const q = term.trim();
  // Pencarian otomatis saat mengetik (debounce); satu kolom untuk diagnosa & tindakan
  useEffect(() => {
    if (q.length < 2) { setRes(null); return undefined; }
    let live = true;
    const h = setTimeout(() => api(`/api/cws/dx/search?q=${encodeURIComponent(q)}&type=all`, 'GET', undefined, { background: true })
      .then(r => live && setRes({ q, diagnoses: r.diagnoses || [], procedures: r.procedures || [] }))
      .catch(() => live && setRes({ q, diagnoses: [], procedures: [] })), 250);
    return () => { live = false; clearTimeout(h); };
  }, [q]);

  // "Sering dipakai" milik pengguna ini & riwayat kunjungan sebelumnya
  useEffect(() => {
    if (!can.cppt) return;
    api('/api/cws/dx/frequent', 'GET', undefined, { background: true }).then(setFreq).catch(() => setFreq({ diagnoses: [], procedures: [] }));
    api(`/api/cws/encounters/${id}/dx-history`, 'GET', undefined, { background: true })
      .then(r => { setHist(r); setOpen(new Set(wide() ? r.encounters.slice(0, 1).map(e => e.encounter_id) : [])); }).catch(() => setHist({ encounters: [] }));
  }, [id, can.cppt]);

  const flat = useMemo(() => res ? [...res.diagnoses.map(x => ({ ...x, system: 'ICD-10' })), ...res.procedures.map(x => ({ ...x, system: PROC }))] : [], [res]);
  const both = !!res && res.diagnoses.length > 0 && res.procedures.length > 0;
  useEffect(() => { setHi(flat.findIndex(x => !have.has(keyOf(x)))); }, [flat, have]);
  useEffect(() => { if (hi >= 0) document.getElementById(`dt-opt-${hi}`)?.scrollIntoView?.({ block: 'nearest' }); }, [hi]);

  const chips = useMemo(() => !freq ? [] : [...freq.diagnoses.map(x => ({ ...x, system: 'ICD-10' })), ...freq.procedures.map(x => ({ ...x, system: PROC }))]
    .filter(x => !have.has(keyOf(x))).sort((a, b) => (b.n - a.n) || String(b.last_at).localeCompare(String(a.last_at))), [freq, have]);

  const flash = useCallback(items => {
    setFresh(new Set(items.map(keyOf)));
    clearTimeout(freshTimer.current);
    freshTimer.current = setTimeout(() => setFresh(new Set()), 2600);
  }, []);
  const refocus = () => { try { if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus(); } catch { /* abaikan */ } };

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
      flash([x]); setTerm(''); setRes(null); reload(); refocus();
    } catch (e) {
      if (e.code === 'CWS-DX-EDIT') setAsk({ title: `Konfirmasi ${x.code}`, intro: e.message, items: [x], min: 10, label: 'Alasan klinis (min. 10 karakter)', cta: 'Simpan dengan alasan',
        run: reason => post(x, { confirm_edit: true, edit_reason: reason }, rk) });
      else toast('Gagal', e.message, 'danger');
    } finally { setBusy(false); }
  }, [id, reload, toast, flash]);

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
      if (r.added.length) { flash(r.added); reload(); }
      if (r.confirm.length) setAsk({ title: `Konfirmasi ${r.confirm.length} kode`, intro: 'Kode berikut perlu alasan klinis sebelum disalin. Satu alasan berlaku untuk semuanya.', items: r.confirm, notes: true, min: 10, label: 'Alasan klinis (min. 10 karakter)', cta: 'Salin dengan alasan',
        run: reason => copy(r.confirm.map(x => x.id), { confirm_edit: true, edit_reason: reason }) });
    } catch (e) { toast('Gagal menyalin', e.message, 'danger'); } finally { setBusy(false); }
  }, [id, reload, toast, flash]);

  const pick = x => post(x, {}, sysOf(x) === PROC ? 'secondary' : rank);
  const step = dir => {
    if (!flat.length) return;
    let i = hi;
    for (let n = 0; n < flat.length; n++) { i = (i + dir + flat.length) % flat.length; if (!have.has(keyOf(flat[i]))) { setHi(i); return; } }
  };
  function onKey(e) {
    if (e.key === 'Escape') { setTerm(''); setRes(null); return; }
    if (!flat.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const x = flat[hi];
      if (res?.q === q && x && !have.has(keyOf(x)) && !busy) pick(x);
    }
  }

  const toggleOpen = eid => setOpen(s => { const n = new Set(s); n.has(eid) ? n.delete(eid) : n.add(eid); return n; });
  const addable = e => e.items.filter(i => !have.has(keyOf(i)));
  const showRes = can.cppt && q.length >= 2 && !!res;
  const shownChips = moreChips ? chips : chips.slice(0, CHIPS);
  const showHist = can.cppt && !!hist?.encounters?.length;

  const row = x => {
    const proc = sysOf(x) === PROC, pri = !proc && x.rank === 'primary';
    return <li key={x.id} className={`dt-row${pri ? ' pri' : ''}${proc ? ' proc' : ''}${fresh.has(keyOf(x)) ? ' fresh' : ''}`}>
      <span className={`code${proc ? ' alt' : ''}`}>{x.code}</span>
      <span className="dt-t">
        <span className="dt-line"><b>{x.display}</b>
          {pri && <span className="pill-mini dt-pri"><Star size={11} aria-hidden="true" /> Utama</span>}
          {x.kind === 'final' && <span className="pill-mini">Final</span>}
          {x._pending && <span className="pill-mini warn">Belum terkirim</span>}</span>
        <small className="muted">{x.recorded_by_name || '-'} · {fmtTime(x.created_at)}</small>
        {x.note && <small className="dt-note">{x.note}</small>}
      </span>
      {can.cppt && !x._pending && <span className="dt-acts">
        {!proc && !pri && <button type="button" className="icon-btn" disabled={busy} onClick={() => post(x, {}, 'primary')} title="Jadikan diagnosa utama" aria-label={`Jadikan ${x.code} diagnosa utama`}><Star size={16} /></button>}
        <button type="button" className="icon-btn" onClick={() => remove(x)} title="Hapus" aria-label={`Hapus ${x.code}`}><Trash2 size={16} /></button>
      </span>}
    </li>;
  };

  return (
    <div className="ehr-stack dt">
      <div className="dt-cq"><div className={`dt-grid${showHist ? '' : ' solo'}`}>
        <section className="ehr-card dt-main">
          <header><h3><Stethoscope size={16} /> Diagnosa & Tindakan</h3>
            {!hasPrimary && <span className="pill-mini warn dt-nopri" role="status">Belum ada diagnosa utama</span>}</header>

          {can.cppt && <div className="dt-find">
            <label className="search-box dt-search"><Search size={16} aria-hidden="true" />
              <input ref={inputRef} value={term} onChange={e => setTerm(e.target.value)} onKeyDown={onKey} placeholder="Cari diagnosa atau tindakan…" aria-label="Cari diagnosa atau tindakan" autoComplete="off" enterKeyHint="done" />
              {term && <button type="button" className="dt-x" aria-label="Hapus pencarian" onClick={() => { setTerm(''); setRes(null); inputRef.current?.focus(); }}><X size={14} /></button>}</label>

            {showRes ? <ul className="dt-pick" aria-label="Hasil pencarian">
              {flat.map((x, i) => {
                const there = have.has(keyOf(x)), proc = x.system === PROC, first = i === 0 || flat[i - 1].system !== x.system;
                return <Fragment key={`${x.system}:${x.code}:${i}`}>
                  {both && first && <li className="dt-gh" role="presentation">{proc ? <Syringe size={12} aria-hidden="true" /> : <Stethoscope size={12} aria-hidden="true" />} {proc ? 'Tindakan' : 'Diagnosa'}</li>}
                  <li><button type="button" id={`dt-opt-${i}`} className={i === hi ? 'hi' : ''} disabled={there || busy} aria-current={i === hi ? 'true' : undefined} onMouseEnter={() => !there && setHi(i)} onClick={() => pick(x)}>
                    <span className={`code${proc ? ' alt' : ''}`}>{x.code}</span>
                    <span className="dt-t"><b>{x.display}</b>{x.hint && <small className="muted">{x.hint}</small>}</span>
                    {there ? <span className="pill-mini ok"><Check size={11} aria-hidden="true" /> Sudah ada</span>
                      : !proc && rank === 'primary' ? <span className="pill-mini dt-pri">Utama</span> : <Plus size={16} aria-hidden="true" />}
                  </button></li>
                </Fragment>;
              })}
              {!flat.length && <li className="dt-none muted">Tidak ditemukan</li>}
            </ul>
              : shownChips.length > 0 && <div className="dt-freq">
                <span className="dt-flbl"><Star size={13} aria-hidden="true" /> Sering dipakai</span>
                <div className="dt-chips">
                  {shownChips.map(x => <button key={keyOf(x)} type="button" className={`dt-chip${x.system === PROC ? ' proc' : ''}`} disabled={busy} onClick={() => pick(x)}
                    title={`${x.code} ${x.display} — ${x.n}× dalam 12 bulan terakhir`}><b>{x.code}</b><span>{x.display}</span></button>)}
                  {chips.length > CHIPS && <button type="button" className="dt-chip more" onClick={() => setMoreChips(v => !v)}>{moreChips ? 'Lebih sedikit' : `+${chips.length - CHIPS}`}</button>}
                </div>
              </div>}
          </div>}

          {(dx.length > 0 || px.length > 0) ? <>
            {dx.length > 0 && <>{px.length > 0 && <h4 className="dt-sub">Diagnosa <em>{dx.length}</em></h4>}<ul className="dt-list">{dx.map(row)}</ul></>}
            {px.length > 0 && <>{dx.length > 0 && <h4 className="dt-sub">Tindakan <em>{px.length}</em></h4>}<ul className="dt-list">{px.map(row)}</ul></>}
          </> : !showRes && <p className="dt-empty muted">Belum ada diagnosa atau tindakan</p>}
        </section>

        {showHist && <section className="ehr-card dt-hist">
          <header><h3><History size={16} /> Riwayat</h3></header>
          <div className="dt-encs">{hist.encounters.map(e => {
            const n = addable(e).length, isOpen = open.has(e.encounter_id);
            return <div key={e.encounter_id} className={`dt-enc${isOpen ? ' open' : ''}`}>
              <div className="dt-enc-h">
                <button type="button" className="dt-enc-t" onClick={() => toggleOpen(e.encounter_id)} aria-expanded={isOpen} title={e.encounter_number}>
                  {isOpen ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                  <span className="dt-enc-d"><b>{fmtDate(e.at)}</b><small className="muted">{[CLASS[e.encounter_class] || e.encounter_class, e.clinic].filter(Boolean).join(' · ')} · {e.items.length} item</small></span></button>
                {n ? <button type="button" className="btn sm" disabled={busy} onClick={() => copy(addable(e).map(i => i.id))} title="Salin semua yang belum ada ke kunjungan ini"><Copy size={14} /> Salin semua{n < e.items.length ? ` (${n})` : ''}</button>
                  : <span className="dt-done"><Check size={14} aria-hidden="true" /> Sudah semua</span>}
              </div>
              {isOpen && <ul className="dt-hlist">{e.items.map(i => {
                const there = have.has(keyOf(i)), proc = sysOf(i) === PROC;
                const meta = [!proc && i.rank === 'primary' && 'Utama', i.kind === 'final' && 'Final'].filter(Boolean).join(' · ');
                return <li key={i.id} className={`dt-hrow${there ? ' there' : ''}`}>
                  <span className={`code${proc ? ' alt' : ''}`}>{i.code}</span>
                  <span className="dt-t"><b>{i.display}</b>{meta && <small className="muted">{meta}</small>}</span>
                  {there ? <Check size={16} className="dt-ok" aria-label="Sudah ada" />
                    : <button type="button" className="icon-btn" disabled={busy} onClick={() => copy([i.id])} title="Salin ke kunjungan ini" aria-label={`Salin ${i.code} ke kunjungan ini`}><Plus size={16} /></button>}
                </li>;
              })}</ul>}
            </div>;
          })}</div>
        </section>}
      </div></div>
      {ask && <AskReason ask={ask} onClose={() => setAsk(null)} />}
    </div>
  );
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
