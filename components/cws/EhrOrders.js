'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Gauge, Info, ShieldAlert, Activity, AlertTriangle, BarChart3, Bookmark, Bug, CheckCircle2, ChevronLeft, Droplets, FlaskConical, HeartPulse, LogIn, Microscope, Minus, Plus, Save, ScanLine, ScanSearch, Search, TestTube, Trash2, X } from 'lucide-react';
import { DEPTS } from '@/lib/pm';
import { api, fmtTime } from '@/lib/client';
import { Modal } from '../ui';
import { allergyState } from './EhrAssessment';
import { LineChart, PairBars, RankBars } from './Charts';

const RX_ST = { ordered: ['Menunggu farmasi', 'st-wait'], verified: ['Terverifikasi', 'st-serve'], dispensed: ['Diserahkan', 'st-done'], cancelled: ['Batal', 'st-cancel'] };
const OR_ST = { ordered: ['Dikirim', 'st-wait'], accepted: ['Diterima unit', 'st-mon'], in_progress: ['Diproses', 'st-serve'], completed: ['Selesai', 'st-done'], cancelled: ['Batal', 'st-cancel'] };
const IT_ST = { pending: 'Menunggu', collected: 'Sampel diambil', received: 'Diterima', in_progress: 'Diproses', resulted: 'Hasil sementara', validated: 'Tervalidasi', cancelled: 'Batal' };
const PRIO = { routine: 'Rutin', urgent: 'Urgent', stat: 'CITO' };
const St = ({ m, s }) => <span className={`wl-st ${m[s]?.[1] || ''}`}>{m[s]?.[0] || s}</span>;
const key = () => (globalThis.crypto?.randomUUID?.() || String(Math.random()));

/* Statistik order & template milik pengguna */
function MyStats() {
  const [s, setS] = useState(null);
  useEffect(() => { api('/api/cws/stats', 'GET', undefined, { background: true }).then(setS).catch(() => setS({ error: true })); }, []);
  if (!s) return <p className="muted small">Memuat statistik…</p>;
  if (s.error) return <p className="muted small">Statistik tidak tersedia.</p>;
  return <div className="ehr-stack">
    <div><h4>Order saya 14 hari terakhir</h4><PairBars rows={s.byDay} a={{ key: 'rx', label: 'Resep' }} b={{ key: 'svc', label: 'Penunjang' }} /></div>
    <div className="two-col"><div><h4>Obat tersering (90 hari)</h4><RankBars rows={s.topRx} /></div><div><h4>Pemeriksaan tersering</h4><RankBars rows={s.topSvc} /></div></div>
    <div><h4>Pemakaian template</h4><RankBars rows={s.templates.map(t => ({ name: `${t.name} (${t.kind === 'RX' ? 'resep' : 'penunjang'})`, n: t.use_count }))} empty="Belum ada template dipakai." /></div>
  </div>;
}

/* Template per pengguna (pribadi / dibagikan) */
function Templates({ kind, onUse, toast, refreshKey }) {
  const [list, setList] = useState(null);
  const load = useCallback(() => api(`/api/cws/templates?kind=${kind}`, 'GET', undefined, { background: true }).then(setList).catch(() => setList([])), [kind]);
  useEffect(() => { load(); }, [load, refreshKey]);
  const del = async t => { if (!confirm(`Hapus template "${t.name}"?`)) return; try { await api(`/api/cws/templates/${t.id}`, 'DELETE'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  if (!list) return <p className="muted small">Memuat template…</p>;
  if (!list.length) return <p className="muted small">Belum ada template. Susun order lalu klik <b>Simpan sebagai template</b>.</p>;
  return <ul className="tpl-list">{list.map(t => <li key={t.id}>
    <button className="tpl" onClick={() => onUse(t)}><Bookmark size={14} /><span><b>{t.name}</b><small>{t.items.length} item · dipakai {t.use_count}× {t.mine ? '' : `· oleh ${t.owner_name}`}{t.shared && t.mine ? ' · dibagikan' : ''}</small></span></button>
    {t.mine && <button className="icon-btn" title="Hapus" onClick={() => del(t)}><Trash2 size={14} /></button>}</li>)}</ul>;
}
function SaveTemplate({ kind, items, onClose, toast, onSaved }) {
  const [name, setName] = useState(''); const [shared, setShared] = useState(false);
  const save = async () => { try { await api('/api/cws/templates', 'POST', { kind, name, shared, items }); toast('Template tersimpan', name); onSaved(); onClose(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return <Modal title="Simpan sebagai template" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
    <label>Nama template<input value={name} onChange={e => setName(e.target.value)} placeholder={kind === 'RX' ? 'mis. Dengue dewasa – IGD' : 'mis. Panel DHF'} autoFocus /></label>
    <label className="check"><input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} /> Bagikan ke PPA lain (hanya baca)</label>
    <p className="muted small">{items.length} item akan disimpan. Template pribadi hanya terlihat oleh Anda.</p></Modal>;
}

/* ================= Resep ================= */
export function Prescriptions({ d, id, reload, toast, can }) {
  const [side, setSide] = useState('obat');
  const [term, setTerm] = useState('');
  const [drugs, setDrugs] = useState([]);
  const [cart, setCart] = useState([]);
  const [opt, setOpt] = useState({ cito: false, kind: 'regular', note: '' });
  const [tplKey, setTplKey] = useState(0);
  const [saveTpl, setSaveTpl] = useState(false);
  const [busy, setBusy] = useState(false);
  const [usedTpl, setUsedTpl] = useState(null);
  useEffect(() => { const t = setTimeout(() => api(`/api/cws/drugs?q=${encodeURIComponent(term)}`, 'GET', undefined, { background: true }).then(setDrugs).catch(() => {}), 250); return () => clearTimeout(t); }, [term]);
  const add = dr => setCart(c => c.some(x => x.drug_id === dr.id) ? c : [...c, { drug_id: dr.id, name: dr.name, unit: dr.unit, route: dr.route, qty: 1, signa: '', high_alert: dr.high_alert, narcotic: dr.narcotic }]);
  const upd = (i, k, v) => setCart(c => c.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  // Cek ATC/DDD WHO langsung saat resep disusun (dosis harian, dosis maksimum, duplikasi zat/kelas terapi)
  const [chk, setChk] = useState(null);
  const [ddd, setDdd] = useState(null); // modal konfirmasi alert saat kirim
  const sig = JSON.stringify(cart.map(x => [x.drug_id, x.qty, x.signa]));
  useEffect(() => {
    if (!cart.length) { setChk(null); return undefined; }
    const t = setTimeout(() => api(`/api/cws/encounters/${id}/prescriptions/check`, 'POST', { items: cart.map(({ drug_id, name, qty, signa, route }) => ({ drug_id, name, qty, signa, route })) }, { background: true })
      .then(setChk).catch(() => setChk(null)), 450);
    return () => clearTimeout(t);
  }, [sig, id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function submit(confirm_duplicate = false, ack = {}) {
    setBusy(true);
    try {
      const r = await api(`/api/cws/encounters/${id}/prescriptions`, 'POST', { ...opt, items: cart, idempotency_key: key(), confirm_duplicate, template_id: usedTpl, ...ack });
      toast('Resep terkirim ke farmasi', r.number); setCart([]); setUsedTpl(null); setOpt({ cito: false, kind: 'regular', note: '' }); setDdd(null); reload();
    } catch (e) {
      if (e.code === 'CWS-DUP' && confirm(`${e.message}\n\nTetap kirim?`)) return submit(true, ack);
      if (e.code === 'CWS-DDD') { setDdd({ alerts: e.data?.alerts || [], reason: ack.ddd_reason || '', dup: confirm_duplicate, msg: e.message }); return undefined; }
      toast('Gagal', e.message, 'danger');
    } finally { setBusy(false); }
  }
  const lvOf = i => { const a = chk?.alerts?.filter(x => x.idx === i) || []; return a.some(x => x.level === 'danger') ? 'danger' : a.some(x => x.level === 'warn') ? 'warn' : a.length ? 'info' : 'ok'; };
  const cancel = async p => { const reason = prompt(`Batalkan resep ${p.number}? Alasan:`); if (!reason) return; try { await api(`/api/cws/prescriptions/${p.id}`, 'POST', { reason }); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return (
    <div className="ehr-split rx-split">
      <div className="ehr-stack">
        {(() => { const al = allergyState(d); return <p className={`as-al ${al.kind} as-rx`}>{al.kind === 'none' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <span>{al.kind === 'unknown' ? 'Riwayat alergi belum dikaji — tanyakan sebelum meresepkan (menu Pengkajian).' : al.text}</span></p>; })()}
        {can.order && <section className="ehr-card">
          <header><h3>Resep baru</h3><div className="row">
            <label className="check"><input type="checkbox" checked={opt.cito} onChange={e => setOpt(o => ({ ...o, cito: e.target.checked }))} /> Cito</label>
            <label className="check"><input type="checkbox" checked={opt.kind === 'pulang'} onChange={e => setOpt(o => ({ ...o, kind: e.target.checked ? 'pulang' : 'regular' }))} /> Obat pulang</label>
            <label className="check"><input type="checkbox" checked={opt.kind === 'plan'} onChange={e => setOpt(o => ({ ...o, kind: e.target.checked ? 'plan' : 'regular' }))} /> Plan</label></div></header>
          {!cart.length ? <p className="muted">Pilih obat dari panel Obat (cari formularium) atau gunakan Template.</p> : <div className="tbl-wrap"><table className="tbl rx-cart">
            <thead><tr><th>Obat</th><th style={{ width: 90 }}>Jumlah</th><th>Aturan pakai (signa)</th><th>Catatan</th><th /></tr></thead>
            <tbody>{cart.map((x, i) => <tr key={x.drug_id || i}><td className="rx-c-name">{x.high_alert && <span className="ha" title="High alert — double check">HA</span>}{x.narcotic && <span className="ha nk" title="Narkotika/psikotropika">N</span>} {x.name}<small className="muted"> {x.route}</small>
              {(() => { const r = chk?.items?.[i]; if (!r || (!r.atc_code && !r.daily_text)) return null; const lv = lvOf(i); return <span className={`rx-ddd ${lv}`} title={r.atc_name ? `${r.atc_code} ${r.atc_name}` : r.atc_code || ''}>
                <Gauge size={12} aria-hidden="true" />{r.daily_text ? <b>{r.daily_text}/hari</b> : r.prn ? <b>k/p</b> : null}{r.ratio != null && <span>{String(Math.round(r.ratio * 100) / 100).replace('.', ',')} DDD</span>}
                {r.days != null && r.days >= 1 && <span>{Math.floor(r.days)} hari</span>}{r.atc_code && <code>{r.atc_code}</code>}</span>; })()}</td>
              <td data-label="Jumlah"><div className="qty"><button className="icon-btn" onClick={() => upd(i, 'qty', Math.max(1, Number(x.qty) - 1))} aria-label="Kurangi"><Minus size={12} /></button><input type="number" value={x.qty} onChange={e => upd(i, 'qty', e.target.value)} aria-label="Jumlah" /><button className="icon-btn" onClick={() => upd(i, 'qty', Number(x.qty) + 1)} aria-label="Tambah"><Plus size={12} /></button></div><small className="muted">{x.unit}</small></td>
              <td data-label="Aturan pakai"><input value={x.signa} onChange={e => upd(i, 'signa', e.target.value)} placeholder="3 x 1 tab sesudah makan" list="signa-list" /></td>
              <td data-label="Catatan"><input value={x.note || ''} onChange={e => upd(i, 'note', e.target.value)} placeholder="opsional" /></td>
              <td className="rx-c-del"><button className="icon-btn" onClick={() => setCart(c => c.filter((_, j) => j !== i))} aria-label="Hapus"><X size={14} /></button></td></tr>)}</tbody></table>
            <datalist id="signa-list">{['1 x 1', '2 x 1', '3 x 1', '4 x 1', '3 x 1 sesudah makan', '1 x 1 malam', 'k/p bila demam', 'k/p bila nyeri', 'tiap 8 jam IV', 'tiap 12 jam IV', 'tiap 24 jam IV'].map(s => <option key={s} value={s} />)}</datalist></div>}
          {cart.some(x => x.high_alert) && <p className="nc-callout warn"><AlertTriangle size={15} /> Terdapat obat <b>high alert</b>: lakukan double check independen saat pemberian.</p>}
          {chk?.alerts?.length > 0 && <DddAlerts alerts={chk.alerts} />}
          <label>Catatan untuk farmasi<input value={opt.note} onChange={e => setOpt(o => ({ ...o, note: e.target.value }))} /></label>
          <div className="row end">{cart.length > 0 && <button className="btn" onClick={() => setSaveTpl(true)}><Save size={14} /> Simpan sebagai template</button>}
            <button className="btn primary" disabled={!cart.length || busy} onClick={() => submit()}>{busy ? 'Mengirim…' : 'Kirim ke Farmasi'}</button></div>
        </section>}
        <section className="ehr-card">
          <header><h3>Daftar Resep</h3></header>
          {d.prescriptions.map(p => <div key={p.id} className="rx-card">
            <header><b>{p.number}</b>{p.cito && <span className="pill-mini bad">CITO</span>}{p.kind !== 'regular' && <span className="pill-mini">{p.kind === 'pulang' ? 'Obat pulang' : 'Plan'}</span>}<St m={RX_ST} s={p.status} />
              <small className="muted">{p.prescriber_name} · {fmtTime(p.created_at)}</small>{can.order && p.status === 'ordered' && <button className="link danger" onClick={() => cancel(p)}>Batalkan</button>}</header>
            <ul className="plain">{p.items.map(i => <li key={i.id}>{i.high_alert && <span className="ha">HA</span>} {i.name} — <b>{Number(i.qty)} {i.unit}</b> <span className="muted">· {i.signa}</span>
              {i.ddd_alerts?.length > 0 && <span className={`rx-ddd ${i.ddd_alerts.some(a => a.level === 'danger') ? 'danger' : 'warn'}`} title={i.ddd_alerts.map(a => a.title).join('\n')}><Gauge size={12} /> {i.ddd_alerts.length} alert dikonfirmasi</span>}</li>)}</ul>
            {p.ddd_override_reason && <small className="muted">Alasan klinis: {p.ddd_override_reason}</small>}
            {p.verify_note && <small className="muted">Farmasi: {p.verify_note}</small>}{p.cancel_reason && <small className="bad-txt">{p.cancel_reason}</small>}
          </div>)}
          {!d.prescriptions.length && <p className="muted">Belum ada resep.</p>}
        </section>
      </div>
      <aside className="ehr-card ehr-side">
        <div className="seg" role="tablist">{[['obat', 'Obat'], ['tpl', 'Template'], ['stat', 'Grafik']].map(([k, l]) => <button key={k} role="tab" aria-selected={side === k} className={side === k ? 'on' : ''} onClick={() => setSide(k)}>{l}</button>)}</div>
        {side === 'obat' && <><div className="search-box"><Search size={15} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari obat formularium…" /></div>
          <ul className="pick-list">{drugs.map(dr => <li key={dr.id}><button disabled={!can.order} onClick={() => add(dr)}>{dr.high_alert && <span className="ha">HA</span>}<span><b>{dr.name}</b><small className="muted">{dr.form} · {dr.route}{!dr.verified && ' · perlu verifikasi'}</small></span><Plus size={14} /></button></li>)}</ul></>}
        {side === 'tpl' && <Templates kind="RX" toast={toast} refreshKey={tplKey} onUse={t => { setCart(t.items.map(x => ({ ...x }))); setUsedTpl(t.id); toast('Template dimuat', t.name); }} />}
        {side === 'stat' && <MyStats />}
      </aside>
      {saveTpl && <SaveTemplate kind="RX" items={cart} toast={toast} onClose={() => setSaveTpl(false)} onSaved={() => setTplKey(k => k + 1)} />}
      {ddd && (() => { const danger = ddd.alerts.some(a => a.level === 'danger'); const ok = !danger || ddd.reason.trim().length >= 10; return (
        <Modal title={danger ? 'Dosis melebihi batas aman' : 'Konfirmasi alert peresepan'} onClose={() => setDdd(null)}
          footer={<><button className="btn" onClick={() => setDdd(null)}>Perbaiki resep</button>
            <button className={`btn ${danger ? 'danger' : 'primary'}`} disabled={!ok || busy} onClick={() => submit(ddd.dup, { ddd_ack: true, ddd_reason: ddd.reason.trim() })}>{busy ? 'Mengirim…' : danger ? 'Kirim dengan alasan' : 'Saya sudah meninjau, kirim'}</button></>}>
          <p className="muted small">{ddd.msg} Alert dihitung dari DDD WHO (ATC/DDD) dan batas Komite Farmasi & Terapi; konfirmasi Anda tercatat dan terlihat oleh farmasi saat telaah resep.</p>
          <DddAlerts alerts={ddd.alerts.filter(a => a.level !== 'info')} />
          {danger && <label>Alasan klinis (wajib, min. 10 karakter)<textarea rows={3} value={ddd.reason} onChange={e => setDdd(x => ({ ...x, reason: e.target.value }))} placeholder="mis. dosis loading sesuai protokol, sudah dikonsultasikan dengan apoteker" autoFocus /></label>}
        </Modal>); })()}
    </div>
  );
}

/* Daftar alert ATC/DDD: bahaya → peringatan → info */
const LV = { danger: [ShieldAlert, 'Bahaya'], warn: [AlertTriangle, 'Peringatan'], info: [Info, 'Info'] };
function DddAlerts({ alerts }) {
  const [more, setMore] = useState(false);
  const main = alerts.filter(a => a.level !== 'info'), info = alerts.filter(a => a.level === 'info');
  const Row = a => { const [I, l] = LV[a.level]; return <li key={a.key} className={`rx-al ${a.level}`}><I size={15} aria-hidden="true" /><div><b><span className="sr-only">{l}: </span>{a.title}</b><small>{a.detail}</small></div></li>; };
  return <div className="rx-als" aria-live="polite">
    {main.length > 0 && <ul>{main.map(Row)}</ul>}
    {info.length > 0 && (main.length ? <><button type="button" className="link small" onClick={() => setMore(m => !m)}>{more ? 'Sembunyikan' : 'Lihat'} {info.length} info</button>{more && <ul>{info.map(Row)}</ul>}</> : <ul>{info.map(Row)}</ul>)}
  </div>;
}

/* ================= Penunjang ================= */
const PM_ICON = { LAB_PK: TestTube, RAD: ScanLine, LAB_PA: Microscope, MIKRO: Bug, ENDO: ScanSearch, HD: Droplets, KARDIO: HeartPulse, LAIN: Activity };
const SRC = { SATUSEHAT: ['SATUSEHAT', 'ok'], RS: ['Ref. RS', ''], SIMRS: ['SIMRS', ''], CONTOH: ['Contoh', 'warn'] };
export function Services({ d, id, reload, toast, can }) {
  const [tab, setTab] = useState(d.orders.some(o => ['ordered', 'accepted', 'in_progress'].includes(o.status)) ? 'aktif' : d.orders.some(o => o.items.some(i => i.result)) ? 'hasil' : 'plan');
  const [dept, setDept] = useState(null);
  const [chip, setChip] = useState('');
  const [term, setTerm] = useState('');
  const [sel, setSel] = useState([]);
  const [prio, setPrio] = useState('routine');
  const [ind, setInd] = useState(d.diagnoses.map(x => `${x.code} ${x.display}`).join('; '));
  const [saveTpl, setSaveTpl] = useState(false);
  const [tplKey, setTplKey] = useState(0);
  const [usedTpl, setUsedTpl] = useState(null);
  const [trend, setTrend] = useState(null);
  const [report, setReport] = useState(null);
  const [all, setAll] = useState([]);
  const [resDept, setResDept] = useState(null);
  useEffect(() => { api('/api/cws/catalog', 'GET', undefined, { background: true }).then(setAll).catch(() => {}); }, []);
  const byCode = useMemo(() => Object.fromEntries(all.map(s => [s.code, s])), [all]);
  const D = DEPTS.find(x => x[0] === dept);
  const deptItems = useMemo(() => (D ? all.filter(s => D[3].includes(s.category)) : []), [all, D]);
  const groups = useMemo(() => [...new Set(deptItems.map(s => s.group_name || 'Lainnya'))], [deptItems]);
  const shown = useMemo(() => { const t = term.trim().toLowerCase(); return deptItems.filter(s => (!chip || (s.group_name || 'Lainnya') === chip) && (!t || `${s.name} ${s.code} ${s.loinc || ''} ${s.group_name}`.toLowerCase().includes(t))); }, [deptItems, chip, term]);
  const toggle = code => setSel(s => (s.includes(code) ? s.filter(x => x !== code) : [...s, code]));
  const selIn = k => sel.filter(c => DEPTS.find(x => x[0] === k)?.[3].includes(byCode[c]?.category)).length;
  const open = k => { setDept(k); setChip(''); setTerm(''); };
  async function submit(confirm_duplicate = false) {
    try {
      const r = await api(`/api/cws/encounters/${id}/orders`, 'POST', { codes: sel, priority: prio, indication: ind, idempotency_key: key(), confirm_duplicate, template_id: usedTpl });
      toast('Order terkirim', r.orders.map(o => o.number).join(', ')); setSel([]); setUsedTpl(null); setDept(null); setTab('aktif'); reload();
    } catch (e) { if (e.code === 'CWS-DUP' && confirm(`${e.message}\n\nTetap order?`)) return submit(true); toast('Gagal', e.message, 'danger'); }
  }
  const cancel = async o => { const reason = prompt(`Batalkan ${o.number}? Alasan:`); if (!reason) return; try { await api(`/api/cws/orders/${o.id}`, 'POST', { reason }); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const ack = async r => { if (!confirm(`Konfirmasi penerimaan nilai kritis ${r.name} (read-back) dan tindak lanjut sudah dilakukan?`)) return; try { await api(`/api/cws/results/${r.result.id}/ack`, 'POST'); toast('Nilai kritis dikonfirmasi'); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const openTrend = async it => { try { setTrend({ it, rows: await api(`/api/cws/encounters/${id}/trend?code=${it.service_code}`) }); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const active = d.orders.filter(o => ['ordered', 'accepted', 'in_progress'].includes(o.status));
  const withRes = d.orders.filter(o => o.items.some(i => i.result));
  const resDepts = DEPTS.filter(x => withRes.some(o => x[3].includes(o.category)));
  const rd = resDept && resDepts.some(x => x[0] === resDept) ? resDept : resDepts[0]?.[0];
  const results = withRes.filter(o => DEPTS.find(x => x[0] === rd)?.[3].includes(o.category));
  return (
    <div className="ehr-stack">
      <div className="seg big" role="tablist">{[['plan', `Plan${sel.length ? ` (${sel.length})` : ''}`], ['aktif', `Aktif (${active.length})`], ['hasil', `Hasil (${withRes.length})`], ['history', 'History'], ['tpl', 'Template & Grafik']].map(([k, l]) =>
        <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'plan' && (can.order ? <div className="ehr-split">
        <section className="ehr-card">
          {!D ? <>
            <header><h3>Permintaan Penunjang</h3><small className="muted">Pilih instalasi penunjang</small></header>
            <div className="pm-cards">{DEPTS.map(([k, short, full, cats]) => { const Ic = PM_ICON[k]; const n = all.filter(s => cats.includes(s.category)).length; const c = selIn(k);
              return <div key={k} className="pm-card"><span className="pm-ic"><Ic size={20} /></span>{c > 0 && <em className="pm-badge">{c}</em>}
                <b>{short}</b><small title={full}>{full}</small><small className="muted">• RSUD R.T. Notopuro · {n} item</small>
                <button className="btn primary sm block" disabled={!n} onClick={() => open(k)}><LogIn size={14} /> Pilih</button></div>; })}</div>
          </> : <>
            <header><h3><button className="icon-btn" onClick={() => setDept(null)} aria-label="Kembali ke daftar penunjang"><ChevronLeft size={18} /></button> {D[2]}</h3>
              <div className="row"><div className="seg">{Object.entries(PRIO).map(([k, v]) => <button key={k} className={prio === k ? 'on' : ''} onClick={() => setPrio(k)}>{v}</button>)}</div></div></header>
            <div className="pm-bar"><div className="search-box grow"><Search size={15} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder={`Cari pemeriksaan ${D[1].toLowerCase()}… (nama, kode, LOINC)`} /></div></div>
            <div className="pm-chips"><button className={!chip ? 'on' : ''} onClick={() => setChip('')}>Semua</button>
              {groups.map(g => <button key={g} className={chip === g ? 'on' : ''} onClick={() => setChip(g)}>{g} <small>{deptItems.filter(s => (s.group_name || 'Lainnya') === g).length}</small></button>)}</div>
            <p className="muted small">{groups.length} kategori tersedia · <b>{selIn(D[0])} dipilih</b></p>
            <div className="pm-items">{shown.map(s => <label key={s.code} className={`pm-item ${sel.includes(s.code) ? 'on' : ''}`}><input type="checkbox" checked={sel.includes(s.code)} onChange={() => toggle(s.code)} />
              <span><b>{s.name}</b><small>{s.group_name}{s.specimen_name || s.specimen ? ` · Spesimen: ${s.specimen_name || s.specimen}` : ''}</small>
                <span className="pm-tags">{s.loinc ? <span className="pill-mini ok" title={s.loinc_display || 'Kode LOINC (SATUSEHAT)'}>LOINC {s.loinc}</span> : <span className="pill-mini" title="Belum dipetakan ke LOINC; dikirim sebagai kode lokal">Kode lokal</span>}
                  {s.specimen_code && <span className="pill-mini" title="SNOMED CT Specimen.type">SNOMED {s.specimen_code}</span>}{SRC[s.source] && s.source !== 'RS' && <span className={`pill-mini ${SRC[s.source][1]}`}>{SRC[s.source][0]}</span>}</span></span></label>)}
              {!shown.length && <div className="bm-empty"><FlaskConical size={32} /><p>Tidak ada item {D[1]} yang cocok.</p></div>}</div>
          </>}
        </section>
        <aside className="ehr-card ehr-side">
          <h4>Keranjang order ({sel.length})</h4>
          {DEPTS.filter(([k]) => selIn(k)).map(([k, short]) => <div key={k}><small className="muted"><b>{short}</b></small>
            <ul className="plain">{sel.filter(c => DEPTS.find(x => x[0] === k)[3].includes(byCode[c]?.category)).map(c => <li key={c} className="cart-li">{byCode[c]?.name}<button className="icon-btn" onClick={() => toggle(c)} aria-label="Hapus"><X size={12} /></button></li>)}</ul></div>)}
          {!sel.length && <p className="muted small">Belum ada item. Pilih instalasi lalu centang pemeriksaan, atau gunakan template.</p>}
          <label>Prioritas<select value={prio} onChange={e => setPrio(e.target.value)}>{Object.entries(PRIO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Indikasi klinis / diagnosa kerja (wajib)<textarea rows={3} value={ind} onChange={e => setInd(e.target.value)} /></label>
          <button className="btn primary block" disabled={!sel.length} onClick={() => submit()}>Kirim order</button>
          {sel.length > 0 && <button className="btn block" onClick={() => setSaveTpl(true)}><Save size={14} /> Simpan sebagai template</button>}
          <h4>Template</h4><Templates kind="SERVICE" toast={toast} refreshKey={tplKey} onUse={t => { setSel(t.items.filter(c => byCode[c])); setUsedTpl(t.id); toast('Template dimuat', t.name); }} />
          <p className="muted small">Order dipecah otomatis per instalasi dan tetap berjalan meski pasien pindah unit/pulang. Item ber-LOINC dikirim ke SATUSEHAT sebagai ServiceRequest terkode.</p>
        </aside>
      </div> : <p className="nc-callout">Anda tidak memiliki hak membuat order.</p>)}
      {(tab === 'aktif' || tab === 'history') && <section className="ehr-card">
        {(tab === 'aktif' ? active : d.orders).map(o => <div key={o.id} className="rx-card">
          <header><b>{o.number}</b><span className={`pill-mini ${o.priority === 'stat' ? 'bad' : o.priority === 'urgent' ? 'warn' : ''}`}>{PRIO[o.priority]}</span><St m={OR_ST} s={o.status} />
            <small className="muted">{o.requester_name} · {fmtTime(o.ordered_at)}</small>{can.order && ['ordered', 'accepted'].includes(o.status) && <button className="link danger" onClick={() => cancel(o)}>Batalkan</button>}</header>
          <ul className="plain">{o.items.map(i => <li key={i.id}>{i.name} <span className="muted small">· {IT_ST[i.status]}</span></li>)}</ul>
          <small className="muted">Indikasi: {o.clinical_indication}</small>{o.cancel_reason && <small className="bad-txt"> · {o.cancel_reason}</small>}
        </div>)}
        {!(tab === 'aktif' ? active : d.orders).length && <p className="muted">Tidak ada order.</p>}
      </section>}
      {tab === 'hasil' && <section className="ehr-card">
        {resDepts.length > 0 && <div className="pm-tabs" role="tablist">{resDepts.map(([k, short]) => <button key={k} role="tab" aria-selected={rd === k} className={rd === k ? 'on' : ''} onClick={() => setResDept(k)}>{short}</button>)}</div>}
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Pemeriksaan</th><th>Hasil</th><th>Nilai rujukan</th><th>Flag</th><th>Status</th><th>Validasi</th><th /></tr></thead>
          <tbody>{results.map(o => [<tr key={o.id} className="grp"><td colSpan={7}><b>{o.number}</b> · {fmtTime(o.ordered_at)} · {o.requester_name}</td></tr>,
            ...o.items.filter(i => i.result).map(i => <tr key={i.id} className={i.result.critical ? 'crit' : ''}>
              <td>{i.name}</td>
              <td className={`res ${i.result.flag || ''}`}>{i.result.value_num ?? i.result.value_text ?? ''} {i.result.unit}{i.result.report_text && <button className="link" onClick={() => setReport(i)}>Ekspertise</button>}</td>
              <td className="small">{i.result.ref_text || (i.result.ref_low != null ? `${i.result.ref_low}–${i.result.ref_high}` : '-')}</td>
              <td>{i.result.flag && i.result.flag !== 'N' && <span className={`flag ${i.result.flag}`}>{i.result.flag}</span>}</td>
              <td>{i.result.status === 'preliminary' ? <span className="pill-mini warn">Sementara</span> : i.result.status === 'amended' ? <span className="pill-mini warn">Dikoreksi v{i.result.version}</span> : <span className="pill-mini ok">Final</span>}</td>
              <td className="small">{i.result.validated_by_name || '-'}</td>
              <td><div className="row nowrap">{i.result_type === 'numeric' && <button className="icon-btn" title="Grafik tren" onClick={() => openTrend(i)}><BarChart3 size={14} /></button>}
                {i.result.critical && !i.result.critical_ack_at && i.result.status !== 'preliminary' && <button className="btn sm danger" onClick={() => ack(i)}><AlertTriangle size={13} /> Konfirmasi kritis</button>}
                {i.result.critical_ack_at && <CheckCircle2 size={14} className="ok-txt" aria-label="Kritis dikonfirmasi" />}</div></td></tr>)])}
          {!withRes.length && <tr><td colSpan={7} className="muted">Belum ada hasil.</td></tr>}</tbody></table></div>
      </section>}
      {tab === 'tpl' && <div className="two-col">
        <section className="ehr-card"><header><h3>Template order penunjang</h3></header>
          <Templates kind="SERVICE" toast={toast} refreshKey={tplKey} onUse={t => { setSel(t.items.filter(c => byCode[c])); setUsedTpl(t.id); setTab('plan'); toast('Template dimuat', t.name); }} /></section>
        <section className="ehr-card"><header><h3>Grafik order saya</h3></header><MyStats /></section></div>}
      {saveTpl && <SaveTemplate kind="SERVICE" items={sel} toast={toast} onClose={() => setSaveTpl(false)} onSaved={() => setTplKey(k => k + 1)} />}
      {trend && <Modal title={`Tren ${trend.it.name}`} onClose={() => setTrend(null)} wide>
        <LineChart label={trend.it.name} unit={trend.it.unit} height={200} points={trend.rows.map(r => ({ t: r.at, v: Number(r.value_num), note: r.flag !== 'N' ? `Flag ${r.flag}` : '' }))}
          band={trend.it.ref_low != null && trend.it.ref_high != null ? [Number(trend.it.ref_low), Number(trend.it.ref_high)] : null} flagOf={p => !!p.note} />
        <p className="muted small">Pita abu-abu = nilai rujukan. Seluruh episode pasien, hasil final.</p></Modal>}
      {report && <Modal title={`Ekspertise ${report.name}`} onClose={() => setReport(null)} wide><pre className="report">{report.result.report_text}</pre></Modal>}
    </div>
  );
}
