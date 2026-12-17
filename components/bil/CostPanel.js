'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Ban, CalendarDays, Eye, EyeOff, Layers, Plus, RefreshCw, Search, Target, Undo2, X, Zap } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '@/components/ui';
import { useCan } from '@/components/Shell';
import { SRC, KINDS } from '@/lib/bil-calc';
import { BasisBadge, CapBar, CatBar, CATS, CAT_KEYS, fmtTgl, rupiah, todayJk } from './common';

/* Rincian biaya berjalan satu episode — SATU komponen dipakai di header EHR (chip → dialog), Kasir/Billing, dan Case Workspace MPP.
   Semua angka berasal dari /api/bil/encounters/:id (mesin biaya: baris turunan dari modul sumber + entri manual). */
export default function CostPanel({ id, tick = 0, onLoaded, embedded = false }) {
  const toast = useToast();
  const mapW = useCan('master.services.tarif').write;
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(null);
  const [view, setView] = useState('cat');
  const cb = useRef(onLoaded);
  useEffect(() => { cb.current = onLoaded; });
  const load = useCallback(async (bg = false) => {
    setBusy(true);
    try { const r = await api(`/api/bil/encounters/${id}`, 'GET', null, { background: bg }); setD(r); setErr(''); cb.current?.(r); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  }, [id]);
  useEffect(() => { load(); }, [load, tick]);
  const act = async (payload, ok) => {
    try { const r = await api(`/api/bil/encounters/${id}`, 'POST', payload); setD(r); cb.current?.(r); if (ok) toast('Tersimpan', ok, 'ok'); setModal(null); return true; }
    catch (e) { toast('Gagal', e.message, 'danger'); return false; }
  };

  const groups = useMemo(() => {
    if (!d) return [];
    if (view === 'date') {
      const m = new Map();
      for (const l of d.lines) (m.get(l.date) || m.set(l.date, []).get(l.date)).push(l);
      return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, ls]) => ({ key: k, title: fmtTgl(k), lines: ls }));
    }
    return CAT_KEYS.map(k => ({ key: k, title: CATS[k][0], cls: CATS[k][1], lines: d.lines.filter(l => l.cat === k) })).filter(g => g.lines.length);
  }, [d, view]);

  if (err) return <div className="bl-empty"><AlertTriangle size={22} aria-hidden="true" /><b>Biaya tidak dapat dibuka</b><p>{err}</p></div>;
  if (!d) return <div className="bl-skel" aria-busy="true"><span /><span /><span /></div>;
  const t = d.totals, can = d.can, perDay = d.los > 0 ? Math.round(d.total / d.los) : null;
  const sub = g => g.lines.reduce((n, l) => n + (l.excluded || l.amount == null ? 0 : l.amount), 0);

  return (
    <div className={`bl${embedded ? ' emb' : ''}`}>
      <header className="bl-top">
        <div className="bl-total">
          <small>{d.active ? 'Total biaya berjalan' : 'Total biaya episode'}</small>
          <b className="bl-amt">{rupiah(d.total)}</b>
          <span className="bl-meta"><BasisBadge basis={d.basis} />
            <span>{d.active ? 'Aktif' : 'Selesai'} · {d.payer || d.payer_code}</span>
            {d.los > 0 && <span>{d.los} hari rawat{perDay != null && ` · ±${rupiah(perDay)}/hari`}</span>}
            <span>{t.lines} baris</span></span>
        </div>
        <div className="bl-acts">
          <button type="button" className="btn mp-icon" onClick={() => load()} aria-label="Muat ulang biaya" disabled={busy}><RefreshCw size={16} className={busy ? 'spin' : ''} /></button>
          {can.write && <button type="button" className="btn primary" onClick={() => setModal({ t: 'add' })}><Plus size={16} aria-hidden="true" /> Tambah biaya</button>}
        </div>
      </header>

      {(t.unpriced > 0 || t.check > 0 || d.pending.rx > 0 || d.pending.orders > 0 || d.basis === 'ESTIMASI') && (
        <ul className="bl-warns" aria-label="Catatan perhitungan">
          {t.unpriced > 0 && <li className="w"><AlertTriangle size={15} aria-hidden="true" />
            <span><b>{t.unpriced} item belum bertarif</b> — belum termasuk dalam total{t.unpriced_items.length > 0 && <>: {t.unpriced_items.slice(0, 4).map(x => x.name).join(', ')}{t.unpriced > 4 ? ', …' : ''}</>}.
              {mapW ? <> <Link href="/master/tarif">Atur di Master Tarif › Biaya Berjalan</Link></> : ' Minta petugas Master Tarif melengkapi tarif/harga & pemetaannya.'}</span></li>}
          {t.check > 0 && <li className="w"><Eye size={15} aria-hidden="true" /><span><b>{t.check} baris perlu diperiksa</b> — kode ICD-9-CM cocok lebih dari satu tindakan atau setting layanan tidak sesuai. Gunakan “Tidak ditagihkan” bila salah.</span></li>}
          {(d.pending.rx > 0 || d.pending.orders > 0) && <li className="i"><Layers size={15} aria-hidden="true" />
            <span>Belum masuk total: {[d.pending.rx > 0 && `${d.pending.rx} resep menunggu diserahkan Farmasi`, d.pending.orders > 0 && `${d.pending.orders} order penunjang menunggu diterima unit`].filter(Boolean).join(' · ')}. Terhitung otomatis setelah diproses.</span></li>}
          {d.basis === 'ESTIMASI' && <li className="i"><Zap size={15} aria-hidden="true" /><span>Memakai <b>daftar tarif simulasi</b> ({d.price_basis?.fallback?.name || 'belum SK'}). Angka akan mengikuti tarif resmi begitu diberlakukan di Master Tarif.</span></li>}
        </ul>
      )}

      {(d.cap || can.cap) && (
        <section className="bl-capwrap">
          {d.cap ? <CapBar cap={d.cap} total={d.total} /> : <div className="bl-cap0"><Target size={15} aria-hidden="true" /> Plafon INA-CBG belum diisi (khusus pasien JKN).</div>}
          {can.cap && <button type="button" className="btn sm" onClick={() => setModal({ t: 'cap' })}>{d.cap ? 'Ubah plafon' : 'Isi plafon'}</button>}
        </section>
      )}

      <section className="bl-comp" aria-label="Komposisi biaya"><CatBar by={t.by_cat} total={d.total} /></section>

      <div className="bl-viewbar">
        <b>Rincian</b>
        <div className="seg" role="group" aria-label="Kelompokkan rincian">
          <button type="button" className={view === 'cat' ? 'on' : ''} onClick={() => setView('cat')}><Layers size={13} aria-hidden="true" /> Per kategori</button>
          <button type="button" className={view === 'date' ? 'on' : ''} onClick={() => setView('date')}><CalendarDays size={13} aria-hidden="true" /> Per tanggal</button>
        </div>
      </div>

      {groups.length === 0 ? <div className="bl-empty sm"><b>Belum ada biaya.</b><p>Biaya muncul otomatis dari akomodasi bed, visite, tindakan, penunjang, ventilator, dan resep yang diserahkan.{can.write ? ' Gunakan “Tambah biaya” untuk entri manual.' : ''}</p></div> : (
        <div className="bl-groups">{groups.map(g => (
          <section key={g.key} className="bl-grp">
            <header><span>{g.cls && <i className={`c-${g.cls}`} aria-hidden="true" />}{g.title}<em>{g.lines.length}</em></span><b>{rupiah(sub(g))}</b></header>
            <ul>{g.lines.map(l => <Line key={l.key} l={l} can={can.write} showCat={view === 'date'} onVoid={() => setModal({ t: 'void', l })} onExclude={() => setModal({ t: 'exclude', l })} onInclude={() => act({ action: 'include', key: l.key }, 'Baris ditagihkan kembali')} />)}</ul>
          </section>
        ))}</div>
      )}

      <p className="bl-foot">Biaya dihitung otomatis dari data layanan yang sudah tercatat (tanpa input ganda) dan tarif di Master Tarif. Bukan tagihan final — kasir/billing menetapkan penagihan.</p>

      {modal?.t === 'add' && <AddCharge id={id} minDate={d.encounter.period_start} onClose={() => setModal(null)} onSaved={r => { setD(r); cb.current?.(r); }} toast={toast} />}
      {modal?.t === 'void' && <ReasonModal title="Batalkan biaya manual" line={modal.l} cta="Batalkan biaya" onClose={() => setModal(null)} onSubmit={reason => act({ action: 'void', id: modal.l.id, reason }, 'Biaya dibatalkan')} />}
      {modal?.t === 'exclude' && <ReasonModal title="Tidak ditagihkan" line={modal.l} cta="Keluarkan dari total" hint="Baris otomatis dari modul sumber tidak dihapus — hanya dikeluarkan dari total dan bisa dikembalikan." onClose={() => setModal(null)} onSubmit={reason => act({ action: 'exclude', key: modal.l.key, reason }, 'Baris dikeluarkan dari total')} />}
      {modal?.t === 'cap' && <CapModal cap={d.cap_row} onClose={() => setModal(null)} onSubmit={b => act({ action: 'cap', ...b }, b.cbg_tariff === '' ? 'Plafon dihapus' : 'Plafon tersimpan')} />}
    </div>
  );
}

function Line({ l, can, showCat, onVoid, onExclude, onInclude }) {
  const np = l.amount == null;
  return (
    <li className={`bl-line${l.excluded ? ' ex' : ''}${np ? ' np' : ''}`}>
      <div className="bl-l-main">
        <b>{l.name}</b>
        <span className="bl-tags">
          {l.manual && <em className="t-man">Manual</em>}{l.cito && <em className="t-cito">Cito</em>}{l.estimate && !l.manual && <em className="t-est" title="Memakai tarif simulasi">Estimasi</em>}
          {l.check && !l.excluded && <em className="t-chk" title="Periksa kecocokan tindakan">Periksa</em>}{np && !l.excluded && <em className="t-np">Belum bertarif</em>}
          {showCat && <em>{CATS[l.cat][0]}</em>}
        </span>
        <small>{!showCat && `${fmtTgl(l.date)} · `}{SRC[l.src] || l.src}{l.note ? ` · ${l.note}` : ''}{l.manual && l.by ? ` · ${l.by}` : ''}</small>
        {l.excluded && <small className="bl-exr"><EyeOff size={11} aria-hidden="true" /> Tidak ditagihkan{l.excluded_reason ? `: ${l.excluded_reason}` : ''}</small>}
      </div>
      <div className="bl-l-q">{np ? '—' : <>{l.qty.toLocaleString('id-ID')}{l.unit ? ` ${l.unit}` : ''} × {rupiah(l.unit_price)}</>}</div>
      <b className="bl-l-a">{np ? '—' : rupiah(l.amount)}</b>
      {can && (l.manual
        ? <button type="button" className="bl-l-x" onClick={onVoid} title="Batalkan biaya manual" aria-label={`Batalkan ${l.name}`}><X size={15} aria-hidden="true" /></button>
        : l.excluded ? <button type="button" className="bl-l-x" onClick={onInclude} title="Tagihkan kembali" aria-label={`Tagihkan kembali ${l.name}`}><Undo2 size={15} aria-hidden="true" /></button>
          : <button type="button" className="bl-l-x" onClick={onExclude} title="Tidak ditagihkan" aria-label={`Keluarkan ${l.name} dari total`}><Ban size={15} aria-hidden="true" /></button>)}
    </li>
  );
}

function ReasonModal({ title, line, cta, hint, onClose, onSubmit }) {
  const [r, setR] = useState(''); const [busy, setBusy] = useState(false);
  const ok = r.trim().length >= 5;
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn danger" disabled={!ok || busy} onClick={async () => { setBusy(true); const x = await onSubmit(r.trim()); if (!x) setBusy(false); }}>{cta}</button></>}>
      <p className="bl-mline"><b>{line.name}</b><span>{line.amount == null ? 'belum bertarif' : rupiah(line.amount)}</span></p>
      {hint && <p className="muted">{hint}</p>}
      <label>Alasan (min. 5 huruf)<textarea rows={3} value={r} onChange={e => setR(e.target.value)} placeholder="mis. salah input / ditanggung paket / koreksi kasir" autoFocus /></label>
    </Modal>
  );
}

function CapModal({ cap, onClose, onSubmit }) {
  const [f, setF] = useState({ cbg_code: cap?.cbg_code || '', cbg_tariff: cap ? String(cap.cbg_tariff) : '', note: cap?.note || '' });
  const [busy, setBusy] = useState(false);
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  const ok = Number(f.cbg_tariff) > 0;
  return (
    <Modal title="Plafon INA-CBG" onClose={onClose} footer={<>
      {cap && <button className="btn danger" disabled={busy} onClick={async () => { setBusy(true); if (!(await onSubmit({ cbg_tariff: '' }))) setBusy(false); }}>Hapus plafon</button>}
      <button className="btn" onClick={onClose}>Batal</button>
      <button className="btn primary" disabled={!ok || busy} onClick={async () => { setBusy(true); if (!(await onSubmit({ ...f, cbg_tariff: Number(f.cbg_tariff) }))) setBusy(false); }}>Simpan</button></>}>
      <p className="muted">Isi tarif paket INA-CBG hasil grouping (Casemix/PMIK) agar biaya riil dibandingkan dengan plafon. Belum terhubung ke grouper — diisi manual.</p>
      <div className="form-grid">
        <label>Kode INA-CBG<input value={f.cbg_code} onChange={set('cbg_code')} placeholder="mis. A-4-10-I" maxLength={20} /></label>
        <label>Tarif INA-CBG (Rp)<input inputMode="numeric" value={f.cbg_tariff} onChange={e => setF(x => ({ ...x, cbg_tariff: e.target.value.replace(/[^\d.]/g, '') }))} placeholder="mis. 9000000" autoFocus /></label>
      </div>
      <label>Catatan<input value={f.note} onChange={set('note')} placeholder="opsional — dasar grouping / tanggal" maxLength={300} /></label>
    </Modal>
  );
}

/* Entri biaya sistematis: cari satu item (tindakan/layanan/obat/BMHP) → harga terisi dari Master Tarif / harga master → jumlah → simpan.
   Tanpa mengetik nominal untuk item bertarif; manual hanya untuk "Lain-lain". */
function AddCharge({ id, minDate, onClose, onSaved, toast }) {
  const [term, setTerm] = useState('');
  const [res, setRes] = useState(null);
  const [pick, setPick] = useState(null);
  const [f, setF] = useState({ qty: '1', date: todayJk(), cito: false, note: '', price: '', name: '', unit: '' });
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(0);
  const seq = useRef(0);
  const min = minDate ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(minDate)) : undefined;
  useEffect(() => {
    const t = term.trim();
    if (pick || t.length < 2) { setRes(null); return undefined; }
    const n = ++seq.current;
    const h = setTimeout(() => api(`/api/bil/encounters/${id}/items?q=${encodeURIComponent(t)}`, 'GET', null, { background: true }).then(r => { if (n === seq.current) setRes(r.items); }).catch(() => n === seq.current && setRes([])), 250);
    return () => clearTimeout(h);
  }, [term, pick, id]);
  const goods = pick && (pick.kind === 'OBAT' || pick.kind === 'ALKES');
  const manual = pick?.kind === 'LAINNYA';
  const priceNum = f.price !== '' ? Number(f.price) : pick?.unit_price;
  const qty = Number(String(f.qty).replace(',', '.'));
  const sub = priceNum != null && qty > 0 ? Math.round(priceNum * qty) : null;
  const edited = goods && pick.unit_price != null && f.price !== '' && Number(f.price) !== pick.unit_price;
  const noPrice = !manual && !goods && pick && pick.unit_price == null;
  const valid = pick && qty > 0 && !noPrice && (manual ? f.name.trim() && f.price !== '' : goods ? priceNum != null : true) && (!edited || f.note.trim().length >= 5);
  const choose = r => { setPick(r); setRes(null); setF(x => ({ ...x, price: '', cito: false })); };
  const reset = () => { setPick(null); setTerm(''); setF(x => ({ ...x, qty: '1', note: '', price: '', name: '', unit: '', cito: false })); };
  const submit = async keep => {
    setBusy(true);
    try {
      const body = { action: 'add', kind: pick.kind, item_code: manual ? undefined : pick.code, name: manual ? f.name.trim() : pick.name, qty, unit: manual ? f.unit.trim() : pick.unit, service_date: f.date, cito: f.cito, note: f.note.trim() };
      if (manual || goods) { if (f.price !== '') body.unit_price = Number(f.price); }
      const r = await api(`/api/bil/encounters/${id}`, 'POST', body);
      onSaved(r); toast('Biaya ditambahkan', `${manual ? f.name.trim() : pick.name} × ${qty}`, 'ok');
      if (keep) { reset(); setAgain(n => n + 1); } else onClose();
    } catch (e) { toast('Gagal menambah biaya', e.message, 'danger'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Tambah biaya pasien" onClose={onClose} wide footer={<>
      <button className="btn" onClick={onClose}>{again ? 'Selesai' : 'Batal'}</button>
      <button className="btn" disabled={!valid || busy} onClick={() => submit(true)} title="Simpan lalu tambah item lain">Tambah lagi</button>
      <button className="btn primary" disabled={!valid || busy} onClick={() => submit(false)}>Tambah</button></>}>
      {!pick ? (
        <div className="bl-add">
          <label className="bl-search"><Search size={16} aria-hidden="true" /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari tindakan, layanan, obat, atau BMHP…" autoFocus aria-label="Cari item biaya" /></label>
          {res && res.length === 0 && <p className="muted">Tidak ditemukan di Master Tarif / harga obat. Gunakan “Biaya lain (manual)”.</p>}
          {res?.length > 0 && <ul className="bl-res" role="listbox" aria-label="Hasil pencarian">{res.map(r => (
            <li key={`${r.kind}|${r.code}`}><button type="button" onClick={() => choose(r)}>
              <span className={`bl-k k-${r.kind}`}>{r.kind === 'TINDAKAN' ? 'Tindakan' : r.kind === 'LAYANAN' ? 'Layanan' : r.kind === 'OBAT' ? 'Obat' : 'BMHP'}</span>
              <b>{r.name}</b><small>{r.code}{r.category ? ` · ${r.category}` : ''}</small>
              <i>{r.unit_price == null ? <em className="np">harga belum ada</em> : rupiah(r.unit_price)}</i></button></li>))}</ul>}
          <button type="button" className="btn" onClick={() => choose({ kind: 'LAINNYA', code: '', name: '', unit: '', unit_price: null })}>Biaya lain (manual)</button>
          <p className="muted bl-hint">Tarif tindakan/layanan terisi otomatis menurut kelas ruang & penjamin pasien. Obat/BMHP memakai harga di Master Tarif › Harga Obat & BMHP.</p>
        </div>
      ) : (
        <div className="bl-form">
          <div className="bl-pick"><span className={`bl-k k-${pick.kind}`}>{KINDS[pick.kind]?.split(' (')[0] || pick.kind}</span>
            <b>{manual ? 'Biaya lain (manual)' : pick.name}</b><button type="button" className="btn sm" onClick={reset}>Ganti item</button></div>
          {noPrice && <p className="bl-err">Item ini belum punya tarif di Master Tarif untuk penjamin/kelas pasien. Isi tarifnya lebih dulu, atau catat sebagai “Biaya lain (manual)”.</p>}
          <div className="form-grid">
            {manual && <label className="span2">Nama biaya<input value={f.name} onChange={e => setF(x => ({ ...x, name: e.target.value }))} maxLength={300} placeholder="mis. Ambulans antar-jemput" autoFocus /></label>}
            <label>Jumlah{pick.unit ? ` (${pick.unit})` : ''}<input inputMode="decimal" value={f.qty} onChange={e => setF(x => ({ ...x, qty: e.target.value.replace(/[^\d.,]/g, '') }))} /></label>
            <label>Tanggal pelayanan<input type="date" value={f.date} min={min} max={todayJk()} onChange={e => setF(x => ({ ...x, date: e.target.value }))} /></label>
            {(manual || goods) && <label>Harga satuan (Rp){goods && pick.unit_price != null && <small className="muted"> master {rupiah(pick.unit_price)}</small>}
              <input inputMode="numeric" value={f.price} placeholder={pick.unit_price != null ? String(pick.unit_price) : 'wajib diisi'} onChange={e => setF(x => ({ ...x, price: e.target.value.replace(/[^\d.]/g, '') }))} /></label>}
            {manual && <label>Satuan<input value={f.unit} onChange={e => setF(x => ({ ...x, unit: e.target.value }))} maxLength={20} placeholder="mis. kali" /></label>}
            {!manual && !goods && pick.unit_price != null && <label>Harga satuan<input readOnly value={rupiah(pick.unit_price)} aria-readonly="true" /></label>}
            {pick.kind === 'TINDAKAN' && <label className="bl-chk"><input type="checkbox" checked={f.cito} onChange={e => setF(x => ({ ...x, cito: e.target.checked }))} /> <Zap size={14} aria-hidden="true" /> Cito (darurat) — tarif ditambah sesuai pengaturan</label>}
            <label className="span2">Catatan{edited && <small className="bl-need"> wajib — harga berbeda dari master</small>}<input value={f.note} onChange={e => setF(x => ({ ...x, note: e.target.value }))} maxLength={300} placeholder="opsional" /></label>
          </div>
          <div className="bl-sub"><span>Subtotal{f.cito ? ' (belum termasuk tambahan cito)' : ''}</span><b>{sub == null ? '—' : rupiah(sub)}</b></div>
        </div>
      )}
    </Modal>
  );
}

/* Dialog biaya (dipakai chip header & tautan lain) */
export function CostDialog({ id, onClose, onLoaded }) {
  return <Modal title="Biaya pasien berjalan" onClose={onClose} wide><CostPanel id={id} embedded onLoaded={onLoaded} /></Modal>;
}
