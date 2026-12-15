'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronRight, Send, Zap, Pill, Gauge, Info, ShieldAlert, Activity, AlertTriangle, BarChart3, Bookmark, Bug, CheckCircle2, ChevronLeft, Droplets, FlaskConical, HeartPulse, LogIn, Microscope, Minus, Plus, Save, ScanLine, ScanSearch, Search, TestTube, Trash2, X } from 'lucide-react';
import { DEPTS } from '@/lib/pm';
import { api, fmtTime } from '@/lib/client';
import { Modal } from '../ui';
import { allergyState } from './EhrAssessment';
import { LineChart, PairBars, RankBars } from './Charts';

export const RX_ST = { ordered: ['Menunggu farmasi', 'st-wait'], verified: ['Diproses farmasi', 'st-serve'], dispensed: ['Diserahkan', 'st-done'], cancelled: ['Batal', 'st-cancel'] };
const OR_ST = { ordered: ['Dikirim', 'st-wait'], accepted: ['Diterima unit', 'st-mon'], in_progress: ['Diproses', 'st-serve'], completed: ['Selesai', 'st-done'], cancelled: ['Batal', 'st-cancel'] };
const IT_ST = { pending: 'Menunggu', collected: 'Sampel diambil', received: 'Diterima', in_progress: 'Diproses', resulted: 'Hasil sementara', validated: 'Tervalidasi', cancelled: 'Batal' };
const PRIO = { routine: 'Rutin', urgent: 'Urgent', stat: 'CITO' };
export const St = ({ m, s }) => <span className={`wl-st ${m[s]?.[1] || ''}`}>{m[s]?.[0] || s}</span>;
const key = () => (globalThis.crypto?.randomUUID?.() || String(Math.random()));

/* Statistik order & template milik pengguna */
export function MyStats({ data }) {
  const [own, setOwn] = useState(null);
  useEffect(() => { if (data === undefined) api('/api/cws/stats', 'GET', undefined, { background: true }).then(setOwn).catch(() => setOwn({ error: true })); }, [data]);
  const s = data === undefined ? own : data;
  if (!s) return <div className="po-stats"><div className="po-st skl" /><div className="po-st skl" /></div>;
  if (s.error) return <p className="muted small">Statistik tidak tersedia.</p>;
  const tot = k => s.byDay.reduce((a, r) => a + (r[k] || 0), 0);
  return <div className="po-stats">
    <div className="po-kpis"><div><b>{tot('rx')}</b><small>resep · 14 hari</small></div><div><b>{tot('svc')}</b><small>order penunjang</small></div><div><b>{s.templates.reduce((a, t) => a + t.use_count, 0)}</b><small>pemakaian template</small></div></div>
    <div className="po-st"><h4>Order saya 14 hari terakhir</h4><PairBars rows={s.byDay} a={{ key: 'rx', label: 'Resep' }} b={{ key: 'svc', label: 'Penunjang' }} /></div>
    <div className="po-st"><h4>Obat tersering (90 hari)</h4><RankBars rows={s.topRx} /></div>
    <div className="po-st"><h4>Pemeriksaan tersering</h4><RankBars rows={s.topSvc} /></div>
    <div className="po-st"><h4>Pemakaian template</h4><RankBars rows={s.templates.map(t => ({ name: `${t.name} (${t.kind === 'RX' ? 'resep' : 'penunjang'})`, n: t.use_count }))} empty="Belum ada template dipakai." /></div>
  </div>;
}

/* Template per pengguna (pribadi / dibagikan) */
function Templates({ kind, onUse, toast, refreshKey, nameOf, compact }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [scope, setScope] = useState('all');
  const load = useCallback(() => api(`/api/cws/templates?kind=${kind}`, 'GET', undefined, { background: true }).then(setList).catch(() => setList([])), [kind]);
  useEffect(() => { load(); }, [load, refreshKey]);
  const del = async t => { if (!confirm(`Hapus template "${t.name}"?`)) return; try { await api(`/api/cws/templates/${t.id}`, 'DELETE'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  if (!list) return <ul className="po-tpls">{[0, 1, 2].map(i => <li key={i} className="po-tpl skl" />)}</ul>;
  if (!list.length) return <div className="po-empty sm"><Bookmark size={24} /><b>Belum ada template</b><p>Susun order lalu klik <b>Simpan template</b> agar bisa dipakai ulang dengan sekali ketuk.</p></div>;
  const t0 = q.trim().toLowerCase();
  const shown = list.filter(t => (scope === 'all' || (scope === 'mine' ? t.mine : !t.mine)) && (!t0 || t.name.toLowerCase().includes(t0)));
  const label = it => (kind === 'RX' ? it.name : nameOf?.(it) || it);
  return <div className="po-tplw">
    {!compact && list.length > 3 && <div className="po-tpl-f"><div className="search-box"><Search size={14} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari template…" aria-label="Cari template" /></div>
      {list.some(t => !t.mine) && <div className="seg sm">{[['all', 'Semua'], ['mine', 'Milik saya'], ['shared', 'Dibagikan']].map(([k, l]) => <button key={k} className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{l}</button>)}</div>}</div>}
    <ul className="po-tpls">{shown.map(t => <li key={t.id} className="po-tpl">
      <button type="button" className="po-tpl-m" onClick={() => onUse(t)} aria-label={`Pakai template ${t.name}`}>
        <span className="po-tpl-h"><Bookmark size={14} /><b>{t.name}</b>{t.shared && <em>{t.mine ? 'dibagikan' : t.owner_name}</em>}</span>
        {!compact && <span className="po-tpl-i">{t.items.slice(0, 4).map((it, i) => <i key={i}>{label(it)}{kind === 'RX' && it.signa ? <small> · {it.signa}</small> : null}</i>)}{t.items.length > 4 && <i className="more">+{t.items.length - 4} lainnya</i>}</span>}
        <span className="po-tpl-ft"><small>{t.items.length} item · dipakai {t.use_count}×</small><span className="po-use">Pakai <ChevronRight size={14} /></span></span></button>
      {t.mine && <button className="icon-btn po-tpl-del" title="Hapus template" aria-label={`Hapus template ${t.name}`} onClick={() => del(t)}><Trash2 size={14} /></button>}</li>)}
      {!shown.length && <li className="muted small">Tidak ada template yang cocok.</li>}</ul></div>;
}
function SaveTemplate({ kind, items, onClose, toast, onSaved }) {
  const [name, setName] = useState(''); const [shared, setShared] = useState(false);
  const save = async () => { try { await api('/api/cws/templates', 'POST', { kind, name, shared, items }); toast('Template tersimpan', name); onSaved(); onClose(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return <Modal title="Simpan sebagai template" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
    <label>Nama template<input value={name} onChange={e => setName(e.target.value)} placeholder={kind === 'RX' ? 'mis. Dengue dewasa – IGD' : 'mis. Panel DHF'} autoFocus /></label>
    <label className="check"><input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} /> Bagikan ke PPA lain (hanya baca)</label>
    <p className="muted small">{items.length} item akan disimpan. Template pribadi hanya terlihat oleh Anda.</p></Modal>;
}

/* TRES (v0.86): perubahan resep oleh farmasi → dokter penulis menanggapi (setuju / modifikasi / tolak); tanggapan kembali ke farmasi */
const FB_ST = { pending: ['Menunggu tanggapan Anda', 'warn'], accepted: ['Anda setujui', 'ok'], modified: ['Dimodifikasi', 'info'], rejected: ['Anda tolak', 'bad'] };
export function RxFeedback({ p, id, can, toast, reload }) {
  const iv = p.intervention; const [m, setM] = useState(null); const [busy, setBusy] = useState(false);
  const [l, t] = FB_ST[iv.response] || FB_ST.pending;
  const send = async () => { setBusy(true);
    try { await api(`/api/imms/encounters/${id}`, 'POST', { action: 'intervention.respond', id: iv.id, response: m.response, note: m.note }); toast('Tanggapan terkirim ke farmasi', p.number); setM(null); reload(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); } };
  return (<div className={`tr-fb ${t}`}><Info size={15} /><div><b>Farmasi mengubah resep · {l}</b>{iv.by && <small> · {iv.by}</small>}
    {iv.recommendation && <p>{iv.recommendation}</p>}{iv.response_note && <p>Tanggapan: “{iv.response_note}”</p>}
    {can.order && iv.status === 'open' && iv.response === 'pending' && <div className="tr-fb-a">
      <button className="btn sm primary" onClick={() => setM({ response: 'accepted', note: '' })}><Check size={14} /> Setujui</button>
      <button className="btn sm" onClick={() => setM({ response: 'modified', note: '' })}>Modifikasi</button>
      <button className="btn sm danger" onClick={() => setM({ response: 'rejected', note: '' })}><X size={14} /> Tolak</button></div>}</div>
    {m && <Modal title={`Tanggapi perubahan resep ${p.number}`} onClose={() => setM(null)} footer={<button className="btn primary" disabled={busy || (m.response !== 'accepted' && !m.note.trim())} onClick={send}>Kirim tanggapan</button>}>
      <pre className="tr-fb-pre">{iv.problem}</pre>
      <div className="seg" role="radiogroup">{[['accepted', 'Setujui'], ['modified', 'Modifikasi'], ['rejected', 'Tolak']].map(([k, x]) => <button key={k} role="radio" aria-checked={m.response === k} className={m.response === k ? 'on' : ''} onClick={() => setM(v => ({ ...v, response: k }))}>{x}</button>)}</div>
      <label className="fx-lbl">{m.response === 'accepted' ? 'Catatan (opsional)' : 'Alasan / penyesuaian (wajib)'}<textarea rows={3} value={m.note} onChange={e => setM(v => ({ ...v, note: e.target.value }))} /></label>
      {m.response === 'rejected' && <p className="muted">Farmasi tidak dapat menyerahkan obat sampai dikoordinasikan ulang atau resep dikembalikan.</p>}
    </Modal>}
  </div>);
}
/* Komposer Resep (obat, racikan, template, paket operasi) dipindah ke components/cws/EhrRx.js (v0.98.0) */

/* Daftar alert ATC/DDD: bahaya → peringatan → info */
const LV = { danger: [ShieldAlert, 'Bahaya'], warn: [AlertTriangle, 'Peringatan'], info: [Info, 'Info'] };
export function DddAlerts({ alerts }) {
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
function SvcItem({ s, on, toggle, dept }) {
  return <label className={`po-svc${on ? ' on' : ''}`}><input type="checkbox" checked={on} onChange={() => toggle(s.code)} />
    <span className="po-ck" aria-hidden="true">{on && <Check size={13} />}</span>
    <span className="po-svc-t"><b>{s.name}</b><small>{dept && <i className="po-dtag">{dept}</i>}{s.group_name}{s.specimen_name || s.specimen ? ` · ${s.specimen_name || s.specimen}` : ''}</small>
      <span className="pm-tags">{s.loinc ? <span className="pill-mini ok" title={s.loinc_display || 'Kode LOINC (SATUSEHAT)'}>LOINC {s.loinc}</span> : <span className="pill-mini" title="Belum dipetakan ke LOINC; dikirim sebagai kode lokal">Kode lokal</span>}
        {s.specimen_code && <span className="pill-mini" title="SNOMED CT Specimen.type">SNOMED {s.specimen_code}</span>}{SRC[s.source] && s.source !== 'RS' && <span className={`pill-mini ${SRC[s.source][1]}`}>{SRC[s.source][0]}</span>}</span></span></label>;
}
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
  const [view, setView] = useState('pick');
  const [gq, setGq] = useState('');
  const gShown = useMemo(() => { const t = gq.trim().toLowerCase(); return t ? all.filter(s => `${s.name} ${s.code} ${s.loinc || ''} ${s.group_name || ''}`.toLowerCase().includes(t)).slice(0, 60) : []; }, [all, gq]);
  const useTpl = t => { const ok = t.items.filter(c => byCode[c]); setSel(s0 => [...new Set([...s0, ...ok])]); setUsedTpl(t.id); setTab('plan'); setView('cart'); toast('Template dimuat', `${t.name} · ${ok.length} pemeriksaan`); };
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
      toast('Order terkirim', r.orders.map(o => o.number).join(', ')); setSel([]); setUsedTpl(null); setDept(null); setView('pick'); setTab('aktif'); reload();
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
      <div className="seg big po-ptabs" role="tablist">{[['plan', `Plan${sel.length ? ` (${sel.length})` : ''}`], ['aktif', `Aktif (${active.length})`], ['hasil', `Hasil (${withRes.length})`], ['history', 'History'], ['tpl', 'Template & Grafik']].map(([k, l]) =>
        <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'plan' && (can.order ? <>
        <div className="seg po-mswitch" role="tablist" aria-label="Tampilan">
          <button role="tab" aria-selected={view === 'pick'} className={view === 'pick' ? 'on' : ''} onClick={() => setView('pick')}><Search size={14} /> Pilih pemeriksaan</button>
          <button role="tab" aria-selected={view === 'cart'} className={view === 'cart' ? 'on' : ''} onClick={() => setView('cart')}><FlaskConical size={14} /> Keranjang{sel.length > 0 && <em className="po-n">{sel.length}</em>}</button></div>
        <div className={`po-grid v-${view}`}>
        <section className="ehr-card po-pick">
          {!D ? <>
            <header className="po-ch"><h3><FlaskConical size={17} /> Permintaan penunjang</h3><small className="muted">{all.length} pemeriksaan</small></header>
            <div className="search-box po-q"><Search size={15} /><input value={gq} onChange={e => setGq(e.target.value)} placeholder="Cari di semua instalasi… (nama, kode, LOINC)" aria-label="Cari pemeriksaan" />{gq && <button className="icon-btn" onClick={() => setGq('')} aria-label="Hapus pencarian"><X size={14} /></button>}</div>
            {gq.trim() ? <div className="po-svcs">{gShown.map(s => <SvcItem key={s.code} s={s} on={sel.includes(s.code)} toggle={toggle} dept={DEPTS.find(x => x[3].includes(s.category))?.[1]} />)}
              {!gShown.length && <div className="po-none"><Search size={22} /><p>Tidak ada pemeriksaan “{gq}”.</p></div>}</div>
            : <div className="po-depts">{DEPTS.map(([k, short, full, cats]) => { const Ic = PM_ICON[k]; const n = all.filter(s => cats.includes(s.category)).length; const c = selIn(k);
              return <button key={k} type="button" className={`po-dept${c ? ' on' : ''}`} disabled={!n} onClick={() => open(k)} title={full}>
                <span className="po-dept-ic"><Ic size={20} /></span><b>{short}</b><small>{n ? `${n} pemeriksaan` : 'belum ada item'}</small>{c > 0 && <em className="po-badge">{c}</em>}</button>; })}</div>}
          </> : <>
            <header className="po-ch"><h3><button className="icon-btn" onClick={() => setDept(null)} aria-label="Kembali ke daftar instalasi"><ChevronLeft size={18} /></button> {D[2]}</h3><small className="muted">{selIn(D[0])} dipilih</small></header>
            <div className="search-box po-q"><Search size={15} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder={`Cari pemeriksaan ${D[1].toLowerCase()}…`} aria-label="Cari pemeriksaan" autoFocus />{term && <button className="icon-btn" onClick={() => setTerm('')} aria-label="Hapus pencarian"><X size={14} /></button>}</div>
            {groups.length > 1 && <div className="pm-chips po-gchips"><button className={!chip ? 'on' : ''} onClick={() => setChip('')}>Semua <small>{deptItems.length}</small></button>
              {groups.map(g => <button key={g} className={chip === g ? 'on' : ''} onClick={() => setChip(g)}>{g} <small>{deptItems.filter(s => (s.group_name || 'Lainnya') === g).length}</small></button>)}</div>}
            <div className="po-svcs">{shown.map(s => <SvcItem key={s.code} s={s} on={sel.includes(s.code)} toggle={toggle} />)}
              {!shown.length && <div className="po-none"><FlaskConical size={24} /><p>Tidak ada item {D[1]} yang cocok.</p></div>}</div>
          </>}
        </section>
        <aside className="ehr-card po-cart">
          <header className="po-ch"><h3><FlaskConical size={17} /> Keranjang order{sel.length > 0 && <em className="po-n">{sel.length}</em>}</h3>{sel.length > 0 && <button className="link small" onClick={() => { setSel([]); setUsedTpl(null); }}>Kosongkan</button>}</header>
          {!sel.length ? <div className="po-empty sm"><FlaskConical size={26} /><b>Belum ada pemeriksaan</b><p>Pilih instalasi lalu centang pemeriksaan, cari langsung, atau pakai template di bawah.</p></div>
            : DEPTS.filter(([k]) => selIn(k)).map(([k, short]) => { const Ic = PM_ICON[k]; return <div key={k} className="po-cg"><small className="po-lbl"><Ic size={12} /> {short} · {selIn(k)}</small>
              <ul className="po-cl">{sel.filter(c => DEPTS.find(x => x[0] === k)[3].includes(byCode[c]?.category)).map(c => <li key={c}><span>{byCode[c]?.name}</span><button className="icon-btn" onClick={() => toggle(c)} aria-label={`Hapus ${byCode[c]?.name}`}><X size={13} /></button></li>)}</ul></div>; })}
          <div className="po-field"><span className="po-fl">Prioritas</span><div className="seg po-prio" role="radiogroup" aria-label="Prioritas">{Object.entries(PRIO).map(([k, v]) => <button key={k} role="radio" aria-checked={prio === k} className={`${prio === k ? 'on' : ''} p-${k}`} onClick={() => setPrio(k)}>{v}</button>)}</div></div>
          <label className="po-field"><span className="po-fl">Indikasi klinis / diagnosa kerja <em>wajib</em></span><textarea rows={3} value={ind} onChange={e => setInd(e.target.value)} className={!ind.trim() && sel.length ? 'need' : ''} placeholder="mis. Demam hari ke-3, curiga DHF" /></label>
          <button className="btn primary block" disabled={!sel.length || !ind.trim()} onClick={() => submit()}><Send size={15} /> Kirim order{sel.length ? ` (${sel.length})` : ''}</button>
          {sel.length > 0 && <button className="btn block sm" onClick={() => setSaveTpl(true)}><Save size={14} /> Simpan sebagai template</button>}
          <details className="po-tpl-d" open={!sel.length}><summary><Bookmark size={14} /> Template penunjang</summary>
            <Templates kind="SERVICE" compact toast={toast} refreshKey={tplKey} nameOf={c => byCode[c]?.name || c} onUse={useTpl} /></details>
          <p className="muted small">Order dipecah otomatis per instalasi dan tetap berjalan meski pasien pindah unit/pulang. Item ber-LOINC dikirim ke SATUSEHAT sebagai ServiceRequest terkode.</p>
        </aside>
        </div>
        {view === 'pick' && sel.length > 0 && <button type="button" className="po-float" onClick={() => setView('cart')}><FlaskConical size={16} /><span><b>{sel.length} pemeriksaan dipilih</b><small>{PRIO[prio]} · lihat keranjang</small></span><ChevronRight size={18} /></button>}
      </> : <p className="nc-callout">Anda tidak memiliki hak membuat order.</p>)}
      {(tab === 'aktif' || tab === 'history') && <section className="ehr-card">
        {(tab === 'aktif' ? active : d.orders).map(o => <div key={o.id} className="rx-card">
          <header><b>{o.number}</b><span className={`pill-mini ${o.priority === 'stat' ? 'bad' : o.priority === 'urgent' ? 'warn' : ''}`}>{PRIO[o.priority]}</span><St m={OR_ST} s={o.status} />
            <small className="muted">{o.requester_name} · {fmtTime(o.ordered_at)}</small>{can.order && ['ordered', 'accepted'].includes(o.status) && <button className="link danger" onClick={() => cancel(o)}>Batalkan</button>}</header>
          <ul className="plain">{o.items.map(i => <li key={i.id}>{i.name} <span className="muted small">· {IT_ST[i.status]}</span></li>)}</ul>
          {o.schedule?.filter(a => ['booked', 'arrived', 'in_progress'].includes(a.status)).map(a => <p key={a.id} className="ris-ehr"><b>Jadwal {a.modality_name}</b> · {new Date(a.scheduled_start).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} WIB · {a.modality_code}-{String(a.queue_seq).padStart(3, '0')}
            <span className="wl-st st-mon">{{ booked: 'Terjadwal', arrived: 'Pasien hadir', in_progress: 'Sedang diperiksa' }[a.status]}</span></p>)}
          {o.schedule?.some(a => a.status === 'noshow') && <p className="ris-ehr bad-txt">Pasien tidak hadir pada jadwal radiologi — hubungi Radiologi untuk dijadwalkan ulang.</p>}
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
          <Templates kind="SERVICE" toast={toast} refreshKey={tplKey} nameOf={c => byCode[c]?.name || c} onUse={useTpl} /></section>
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
