'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, BarChart3, Bookmark, Check, CheckCircle2, ChevronDown, ChevronRight, FlaskConical, Gauge, Layers, Minus, Package, Pill, Plus, Save, Scissors, Search, Send, Trash2, X, Zap } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal } from '../ui';
import { allergyState } from './EhrAssessment';
import { DddAlerts, MyStats, RX_ST, RxFeedback, St } from './EhrOrders';
import { PrepSummary, RacikTag } from './rx-parts';
import { PREP_CATS, RACIK_FORMS, RACIK_FRACTIONS, RACIK_NOTE_MAX, RACIK_SPOON_ML, RACIK_VEHICLES, RACIK_VOL, fmtDose, groupItems, isLiquidForm, isRacik, nextRacikNo, templateType } from '@/lib/rx-racik';
import { parseStrength } from '@/lib/signa';

/* Resep (v0.98.0, tampilan dirombak): satu komposer untuk obat biasa, obat racik, template (obat · racik · campuran · paket operasi)
   dan rekomendasi paket operasi. Semua validasi lama tetap berjalan di server: alergi, duplikasi, ATC/DDD, kondisi pasien, telaah apoteker.
   - Layar lebar (≥ 760 px lebar komponen): daftar pilih di kiri, resep di kanan. Layar sempit: dua tampilan (Pilih / Resep) dengan tombol melayang.
   - Racik: tombol "Racik" membuat racikan baru; obat yang diketuk berikutnya menjadi komponennya sampai ditekan "Selesai". */
const SIGNA_Q = ['1 x 1', '2 x 1', '3 x 1', '1 x 1 malam', 'k/p bila nyeri', 'k/p bila demam'];
const RK_SIGNA_Q = ['3 x 1', '2 x 1', '4 x 1', '1 x 1 malam'];
const SIGNA_LIST = ['1 x 1', '2 x 1', '3 x 1', '4 x 1', '3 x 1 sesudah makan', '1 x 1 malam', 'k/p bila demam', 'k/p bila nyeri', 'tiap 8 jam IV', 'tiap 12 jam IV', 'tiap 24 jam IV'];
const RX_KIND = [['regular', 'Reguler'], ['pulang', 'Obat pulang'], ['plan', 'Plan']];
const TPL_TYPES = { obat: ['Obat', Pill], racik: ['Racik', FlaskConical], campuran: ['Campuran', Layers], operasi: ['Paket', Scissors] };
const uid = () => globalThis.crypto?.randomUUID?.() || String(Math.random()).slice(2);
const r2 = v => Math.round(v * 100) / 100;
const nOf = v => { const x = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(x) ? x : 0; };
const amt = (v, u) => { const t = u === 'mg' && v >= 1000 ? `${r2(v / 1000)} g` : `${r2(v)} ${u}`; return t.replace('.', ','); };

/* baris resep di keranjang */
const base = (dr, p = {}) => ({ _k: uid(), drug_id: dr.drug_id || dr.id, name: dr.name, unit: dr.unit, unit0: dr.unit0 ?? dr.unit, dform: dr.dform ?? dr.form, route: dr.route, strength: dr.strength, qty: p.qty || dr.qty || 1, signa: p.signa ?? dr.signa ?? '',
  note: p.note ?? dr.note ?? '', high_alert: dr.high_alert, narcotic: dr.narcotic });
/* Komponen cair pada sirup racik (sirup/suspensi/tetes): takaran & jumlah dalam mL. Item dari template tanpa bentuk obat dikenali dari satuan 'mL'. */
const isLiqComp = x => !!RACIK_FORMS[x?.racik_form]?.liquid && (isLiquidForm(x.dform) || x.unit === 'mL');
/* qty = takaran × jumlah sediaan; sirup racik: takaran per sendok takar (5 mL) × (volume botol ÷ 5) */
const fixQty = x => {
  if (!isRacik(x)) return x;
  const F = RACIK_FORMS[x.racik_form];
  return { ...x, qty: r2(nOf(x.racik_dose) * (F?.liquid ? nOf(x.racik_qty) / RACIK_SPOON_ML : nOf(x.racik_qty))), unit: isLiqComp(x) ? 'mL' : (x.unit0 ?? x.unit) };
};
const comp = (dr, g, dose = 1) => fixQty({ ...base(dr, { signa: g.signa }), racik_no: g.no, racik_form: g.form, racik_qty: g.qty, racik_dose: dose, racik_note: g.note || '' });
const toPayload = x => ({ drug_id: x.drug_id, name: x.name, unit: x.unit, route: x.route, qty: x.qty, signa: x.signa, note: x.note, racik_no: x.racik_no || null, racik_form: x.racik_form || null, racik_qty: x.racik_qty ?? null, racik_dose: x.racik_dose ?? null, racik_note: x.racik_note || null });
const mergePrep = (cur, add) => {
  if (!add?.items?.length) return cur;
  if (!cur) return { name: add.name || '', items: add.items.map(x => ({ ...x })) };
  const have = new Set(cur.items.map(x => x.name.toLowerCase()));
  return { name: cur.name || add.name || '', items: [...cur.items, ...add.items.filter(x => !have.has(x.name.toLowerCase())).map(x => ({ ...x }))] };
};
const countRacik = items => new Set((items || []).filter(isRacik).map(x => x.racik_no)).size;

export function Prescriptions({ d, id, reload, toast, can, hideAllergy }) {
  const [side, setSide] = useState('obat');
  const [view, setView] = useState('pick'); // layar sempit: pick | cart
  const [term, setTerm] = useState('');
  const [drugs, setDrugs] = useState(null);
  const [cart, setCart] = useState([]);
  const [prep, setPrep] = useState(null);
  const [target, setTarget] = useState(null); // racikan yang sedang diisi komponennya: { no, form, qty, signa }
  const [opt, setOpt] = useState({ cito: false, kind: 'regular', note: '' });
  const [tpls, setTpls] = useState(null);
  const [tplFilter, setTplFilter] = useState('all');
  const [pkgs, setPkgs] = useState(null);
  const [stats, setStats] = useState(null);
  const [statOpen, setStatOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [saveTpl, setSaveTpl] = useState(false);
  const [usedTpl, setUsedTpl] = useState(null);
  const [busy, setBusy] = useState(false);
  const [chk, setChk] = useState(null);
  const [ddd, setDdd] = useState(null);
  const [noteOpen, setNoteOpen] = useState({});
  const [links, setLinks] = useState([]); // permintaan operasi terbuka pasien (ORMS) untuk menautkan resep/paket
  const [opId, setOpId] = useState('');

  useEffect(() => { const t = setTimeout(() => api(`/api/cws/drugs?q=${encodeURIComponent(term)}`, 'GET', undefined, { background: true }).then(setDrugs).catch(() => setDrugs([])), 250); return () => clearTimeout(t); }, [term]);
  const loadTpls = useCallback(() => api('/api/cws/templates?kind=RX', 'GET', undefined, { background: true }).then(setTpls).catch(() => setTpls([])), []);
  useEffect(() => { loadTpls(); api('/api/cws/stats', 'GET', undefined, { background: true }).then(setStats).catch(() => setStats({ error: true })); }, [loadTpls]);
  useEffect(() => { if ((side === 'paket' || prep) && !pkgs) api('/api/cws/rx-packages', 'GET', undefined, { background: true }).then(setPkgs).catch(() => setPkgs({ packages: [], refs: {}, phases: {} })); }, [side, prep, pkgs]);

  /* v0.99: tautkan resep/paket ke permintaan operasi ORMS. Petunjuk dari panel Perjalanan Operasi (sessionStorage 'rx.opFor') langsung memilih permintaan & membuka tab Paket. */
  useEffect(() => {
    let live = true;
    api(`/api/orms?view=links&encounter=${id}`, 'GET', undefined, { background: true }).then(r => {
      if (!live) return; const rows = r?.rows || []; setLinks(rows);
      let hint = null; try { hint = sessionStorage.getItem('rx.opFor'); sessionStorage.removeItem('rx.opFor'); } catch { /* abaikan */ }
      if (hint && rows.some(x => x.request_id === hint)) { setOpId(hint); setSide('paket'); setView('pick'); }
    }).catch(() => {});
    return () => { live = false; };
  }, [id]);
  const opSel = links.find(x => x.request_id === opId) || null;
  const suggest = useMemo(() => new Set(opSel ? opSel.suggest : links.flatMap(x => x.suggest || [])), [opSel, links]);
  const inCart = useMemo(() => new Set(cart.map(x => x.drug_id)), [cart]);
  const blocks = useMemo(() => groupItems(cart), [cart]);
  const nDrugs = cart.length;
  const nCount = blocks.length + (target && !blocks.some(b => b.type === 'racik' && b.no === target.no) ? 1 : 0);

  /* ---------- cek ATC/DDD langsung saat resep disusun ---------- */
  const sig = JSON.stringify(cart.map(x => [x.drug_id, x.qty, x.signa, x.racik_no, x.racik_form, x.racik_qty, x.racik_dose, x.racik_note]));
  useEffect(() => {
    if (!cart.length) { setChk(null); return undefined; }
    const t = setTimeout(() => api(`/api/cws/encounters/${id}/prescriptions/check`, 'POST', { items: cart.map(toPayload) }, { background: true }).then(setChk).catch(() => setChk(null)), 450);
    return () => clearTimeout(t);
  }, [sig, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const lvOf = i => { const a = chk?.alerts?.filter(x => x.idx === i) || []; return a.some(x => x.level === 'danger') ? 'danger' : a.some(x => x.level === 'warn') ? 'warn' : a.length ? 'info' : 'ok'; };

  /* ---------- menyusun resep ---------- */
  const upd = (i, k, v) => setCart(c => c.map((x, j) => (j === i ? fixQty({ ...x, [k]: v }) : x)));
  const addSingle = (dr, p) => {
    if (inCart.has(dr.drug_id || dr.id)) { toast('Sudah di resep', dr.name, 'warn'); return; }
    setCart(c => [...c, base(dr, p)]);
  };
  const addComponent = dr => {
    if (inCart.has(dr.drug_id || dr.id)) { toast('Sudah di resep', dr.name, 'warn'); return; }
    setCart(c => { const head = c.find(x => x.racik_no === target.no) || target; const g = { no: target.no, form: head.racik_form || head.form, qty: head.racik_qty ?? head.qty, signa: head.signa || '', note: head.racik_note || '' }; return [...c, comp(dr, g)]; });
  };
  const pickDrug = (dr, p) => (target ? addComponent(dr) : addSingle(dr, p));
  const startRacik = () => {
    if (!(target && !cart.some(x => x.racik_no === target.no))) setTarget({ no: nextRacikNo(cart), form: 'puyer', qty: 10, signa: '' }); // racikan kosong yang ada dipakai ulang
    setView('pick'); setSide('obat');
  };
  const setGroup = (no, patch) => {
    setCart(c => c.map(x => (x.racik_no === no ? fixQty({ ...x, ...patch }) : x)));
    setTarget(t => (t && t.no === no ? { ...t, form: patch.racik_form ?? t.form, qty: patch.racik_qty ?? t.qty, signa: patch.signa ?? t.signa, note: patch.racik_note ?? t.note } : t));
  };
  const removeGroup = no => { setCart(c => c.filter(x => x.racik_no !== no)); setTarget(t => (t && t.no === no ? null : t)); };
  const removeItem = i => setCart(c => c.filter((_, j) => j !== i));
  const clearAll = () => { if (confirm('Kosongkan resep?')) { setCart([]); setPrep(null); setTarget(null); setUsedTpl(null); } };

  /* ---------- template & paket ---------- */
  const useTpl = t => {
    const off = Math.max(0, ...cart.map(x => x.racik_no || 0));
    const have = new Set(cart.map(x => x.drug_id || x.name));
    const fresh = t.items.filter(x => !have.has(x.drug_id || x.name)).map(x => fixQty({ ...base(x, { qty: x.qty, signa: x.signa }), ...(x.racik_no ? { racik_no: x.racik_no + off, racik_form: x.racik_form, racik_qty: x.racik_qty, racik_dose: x.racik_dose, racik_note: x.racik_note || '' } : {}) }));
    setCart(c => [...c, ...fresh]); if (t.prep) setPrep(p => mergePrep(p, t.prep)); setTarget(null); setUsedTpl(t.id); setView('cart');
    toast('Template dimuat', `${t.name} · ${fresh.length} obat${t.prep?.items?.length ? ` · ${t.prep.items.length} alat/persiapan` : ''}${fresh.length < t.items.length ? ` (${t.items.length - fresh.length} sudah ada)` : ''}`);
  };
  const delTpl = async t => { if (!confirm(`Hapus template "${t.name}"?`)) return; try { await api(`/api/cws/templates/${t.id}`, 'DELETE'); loadTpls(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const pkgRows = pkg => {
    const rows = []; let missing = 0;
    for (const it of pkg.items) {
      if (it.drug) rows.push(base(it.drug, { qty: it.qty, signa: it.signa, note: it.note }));
      else if (it.alt) rows.push(base(it.alt, { qty: it.alt_qty ?? it.qty, signa: it.alt_signa ?? it.signa, note: `Pengganti ${it.label}. ${it.note || ''}`.trim().slice(0, 300) }));
      else missing++;
    }
    return { rows, missing };
  };
  const usePkg = pkg => {
    const { rows, missing } = pkgRows(pkg);
    const fresh = rows.filter(r => !inCart.has(r.drug_id));
    setCart(c => [...c, ...fresh]); setPrep(p => mergePrep(p, { name: pkg.name, items: pkg.prep })); setPreview(null); setView('cart');
    toast('Paket dimuat', `${pkg.name} · ${fresh.length} obat · ${pkg.prep.length} alat/persiapan${missing ? ` · ${missing} obat tidak ada di formularium` : ''}`, missing ? 'warn' : 'ok');
  };
  const savePkg = async pkg => {
    const { rows } = pkgRows(pkg);
    try { await api('/api/cws/templates', 'POST', { kind: 'RX', name: pkg.name, shared: false, items: rows.map(toPayload), prep: { name: pkg.name, items: pkg.prep } }); toast('Disimpan ke template Anda', pkg.name); loadTpls(); setPreview(null); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  };

  /* ---------- kirim ---------- */
  async function submit(confirm_duplicate = false, ack = {}) {
    const miss = cart.findIndex(x => !isRacik(x) && !String(x.signa || '').trim());
    if (miss >= 0) { toast('Aturan pakai belum diisi', `${cart[miss].name}: isi signa sebelum mengirim.`, 'warn'); setView('cart'); setTimeout(() => document.querySelector(`[data-sig="${miss}"]`)?.focus(), 50); return undefined; }
    const rk = blocks.find(b => b.type === 'racik' && !String(b.signa || '').trim());
    if (rk) { toast('Aturan pakai racikan belum diisi', `Racik ${rk.no}: isi signa sebelum mengirim.`, 'warn'); setView('cart'); setTimeout(() => document.querySelector(`[data-rsig="${rk.no}"]`)?.focus(), 50); return undefined; }
    setBusy(true);
    try {
      const r = await api(`/api/cws/encounters/${id}/prescriptions`, 'POST', { ...opt, items: cart.map(toPayload), prep: prep?.items?.length ? prep : null, idempotency_key: uid(), confirm_duplicate, template_id: usedTpl, orms_request_id: opId || null, ...ack });
      toast('Resep terkirim ke farmasi', r.number); setCart([]); setPrep(null); setTarget(null); setUsedTpl(null); setOpt({ cito: false, kind: 'regular', note: '' }); setDdd(null); setOpId(''); setView('pick'); reload();
    } catch (e) {
      if (e.code === 'CWS-DUP' && confirm(`${e.message}\n\nTetap kirim?`)) return submit(true, ack);
      if (e.code === 'CWS-DDD') { setDdd({ alerts: e.data?.alerts || [], reason: ack.ddd_reason || '', dup: confirm_duplicate, msg: e.message }); return undefined; }
      toast('Gagal', e.message, 'danger');
    } finally { setBusy(false); }
    return undefined;
  }
  const cancel = async p => { const reason = prompt(`Batalkan resep ${p.number}? Alasan:`); if (!reason) return; try { await api(`/api/cws/prescriptions/${p.id}`, 'POST', { reason }); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } };

  const al = allergyState(d);
  const freq = (stats?.freqRx || []).filter(x => !term);
  const noSigN = cart.filter(x => !isRacik(x) && !String(x.signa || '').trim()).length + blocks.filter(b => b.type === 'racik' && !String(b.signa || '').trim()).length;
  const tplShown = (tpls || []).filter(t => tplFilter === 'all' || (t.tpl_type || 'obat') === tplFilter);
  const tplCount = k => (tpls || []).filter(t => (t.tpl_type || 'obat') === k).length;
  const prepN = prep?.items?.length || 0;

  return (
    <div className="rc">
      {!hideAllergy && <p className={`as-al ${al.kind} as-rx rc-al`}>{al.kind === 'none' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
        <span>{al.kind === 'unknown' ? 'Alergi belum dikaji — tanyakan sebelum meresepkan.' : al.text}</span></p>}
      {can.order && <>
        <div className="rc-cq">
          <div className="seg rc-ms" role="tablist" aria-label="Tampilan resep">
            <button role="tab" aria-selected={view === 'pick'} className={view === 'pick' ? 'on' : ''} onClick={() => setView('pick')}><Search size={14} /> Pilih</button>
            <button role="tab" aria-selected={view === 'cart'} className={view === 'cart' ? 'on' : ''} onClick={() => setView('cart')}><Pill size={14} /> Resep{nDrugs > 0 && <em className="rc-n">{nDrugs}</em>}</button></div>
          <div className={`rc-grid v-${view}`}>
            {/* ============ PILIH ============ */}
            <section className="ehr-card rc-pick">
              <div className="rc-pick-h">
                <div className="seg rc-side" role="tablist">{[['obat', 'Obat', Pill], ['tpl', 'Template', Bookmark], ['paket', 'Paket', Scissors]].map(([k, l, I]) => <button key={k} role="tab" aria-selected={side === k} className={side === k ? 'on' : ''} onClick={() => setSide(k)}><I size={14} /> <span>{l}</span></button>)}</div>
                <button className="icon-btn" aria-label="Statistik pemakaian" title="Statistik pemakaian" onClick={() => setStatOpen(true)}><BarChart3 size={16} /></button></div>

              {side === 'obat' && <>
                {target && <div className="rc-tgt" role="status"><FlaskConical size={15} /><span>Menambah komponen <b>Racik {target.no}</b></span>
                  <button className="btn sm primary" onClick={() => { setTarget(null); setView('cart'); }}><Check size={14} /> Selesai</button></div>}
                <div className="search-box rc-q"><Search size={15} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder={target ? `Cari obat untuk Racik ${target.no}…` : 'Cari obat formularium…'} aria-label="Cari obat"
                  onKeyDown={e => { if (e.key === 'Enter' && drugs?.[0]) { e.preventDefault(); pickDrug(drugs[0]); } }} />{term && <button className="icon-btn" onClick={() => setTerm('')} aria-label="Hapus pencarian"><X size={14} /></button>}</div>
                {freq.length > 0 && <div className="rc-chips" aria-label="Sering Anda resepkan"><Activity size={13} /><em className="rc-lbl">Sering</em>
                  {freq.map(x => <button key={x.id} type="button" className={inCart.has(x.id) ? 'on' : ''} onClick={() => pickDrug(x, { qty: Number(x.qty) || 1, signa: x.signa || '' })} title={x.signa ? `Signa terakhir: ${x.signa}` : undefined}>
                    {inCart.has(x.id) ? <Check size={12} /> : <Plus size={12} />}<span>{x.name}</span></button>)}</div>}
                <ul className="rc-list">{!drugs && [0, 1, 2, 3].map(i => <li key={i} className="skl" />)}
                  {drugs?.map(dr => { const on = inCart.has(dr.id); return <li key={dr.id}><button disabled={!can.order} className={on ? 'on' : ''} onClick={() => pickDrug(dr)} aria-label={`${on ? 'Sudah di resep' : 'Tambah'} ${dr.name}`}>
                    <span className="rc-dn"><b>{dr.name}</b><small>{[dr.form, dr.route].filter(Boolean).join(' · ')}{dr.high_alert && <i className="ha">HA</i>}{dr.narcotic && <i className="ha nk">N</i>}{dr.fornas && <i className="rc-fn">Fornas</i>}{!dr.verified && <i className="rc-uv">perlu verifikasi</i>}</small></span>
                    <span className="rc-add">{on ? <Check size={16} /> : <Plus size={16} />}</span></button></li>; })}
                  {drugs && !drugs.length && <li className="rc-none"><Search size={20} /><p>“{term}” tidak ada di formularium</p></li>}</ul>
              </>}

              {side === 'tpl' && <>
                <div className="rc-chips rc-filter" role="group" aria-label="Jenis template">
                  {[['all', 'Semua'], ...Object.entries(TPL_TYPES).map(([k, [l]]) => [k, l])].map(([k, l]) => <button key={k} type="button" className={tplFilter === k ? 'on' : ''} aria-pressed={tplFilter === k} onClick={() => setTplFilter(k)}>{l}{k !== 'all' && tpls && <small>{tplCount(k)}</small>}</button>)}</div>
                {!tpls && <ul className="rc-list">{[0, 1, 2].map(i => <li key={i} className="skl" />)}</ul>}
                {tpls && !tplShown.length && <div className="rc-empty sm"><Bookmark size={22} /><b>{tpls.length ? 'Tidak ada template jenis ini' : 'Belum ada template'}</b><span>Susun resep lalu simpan sebagai template.</span></div>}
                <ul className="rc-tpls">{tplShown.map(t => { const [tl, TI] = TPL_TYPES[t.tpl_type || 'obat'] || TPL_TYPES.obat; const rk = countRacik(t.items); const single = t.items.length - t.items.filter(isRacik).length;
                  return <li key={t.id}><button type="button" className="rc-tpl" onClick={() => useTpl(t)} aria-label={`Pakai template ${t.name}`}>
                    <span className={`rc-ti ${t.tpl_type || 'obat'}`}><TI size={16} /></span>
                    <span className="rc-tt"><b>{t.name}</b><small>{[single ? `${single} obat` : '', rk ? `${rk} racik` : '', t.prep?.items?.length ? `${t.prep.items.length} alat/persiapan` : ''].filter(Boolean).join(' · ')}{t.shared && ` · ${t.mine ? 'dibagikan' : t.owner_name}`}</small></span>
                    <span className="rc-tk">{tl}</span><ChevronRight size={15} /></button>
                    {t.mine && <button className="icon-btn" title="Hapus template" aria-label={`Hapus template ${t.name}`} onClick={() => delTpl(t)}><Trash2 size={14} /></button>}</li>; })}</ul>
              </>}

              {side === 'paket' && <>
                <p className="rc-hint"><AlertTriangle size={13} /> Rekomendasi awal — wajib disahkan Komite Farmasi & Terapi.</p>
                {!pkgs && <ul className="rc-list">{[0, 1, 2].map(i => <li key={i} className="skl" />)}</ul>}
                {opSel && <p className="rc-hint rc-hint-op"><Scissors size={13} /> Untuk <b>{opSel.number}</b> · {opSel.procedure}{opSel.n_proc > 1 ? ` +${opSel.n_proc - 1}` : ''}. Saran paket hanya dari kata kunci nama tindakan; dokter memilih sendiri.</p>}
                <ul className="rc-tpls">{[...(pkgs?.packages || [])].sort((a, b) => Number(suggest.has(b.id)) - Number(suggest.has(a.id))).map(p => <li key={p.id}><button type="button" className="rc-tpl" onClick={() => setPreview(p)} aria-label={`Lihat ${p.name}`}>
                  <span className="rc-ti operasi"><Scissors size={16} /></span>
                  <span className="rc-tt"><b>{p.name}{suggest.has(p.id) && <em className="rc-sug">Disarankan</em>}</b><small>{p.summary} · {p.items.length} obat · {p.prep.length} alat/persiapan</small></span><ChevronRight size={15} /></button></li>)}</ul>
              </>}
            </section>

            {/* ============ RESEP ============ */}
            <section className="ehr-card rc-cart">
              <header className="rc-ch"><h3><Pill size={17} /> Resep baru{nDrugs > 0 && <em className="rc-n">{nDrugs}</em>}</h3>
                <button type="button" className={`rc-cito${opt.cito ? ' on' : ''}`} aria-pressed={opt.cito} onClick={() => setOpt(o => ({ ...o, cito: !o.cito }))}><Zap size={13} /> CITO</button></header>
              <div className="seg rc-kind" role="radiogroup" aria-label="Jenis resep">{RX_KIND.map(([k, l]) => <button key={k} role="radio" aria-checked={opt.kind === k} className={opt.kind === k ? 'on' : ''} onClick={() => setOpt(o => ({ ...o, kind: k }))}>{l}</button>)}</div>
              <div className="rc-adds"><button type="button" className="btn sm" onClick={startRacik}><FlaskConical size={14} /> Racik</button>
                {!prep && <button type="button" className="btn sm" onClick={() => setPrep({ name: '', items: [] })}><Scissors size={14} /> Paket operasi</button>}</div>
              {links.length > 0 && <label className={`rc-op${opId ? ' on' : ''}`}><Scissors size={14} aria-hidden="true" /><span>Untuk operasi</span>
                <select value={opId} onChange={e => setOpId(e.target.value)} aria-label="Tautkan resep ke permintaan operasi">
                  <option value="">Tidak ditautkan</option>
                  {links.map(l => <option key={l.request_id} value={l.request_id}>{l.number} · {l.procedure}{l.n_proc > 1 ? ` +${l.n_proc - 1}` : ''} · {l.scheduled_start ? `${fmtTime(l.scheduled_start)} ${l.room_code || ''}` : 'belum dijadwalkan'}</option>)}</select></label>}

              {!nCount && !prep ? <div className="rc-empty"><Pill size={26} /><b>Resep kosong</b><span>Pilih obat, template, atau paket.</span></div>
                : <ol className="rc-items">
                  {blocks.map(b => b.type === 'single'
                    ? <SingleItem key={b.item._k} x={b.item} i={b.idx} chk={chk} lv={lvOf(b.idx)} upd={upd} remove={removeItem} noteOpen={noteOpen} setNoteOpen={setNoteOpen} />
                    : <RacikCard key={`r${b.no}`} g={b} chk={chk} lvOf={lvOf} cart={cart} active={target?.no === b.no} setGroup={setGroup} upd={upd} removeItem={removeItem} removeGroup={removeGroup}
                      activate={() => { setTarget({ no: b.no, form: b.form, qty: b.qty, signa: b.signa }); setView('pick'); setSide('obat'); }} />)}
                  {target && !blocks.some(b => b.type === 'racik' && b.no === target.no) && <RacikCard key={`r${target.no}`} g={{ no: target.no, form: target.form, qty: target.qty, signa: target.signa, note: target.note || '', items: [], idxs: [] }} chk={chk} lvOf={lvOf} cart={cart} active
                    setGroup={setGroup} upd={upd} removeItem={removeItem} removeGroup={removeGroup} activate={() => { setView('pick'); setSide('obat'); }} />}
                </ol>}
              <datalist id="signa-list">{SIGNA_LIST.map(s => <option key={s} value={s} />)}</datalist>
              {prep && <PrepCard prep={prep} setPrep={setPrep} pkgs={pkgs} />}
              {cart.some(x => x.high_alert) && <p className="rc-ha"><AlertTriangle size={14} /> Ada obat <b>high alert</b>: cek ganda independen saat pemberian.</p>}
              {chk?.alerts?.length > 0 && <DddAlerts alerts={chk.alerts} />}
              {nDrugs > 0 && <input className="rc-fnote" value={opt.note} onChange={e => setOpt(o => ({ ...o, note: e.target.value }))} placeholder="Catatan untuk farmasi (opsional)" aria-label="Catatan untuk farmasi" />}
              <div className="rc-acts">{(nDrugs > 0 || prep) && <><button className="btn ghost sm" onClick={clearAll}><Trash2 size={14} /> Kosongkan</button>
                {nDrugs > 0 && <button className="btn sm" onClick={() => setSaveTpl(true)}><Save size={14} /> Template</button>}</>}
                <button className="btn primary" disabled={!nDrugs || busy} onClick={() => submit()}><Send size={15} /> {busy ? 'Mengirim…' : `Kirim ke Farmasi${nDrugs ? ` (${nDrugs})` : ''}`}</button></div>
            </section>
          </div>
          {view === 'pick' && nDrugs > 0 && <button type="button" className="rc-float" onClick={() => setView('cart')}><Pill size={16} /><span><b>{nDrugs} obat di resep</b><small>{noSigN ? `${noSigN} belum ada aturan pakai` : 'Siap dikirim'}</small></span><ChevronRight size={18} /></button>}
        </div>
      </>}

      <History list={d.prescriptions} can={can} id={id} toast={toast} reload={reload} cancel={cancel} />

      {preview && <PackagePreview pkg={preview} refs={pkgs?.refs || {}} phases={pkgs?.phases || {}} onClose={() => setPreview(null)} onUse={() => usePkg(preview)} onSave={() => savePkg(preview)} rows={pkgRows(preview)} />}
      {saveTpl && <SaveTplModal cart={cart} prep={prep} onClose={() => setSaveTpl(false)} toast={toast} onSaved={loadTpls} />}
      {statOpen && <Modal title="Statistik pemakaian saya" onClose={() => setStatOpen(false)} wide><MyStats data={stats || undefined} /></Modal>}
      {ddd && (() => { const danger = ddd.alerts.some(a => a.level === 'danger'); const ok = !danger || ddd.reason.trim().length >= 10; return (
        <Modal title={ddd.alerts.some(a => a.code === 'ALLERGY') ? 'Obat bertentangan dengan alergi pasien' : danger ? 'Dosis melebihi batas aman' : 'Konfirmasi alert peresepan'} onClose={() => setDdd(null)}
          footer={<><button className="btn" onClick={() => setDdd(null)}>Perbaiki resep</button>
            <button className={`btn ${danger ? 'danger' : 'primary'}`} disabled={!ok || busy} onClick={() => submit(ddd.dup, { ddd_ack: true, ddd_reason: ddd.reason.trim() })}>{busy ? 'Mengirim…' : danger ? 'Kirim dengan alasan' : 'Saya sudah meninjau, kirim'}</button></>}>
          <p className="muted small">{ddd.msg} Konfirmasi Anda tercatat dan terlihat oleh farmasi saat telaah resep.</p>
          <DddAlerts alerts={ddd.alerts.filter(a => a.level !== 'info')} />
          {danger && <label>Alasan klinis (wajib, min. 10 karakter)<textarea rows={3} value={ddd.reason} onChange={e => setDdd(x => ({ ...x, reason: e.target.value }))} placeholder="mis. dosis loading sesuai protokol, sudah dikonsultasikan dengan apoteker" autoFocus /></label>}
        </Modal>); })()}
    </div>
  );
}

/* ---------- baris obat biasa ---------- */
function DddLine({ r, lv }) {
  if (!r || !(r.atc_code || r.daily_text)) return null;
  return <span className={`rx-ddd ${lv}`} title={r.atc_name ? `${r.atc_code} ${r.atc_name}` : r.atc_code || ''}><Gauge size={12} aria-hidden="true" />{r.daily_text ? <b>{r.daily_text}/hari</b> : r.prn ? <b>k/p</b> : null}
    {r.ratio != null && <span>{String(Math.round(r.ratio * 100) / 100).replace('.', ',')} DDD</span>}{r.days != null && r.days >= 1 && <span>{Math.floor(r.days)} hari</span>}{r.atc_code && <code>{r.atc_code}</code>}</span>;
}
function Stepper({ value, onChange, min = 1, step = 1, label, wide }) {
  const v = nOf(value);
  return <div className={`rc-stp${wide ? ' w' : ''}`}><button type="button" className="icon-btn" onClick={() => onChange(Math.max(min, r2(v - step)))} aria-label={`Kurangi ${label}`}><Minus size={12} /></button>
    <input type="number" inputMode="decimal" min={min} step={step} value={value} onChange={e => onChange(e.target.value)} aria-label={label} />
    <button type="button" className="icon-btn" onClick={() => onChange(r2(v + step))} aria-label={`Tambah ${label}`}><Plus size={12} /></button></div>;
}
function SingleItem({ x, i, chk, lv, upd, remove, noteOpen, setNoteOpen }) {
  const noSig = !String(x.signa || '').trim();
  return <li className={`rc-it lv-${lv}`}>
    <div className="rc-it-h"><span className="rc-it-t"><b>{x.name}</b><small>{x.route}{x.high_alert && <i className="ha" title="High alert — double check">HA</i>}{x.narcotic && <i className="ha nk" title="Narkotika/psikotropika">N</i>}</small></span>
      <button className="icon-btn" onClick={() => remove(i)} aria-label={`Hapus ${x.name}`}><Trash2 size={14} /></button></div>
    <DddLine r={chk?.items?.[i]} lv={lv} />
    <div className="rc-it-f">
      <div className="rc-qty"><span className="rc-fl">Jumlah</span><Stepper value={x.qty} onChange={v => upd(i, 'qty', v)} label={`Jumlah ${x.name}`} /><small>{x.unit}</small></div>
      <div className="rc-sig"><span className="rc-fl">Aturan pakai</span><input data-sig={i} className={noSig ? 'need' : ''} value={x.signa} onChange={e => upd(i, 'signa', e.target.value)} placeholder="mis. 3 x 1 tab sesudah makan" list="signa-list" aria-label={`Aturan pakai ${x.name}`} />
        <div className="rc-sq">{SIGNA_Q.map(s => <button key={s} type="button" className={x.signa === s ? 'on' : ''} onClick={() => upd(i, 'signa', s)}>{s}</button>)}</div></div></div>
    {noteOpen[x._k] || x.note ? <input className="rc-note" value={x.note || ''} onChange={e => upd(i, 'note', e.target.value)} placeholder="Catatan obat (opsional)" aria-label={`Catatan ${x.name}`} autoFocus={noteOpen[x._k] && !x.note} />
      : <button type="button" className="link small rc-note-b" onClick={() => setNoteOpen(o => ({ ...o, [x._k]: true }))}><Plus size={12} /> Catatan</button>}
  </li>;
}

/* ---------- racikan: bentuk, jumlah sediaan, aturan pakai, dan komponen ----------
   Sirup racik (v0.99): satu botol; jumlah = volume botol (mL); takaran komponen per sendok takar (5 mL):
   padat (tablet digerus) = jumlah tablet per sendok; cair (sirup/suspensi) = mL per sendok. Pembawa dicatat di catatan racikan. */
const SIRUP_SIGNA_Q = ['3 x 1 sdt', '3 x 1/2 sdt', '2 x 1 sdt', '3 x 2 sdt'];
const LIQ_ML = [1, 2.5, 5];
function RacikCard({ g, chk, lvOf, cart, active, setGroup, upd, removeItem, removeGroup, activate }) {
  const F = RACIK_FORMS[g.form] || RACIK_FORMS.puyer;
  const sirup = !!F.liquid;
  const noSig = !String(g.signa || '').trim();
  const idxOf = x => cart.indexOf(x);
  const liqSum = r2(g.items.filter(isLiqComp).reduce((n, x) => n + nOf(x.racik_dose), 0));
  const over = sirup && liqSum > RACIK_SPOON_ML;
  const vol = nOf(g.qty);
  const pickForm = k => setGroup(g.no, { racik_form: k, ...(k === 'sirup' && g.form !== 'sirup' ? { racik_qty: 60 } : k !== 'sirup' && g.form === 'sirup' ? { racik_qty: 10 } : {}) });
  return <li className={`rc-rk${active ? ' act' : ''}`}>
    <header><span className="rc-rk-n"><FlaskConical size={15} /> Racik {g.no}</span>
      <div className="seg sm rc-forms" role="radiogroup" aria-label={`Bentuk racikan ${g.no}`}>{Object.entries(RACIK_FORMS).map(([k, f]) => <button key={k} role="radio" aria-checked={g.form === k} className={g.form === k ? 'on' : ''} onClick={() => pickForm(k)} title={f.label}>{f.short}</button>)}</div>
      <button className="icon-btn" onClick={() => removeGroup(g.no)} aria-label={`Hapus racikan ${g.no}`}><Trash2 size={14} /></button></header>
    <div className="rc-it-f">
      <div className="rc-qty"><span className="rc-fl">{sirup ? 'Volume botol' : 'Jumlah'}</span><Stepper value={g.qty} step={sirup ? 10 : 1} min={sirup ? RACIK_VOL.min : 1} onChange={v => setGroup(g.no, { racik_qty: v })} label={sirup ? `Volume botol racikan ${g.no}` : `Jumlah ${F.unit} racikan ${g.no}`} /><small>{F.unit}</small>
        {sirup && <div className="rc-fr">{RACIK_VOL.presets.map(v => <button key={v} type="button" className={vol === v ? 'on' : ''} onClick={() => setGroup(g.no, { racik_qty: v })} aria-label={`Volume ${v} mL`}>{v}</button>)}</div>}</div>
      <div className="rc-sig"><span className="rc-fl">Aturan pakai</span><input data-rsig={g.no} className={noSig ? 'need' : ''} value={g.signa || ''} onChange={e => setGroup(g.no, { signa: e.target.value })} placeholder={sirup ? 'mis. 3 x 1 sdt' : `mis. 3 x 1 ${F.unit}`} list="signa-list" aria-label={`Aturan pakai racikan ${g.no}`} />
        <div className="rc-sq">{(sirup ? SIRUP_SIGNA_Q : RK_SIGNA_Q).map(s => <button key={s} type="button" className={g.signa === s ? 'on' : ''} onClick={() => setGroup(g.no, { signa: s })}>{s}</button>)}</div></div></div>
    {sirup && <div className="rc-veh"><span className="rc-fl">Pembawa</span><input value={g.note || ''} maxLength={RACIK_NOTE_MAX} onChange={e => setGroup(g.no, { racik_note: e.target.value })} placeholder={`ad ${vol || 60} mL dengan…`} aria-label={`Pembawa racikan ${g.no}`} />
      <div className="rc-sq">{RACIK_VEHICLES.map(v => <button key={v} type="button" className={g.note === v ? 'on' : ''} onClick={() => setGroup(g.no, { racik_note: v })}>{v}</button>)}</div></div>}
    <ul className="rc-comps">
      {g.items.map(x => { const i = idxOf(x); const lv = lvOf(i); const st = parseStrength(x.strength); const dose = nOf(x.racik_dose); const liq = isLiqComp(x); const per = sirup ? 'sendok' : F.unit;
        return <li key={x._k} className={`rc-comp lv-${lv}`}>
          <div className="rc-comp-h"><span className="rc-it-t"><b>{x.name}</b><small>{!liq && st && dose > 0 ? `${amt(st.value * dose, st.uom)} per ${per} · ` : ''}total {r2(nOf(x.qty))} {x.unit}{x.high_alert && <i className="ha">HA</i>}{x.narcotic && <i className="ha nk">N</i>}</small></span>
            <button className="icon-btn" onClick={() => removeItem(i)} aria-label={`Hapus ${x.name} dari racikan`}><Trash2 size={14} /></button></div>
          <DddLine r={chk?.items?.[i]} lv={lv} />
          <div className="rc-dose"><span className="rc-fl">{liq ? 'mL' : 'Takaran'} per {per}</span>
            <Stepper value={x.racik_dose} step={liq ? 0.5 : nOf(x.racik_dose) < 1 ? 0.25 : 0.5} min={liq ? 0.5 : 0.25} onChange={v => upd(i, 'racik_dose', v)} label={`Takaran ${x.name}`} />
            <div className="rc-fr">{liq ? LIQ_ML.map(v => <button key={v} type="button" className={nOf(x.racik_dose) === v ? 'on' : ''} onClick={() => upd(i, 'racik_dose', v)} aria-label={`Takaran ${v} mL`}>{String(v).replace('.', ',')}</button>)
              : RACIK_FRACTIONS.map(([v, l]) => <button key={v} type="button" className={nOf(x.racik_dose) === v ? 'on' : ''} onClick={() => upd(i, 'racik_dose', v)} aria-label={`Takaran ${l} ${x.unit}`}>{l}</button>)}</div><small>{liq ? 'mL' : x.unit}</small></div>
        </li>; })}
      {!g.items.length && <li className="rc-comp-e">Pilih obat di daftar untuk menjadi komponen racikan ini.</li>}
    </ul>
    {over && <p className="rc-warn" role="alert"><AlertTriangle size={13} /> Komponen cair {String(liqSum).replace('.', ',')} mL per sendok melebihi {RACIK_SPOON_ML} mL — kurangi takarannya.</p>}
    <footer><button type="button" className={`btn sm${active ? ' primary' : ''}`} onClick={activate} aria-pressed={active}><Plus size={14} /> {active ? 'Pilih obat…' : 'Komponen'}</button>
      {g.items.length > 0 && <small className="muted">{g.items.length} komponen{sirup ? ` · 1 sendok = ${RACIK_SPOON_ML} mL · ${r2(vol / RACIK_SPOON_ML)} sendok` : ''}</small>}</footer>
  </li>;
}

/* ---------- bagian non-obat paket operasi ---------- */
function PrepCard({ prep, setPrep, pkgs }) {
  const [cat, setCat] = useState('alkes');
  const [txt, setTxt] = useState('');
  const [open, setOpen] = useState({});
  const sugg = useMemo(() => [...new Set((pkgs?.packages || []).flatMap(p => p.prep.map(x => x.name)))].sort(), [pkgs]);
  const items = prep.items;
  const add = e => { e?.preventDefault(); const name = txt.trim(); if (!name) return; if (items.some(x => x.name.toLowerCase() === name.toLowerCase() && x.cat === cat)) { setTxt(''); return; }
    setPrep(p => ({ ...p, items: [...p.items, { cat, name: name.slice(0, 200), qty: cat === 'persiapan' ? null : 1, unit: '', note: '' }] })); setOpen(o => ({ ...o, [cat]: true })); setTxt(''); };
  const setItem = (k, patch) => setPrep(p => ({ ...p, items: p.items.map((x, j) => (j === k ? { ...x, ...patch } : x)) }));
  return <section className="rc-pp" aria-label="Paket operasi">
    <header><Scissors size={15} /><input className="rc-pp-name" value={prep.name} onChange={e => setPrep(p => ({ ...p, name: e.target.value }))} placeholder="Nama paket (mis. Paket SC)" aria-label="Nama paket operasi" maxLength={120} />
      <button className="icon-btn" onClick={() => { if (!items.length || confirm('Hapus paket operasi dari resep ini?')) setPrep(null); }} aria-label="Hapus paket operasi"><X size={15} /></button></header>
    {Object.entries(PREP_CATS).map(([c, label]) => { const rows = items.map((x, k) => [x, k]).filter(([x]) => x.cat === c); const o = !!open[c];
      return <div key={c} className="rc-pp-g"><button type="button" className="rc-pp-t" aria-expanded={o} onClick={() => setOpen(s => ({ ...s, [c]: !o }))}>{o ? <ChevronDown size={14} /> : <ChevronRight size={14} />}<span>{label}</span><em>{rows.length}</em></button>
        {o && <ul>{rows.map(([x, k]) => <li key={k}><span className="rc-pp-n">{x.name}{x.note && <small>{x.note}</small>}</span>
          {c !== 'persiapan' && <input className="rc-pp-q" type="number" min="0" inputMode="decimal" value={x.qty ?? ''} onChange={e => setItem(k, { qty: e.target.value === '' ? null : e.target.value })} aria-label={`Jumlah ${x.name}`} />}
          {c !== 'persiapan' && x.unit && <small>{x.unit}</small>}
          <button className="icon-btn" onClick={() => setPrep(p => ({ ...p, items: p.items.filter((_, j) => j !== k) }))} aria-label={`Hapus ${x.name}`}><X size={13} /></button></li>)}
          {!rows.length && <li className="rc-pp-e">Belum ada.</li>}</ul>}</div>; })}
    <form className="rc-pp-add" onSubmit={add}>
      <select value={cat} onChange={e => setCat(e.target.value)} aria-label="Jenis">{Object.entries(PREP_CATS).map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select>
      <input value={txt} onChange={e => setTxt(e.target.value)} list="rc-prep-list" placeholder="Tambah instrumen / alkes / persiapan…" aria-label="Tambah item paket" maxLength={200} />
      <button className="btn sm primary" type="submit" aria-label="Tambah item"><Plus size={14} /></button>
      <datalist id="rc-prep-list">{sugg.map(s => <option key={s} value={s} />)}</datalist></form>
  </section>;
}

/* ---------- pratinjau rekomendasi paket ---------- */
function PackagePreview({ pkg, refs, phases, rows, onClose, onUse, onSave }) {
  const missing = rows.missing;
  return <Modal wide title={pkg.name} onClose={onClose} footer={<><button className="btn" onClick={onSave}><Save size={14} /> Simpan ke template saya</button><button className="btn primary" onClick={onUse}><Plus size={14} /> Pakai di resep</button></>}>
    <p className="rc-pv-sum">{pkg.summary}</p>
    <p className="rc-hint"><AlertTriangle size={13} /> Rekomendasi awal, bukan protokol RS. Dokter dapat mengubah isi; validasi resep tetap berjalan; wajib disahkan KFT.</p>
    {missing > 0 && <p className="nc-callout warn"><AlertTriangle size={15} /> {missing} obat tidak ada di formularium dan tidak akan dimuat. Tambahkan pengganti sendiri.</p>}
    <h4 className="rc-pv-h">Obat</h4>
    {['pra', 'intra', 'pasca'].map(ph => { const its = pkg.items.filter(x => x.phase === ph); return its.length ? <div key={ph} className="rc-pv-g"><small>{phases[ph] || ph}</small>
      <ul>{its.map((it, k) => { const dr = it.drug || it.alt; const sub = !it.drug && it.alt;
        return <li key={k} className={dr ? '' : 'miss'}><b>{dr ? dr.name : it.label}</b>{sub && <i className="rc-sub">pengganti</i>}{!dr && <i className="rc-sub warn">tidak ada di formularium</i>}
          <span>{sub ? it.alt_signa ?? it.signa : it.signa}</span>{it.note && <small>{it.note}</small>}</li>; })}</ul></div> : null; })}
    <h4 className="rc-pv-h">Alat & persiapan</h4>
    {Object.entries(PREP_CATS).map(([c, label]) => { const its = pkg.prep.filter(x => x.cat === c); return its.length ? <div key={c} className="rc-pv-g"><small>{label}</small>
      <ul>{its.map((x, k) => <li key={k}><b>{x.name}</b>{x.std && <i className="rc-sub">{x.std}</i>}{(x.qty != null || x.unit) && <span>{x.qty != null ? `${x.qty} ` : ''}{x.unit}</span>}{x.note && <small>{x.note}</small>}</li>)}</ul></div> : null; })}
    <details className="rc-pv-as"><summary>Asumsi & acuan ({pkg.assumptions.length + pkg.refs.length})</summary>
      <b>Asumsi — perlu disahkan KFT</b><ul>{pkg.assumptions.map((a, k) => <li key={k}>{a}</li>)}</ul>
      <b>Acuan</b><ul>{pkg.refs.map(k => <li key={k}>{refs[k] || k}</li>)}</ul></details>
  </Modal>;
}

/* ---------- simpan template ---------- */
function SaveTplModal({ cart, prep, onClose, toast, onSaved }) {
  const [name, setName] = useState(prep?.name || ''); const [shared, setShared] = useState(false); const [busy, setBusy] = useState(false);
  const type = templateType(cart, prep);
  const [tl, TI] = TPL_TYPES[type];
  const save = async () => { setBusy(true); try { await api('/api/cws/templates', 'POST', { kind: 'RX', name, shared, items: cart.map(toPayload), prep: prep?.items?.length ? { ...prep, name: prep.name || name } : null }); toast('Template tersimpan', name); onSaved(); onClose(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); } };
  return <Modal title="Simpan sebagai template" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !name.trim()} onClick={save}>Simpan</button></>}>
    <label>Nama template<input value={name} onChange={e => setName(e.target.value)} placeholder="mis. Dengue dewasa – IGD" autoFocus maxLength={80} /></label>
    <p className="rc-sv"><span className={`rc-ti ${type}`}><TI size={15} /></span><b>{tl}</b><span>{cart.length - cart.filter(isRacik).length} obat · {countRacik(cart)} racik{prep?.items?.length ? ` · ${prep.items.length} alat/persiapan` : ''}</span></p>
    <label className="check"><input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} /> Bagikan ke dokter lain (hanya baca)</label>
  </Modal>;
}

/* ---------- daftar resep episode ini ---------- */
function History({ list, can, id, toast, reload, cancel }) {
  const [open, setOpen] = useState(() => new Set(list[0] ? [list[0].id] : []));
  const toggle = k => setOpen(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  if (!list.length) return null;
  return <section className="ehr-card rc-hist"><header><h3>Resep episode ini</h3><small className="muted">{list.length}</small></header>
    {list.map(p => { const o = open.has(p.id); const bl = groupItems(p.items); const summary = bl.map(b => (b.type === 'single' ? b.item.name : `Racik ${b.no}`)).join(', ');
      return <div key={p.id} className={`rc-rx${o ? ' open' : ''}`}>
        <button type="button" className="rc-rx-h" aria-expanded={o} onClick={() => toggle(p.id)}>{o ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          <span className="rc-rx-t"><b>{p.number}</b>{p.cito && <span className="pill-mini bad">CITO</span>}{p.kind !== 'regular' && <span className="pill-mini">{p.kind === 'pulang' ? 'Obat pulang' : 'Plan'}</span>}{p.prep?.items?.length > 0 && <span className="pill-mini"><Scissors size={10} /> Paket</span>}{p.orms && <span className="pill-mini" title={`${p.orms.procedure || ''}${p.orms.at ? ` · ${fmtTime(p.orms.at)} ${p.orms.room || ''}` : ''}`}>Operasi {p.orms.number}</span>}<St m={RX_ST} s={p.status} /></span>
          <small className="muted">{p.prescriber_name} · {fmtTime(p.created_at)}</small>{!o && <small className="rc-rx-s">{summary}</small>}</button>
        {o && <div className="rc-rx-b">
          <ul className="rc-rx-l">{bl.map(b => b.type === 'single' ? <RxLine key={b.item.id} i={b.item} /> : <li key={`r${b.no}`} className="rc-rx-rk"><span className="rc-tag">Racik {b.no}<i>{RACIK_FORMS[b.form]?.label} · {Number(b.qty)} {RACIK_FORMS[b.form]?.unit}</i></span><small className="muted">{b.signa}{b.note ? ` · ${b.note}` : ''}</small>
            <ul>{b.items.map(i => <RxLine key={i.id} i={i} comp />)}</ul></li>)}</ul>
          <PrepSummary prep={p.prep} />
          {p.ddd_override_reason && <small className="muted">Alasan klinis: {p.ddd_override_reason}</small>}
          {p.verify_note && !p.pharmacy_changed && <small className="muted">Farmasi: {p.verify_note}</small>}{p.cancel_reason && <small className="bad-txt">{p.cancel_reason}</small>}
          {can.order && p.status === 'ordered' && <button className="link danger small" onClick={() => cancel(p)}>Batalkan resep</button>}</div>}
        {p.pharmacy_changed && p.intervention && <RxFeedback p={p} id={id} can={can} toast={toast} reload={reload} />}
      </div>; })}
  </section>;
}
function RxLine({ i, comp }) {
  return <li className={i.excluded ? 'tr-ex' : ''}>{i.high_alert && <span className="ha">HA</span>} {i.name} — <b>{comp ? `${fmtDose(i.racik_dose)} ${i.unit}/${RACIK_FORMS[i.racik_form]?.liquid ? 'sdt' : RACIK_FORMS[i.racik_form]?.unit || 'sediaan'}` : `${Number(i.qty)} ${i.unit}`}</b>{!comp && <span className="muted"> · {i.signa}</span>}
    {i.orig && <><span className="tr-chg" title={i.change_reason || ''}>{i.excluded ? 'Tidak diberikan farmasi' : 'Diubah farmasi'}</span><small className="tr-orig">Semula: <s>{i.orig.name} · {Number(i.orig.qty)} {i.orig.unit} · {i.orig.signa}</s>{i.change_reason && <> — {i.change_reason}</>}</small></>}
    {i.ddd_alerts?.length > 0 && <span className={`rx-ddd ${i.ddd_alerts.some(a => a.level === 'danger') ? 'danger' : 'warn'}`} title={i.ddd_alerts.map(a => a.title).join('\n')}><Gauge size={12} /> {i.ddd_alerts.length} alert dikonfirmasi</span>}</li>;
}
