'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, BadgeCheck, Calculator, Copy, Download, FileClock, Plus, Printer, Receipt, Search, Sparkles, Trash2 } from 'lucide-react';
import { api, fmtDate } from '@/lib/client';
import { Modal, useToast } from '../ui';
import {
  CLASSES, CLASS_CODES, COMPONENTS, PAYER_SCOPES, SCHEDULE_STATUS, PROC_KINDS, SERVICE_CATEGORIES, CHARGE_UNITS, classLabel, classesFor, rupiah, scaleClass, totalOf,
} from '@/scripts/hcs-const.mjs';
import { AssumptionNote, Kpis, csvDownload, useHcsSummary } from './common';
import { PricesTab, BilSettingsTab } from '../bil/BilAdmin';

/* Master Tarif: daftar tarif berversi (SK Direktur / Peraturan Kepala Daerah) dengan matriks tarif per kelas & komponen
   (jasa sarana + jasa pelayanan), pengesahan terpisah dari penyusun, estimasi biaya untuk pasien, dan pengaturan asumsi. */
const TABS = [['daftar', 'Daftar Tarif'], ['matriks', 'Matriks Tarif'], ['estimasi', 'Estimasi Biaya'], ['harga', 'Harga Obat & BMHP'], ['biaya', 'Biaya Berjalan'], ['pengaturan', 'Pengaturan'], ['acuan', 'Acuan Regulasi']];

export default function TariffMaster({ canWrite, canApprove }) {
  const toast = useToast();
  const [sum, reloadSum] = useHcsSummary();
  const [tab, setTab] = useState('daftar');
  const [schedules, setSchedules] = useState(null); const [sel, setSel] = useState(null); const [setting, setSetting] = useState(null);
  const loadSchedules = useCallback(() => api('/api/hcs/schedules').then(r => { setSchedules(r); setSel(s => s || r.find(x => x.in_force)?.id || r[0]?.id || null); }).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  const loadSetting = useCallback(() => api('/api/hcs/settings', 'GET', undefined, { background: true }).then(setSetting).catch(() => {}), []);
  useEffect(() => { loadSchedules(); loadSetting(); }, [loadSchedules, loadSetting]);
  const refresh = () => { loadSchedules(); reloadSum(); };
  const current = schedules?.find(s => s.id === sel);
  return <div className="wl">
    <div className="rg-head"><div><h2><Receipt size={22} /> Master Tarif</h2>
      <p className="muted">Tarif layanan & tindakan per kelas perawatan dengan komponen <b>jasa sarana</b> dan <b>jasa pelayanan</b>. Setiap daftar tarif berversi, memiliki dasar penetapan
        (SK Direktur / Peraturan Kepala Daerah) dan masa berlaku; daftar yang sudah berlaku terkunci dan direvisi lewat salinan draf.</p></div></div>
    <Kpis items={[['Daftar berlaku', sum?.active_schedules, 'st-done'], ['Draf', sum?.draft_schedules, 'st-wait'], ['Tindakan tanpa tarif', sum?.untariffed ?? '–', 'st-cancel', sum?.current_schedule ? `Dibanding ${sum.current_schedule.code}` : 'Belum ada daftar tarif umum yang berlaku'],
      ['Tarif umum berlaku', sum?.current_schedule?.code || 'Belum ada', 'st-serve']]} />
    <AssumptionNote />
    <div className="pm-tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
    {tab === 'daftar' && <Schedules rows={schedules} canWrite={canWrite} canApprove={canApprove} toast={toast} onChanged={refresh} onOpen={id => { setSel(id); setTab('matriks'); }} />}
    {tab === 'matriks' && <Matrix schedules={schedules || []} sel={sel} setSel={setSel} current={current} setting={setting} canWrite={canWrite} toast={toast} onChanged={refresh} />}
    {tab === 'estimasi' && <Estimate toast={toast} />}
    {tab === 'harga' && <PricesTab canWrite={canWrite} />}
    {tab === 'biaya' && <BilSettingsTab canWrite={canWrite} />}
    {tab === 'pengaturan' && <Settings setting={setting} canWrite={canWrite} toast={toast} onSaved={setSetting} />}
    {tab === 'acuan' && <Regulations setting={setting} />}
  </div>;
}

/* ---------------- Daftar tarif ---------------- */
function Schedules({ rows, canWrite, canApprove, toast, onChanged, onOpen }) {
  const [ed, setEd] = useState(null); const [cp, setCp] = useState(null); const [act, setAct] = useState(null); const [log, setLog] = useState(null);
  const set = (fn, k) => e => fn(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const run = async (fn, ok) => { try { const r = await fn(); toast(ok); onChanged(); return r; } catch (e) { toast('Gagal', e.message, 'danger'); return null; } };
  const save = async () => { if (await run(() => api('/api/hcs/schedules', 'POST', ed), 'Daftar tarif tersimpan')) setEd(null); };
  const copy = async () => { const r = await run(() => api(`/api/hcs/schedules/${cp.id}`, 'POST', { action: 'copy', ...cp }), 'Draf baru dibuat'); if (r) { setCp(null); onOpen(r.item.id); } };
  const activate = async () => { if (await run(() => api(`/api/hcs/schedules/${act.id}`, 'POST', { action: 'activate', legal_basis: act.legal_basis, confirm_assumption: act.confirm }), 'Daftar tarif diberlakukan')) setAct(null); };
  const archive = async s => { await run(() => api(`/api/hcs/schedules/${s.id}`, 'POST', { action: 'archive' }), 'Daftar tarif diarsipkan'); };
  const showLog = async s => { try { setLog({ s, rows: await api(`/api/hcs/schedules/${s.id}/log`) }); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return <>
    <div className="row hcs-actions">{canWrite && <button className="btn primary" onClick={() => setEd({ payer_scope: 'UMUM', effective_from: new Date().toLocaleDateString('en-CA') })}><Plus size={15} /> Daftar tarif baru</button>}</div>
    <div className="tbl-wrap"><table className="tbl cardify"><thead><tr><th>Kode</th><th>Daftar tarif</th><th>Penjamin</th><th>Masa berlaku</th><th>Dasar penetapan</th><th>Item</th><th>Status</th><th>Aksi</th></tr></thead>
      <tbody>{rows?.map(s => <tr key={s.id}>
        <td><span className="code">{s.code}</span></td>
        <td><b>{s.name}</b>{s.is_assumption && <span className="pill-mini warn hcs-ml">ASUMSI</span>}<small className="muted block hcs-clamp" title={s.notes}>{s.notes}</small></td>
        <td className="small">{PAYER_SCOPES[s.payer_scope] || s.payer_scope}</td>
        <td className="small">{fmtDate(s.effective_from)} – {s.effective_to ? fmtDate(s.effective_to) : 'seterusnya'}</td>
        <td className="small">{s.legal_basis || <span className="muted">belum ada</span>}{s.approved_by_name && <small className="muted block">Disahkan {s.approved_by_name}</small>}</td>
        <td>{s.products}<small className="muted block">{s.items} sel kelas</small></td>
        <td><span className={`pill-mini ${SCHEDULE_STATUS[s.status][1]}`}>{s.in_force ? 'Berlaku hari ini' : SCHEDULE_STATUS[s.status][0]}</span></td>
        <td><div className="row hcs-rowbtn">
          <button className="btn sm" onClick={() => onOpen(s.id)}>Buka</button>
          {canWrite && s.status === 'DRAFT' && <button className="btn sm" onClick={() => setEd(s)}>Ubah</button>}
          {canWrite && <button className="btn sm" onClick={() => setCp({ id: s.id, from: s.code, code: `${s.code}-REV`, name: `${s.name} (revisi)`, adjust_pct: 0, effective_from: new Date().toLocaleDateString('en-CA') })} title="Salin jadi draf baru"><Copy size={14} /></button>}
          {canApprove && s.status === 'DRAFT' && <button className="btn sm primary" onClick={() => setAct({ ...s, confirm: false })}><BadgeCheck size={14} /> Berlakukan</button>}
          {canApprove && s.status !== 'ARCHIVED' && <button className="btn sm" title="Arsipkan" onClick={() => archive(s)}><Archive size={14} /></button>}
          <button className="btn sm" title="Riwayat perubahan" onClick={() => showLog(s)}><FileClock size={14} /></button></div></td></tr>)}
        {rows && !rows.length && <tr><td colSpan={8} className="muted">Belum ada daftar tarif.</td></tr>}{!rows && <tr><td colSpan={8} className="muted">Memuat…</td></tr>}</tbody></table></div>

    {ed && <Modal title={ed.id ? `Ubah ${ed.code}` : 'Daftar tarif baru'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="form-grid hcs-form">
        <label>Kode<input value={ed.code || ''} onChange={set(setEd, 'code')} placeholder="mis. PERBUP-2027" /></label>
        <label>Nama<input value={ed.name || ''} onChange={set(setEd, 'name')} placeholder="mis. Tarif Pelayanan RSUD 2027" /></label>
        <label>Penjamin<select value={ed.payer_scope} onChange={set(setEd, 'payer_scope')}>{Object.entries(PAYER_SCOPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Dasar penetapan (nomor SK / Perkada)<input value={ed.legal_basis || ''} onChange={set(setEd, 'legal_basis')} placeholder="diisi saat/ sebelum diberlakukan" /></label>
        <label>Mulai berlaku<input type="date" value={ed.effective_from?.slice(0, 10) || ''} onChange={set(setEd, 'effective_from')} /></label>
        <label>Akhir berlaku (opsional)<input type="date" value={ed.effective_to?.slice(0, 10) || ''} onChange={set(setEd, 'effective_to')} /></label>
        <label>Catatan<textarea rows={2} value={ed.notes || ''} onChange={set(setEd, 'notes')} /></label>
      </div>
      <label className="check"><input type="checkbox" checked={!!ed.is_assumption} onChange={set(setEd, 'is_assumption')} /> Nilai masih ASUMSI / simulasi</label>
    </Modal>}
    {cp && <Modal title={`Salin ${cp.from} jadi draf baru`} onClose={() => setCp(null)} footer={<><button className="btn" onClick={() => setCp(null)}>Batal</button><button className="btn primary" onClick={copy}>Buat draf</button></>}>
      <div className="form-grid hcs-form">
        <label>Kode draf baru<input value={cp.code} onChange={set(setCp, 'code')} /></label>
        <label>Nama<input value={cp.name} onChange={set(setCp, 'name')} /></label>
        <label>Mulai berlaku<input type="date" value={cp.effective_from} onChange={set(setCp, 'effective_from')} /></label>
        <label>Penyesuaian semua tarif (%)<input inputMode="decimal" value={cp.adjust_pct} onChange={set(setCp, 'adjust_pct')} placeholder="mis. 5 atau -2,5" /></label>
      </div>
      <small className="muted">Semua komponen dikalikan dengan penyesuaian lalu dibulatkan sesuai Pengaturan. Daftar asal tidak berubah.</small>
    </Modal>}
    {act && <Modal title={`Berlakukan ${act.code}`} onClose={() => setAct(null)} footer={<><button className="btn" onClick={() => setAct(null)}>Batal</button><button className="btn primary" onClick={activate}><BadgeCheck size={15} /> Berlakukan</button></>}>
      <p className="small">Setelah diberlakukan, daftar ini <b>terkunci</b> dan dipakai untuk estimasi biaya mulai <b>{fmtDate(act.effective_from)}</b>. Daftar berlaku lain untuk penjamin <b>{PAYER_SCOPES[act.payer_scope]}</b> otomatis ditutup sehari sebelumnya.</p>
      <label>Dasar penetapan (nomor SK Direktur / Peraturan Kepala Daerah)<input value={act.legal_basis || ''} onChange={set(setAct, 'legal_basis')} placeholder="mis. Perbup Sidoarjo No. … Tahun …" /></label>
      {act.is_assumption && <label className="check hcs-warnbox"><input type="checkbox" checked={act.confirm} onChange={set(setAct, 'confirm')} /> Saya menyatakan nilai tarif sudah diganti dengan tarif resmi (bukan asumsi simulasi).</label>}
    </Modal>}
    {log && <Modal wide title={`Riwayat ${log.s.code}`} onClose={() => setLog(null)}>
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Waktu</th><th>Oleh</th><th>Aksi</th><th>Rincian</th></tr></thead>
        <tbody>{log.rows.map((r, i) => <tr key={i}><td className="small">{new Date(r.at).toLocaleString('id-ID')}</td><td className="small">{r.actor || '—'}</td><td>{r.action}</td>
          <td className="small hcs-logd">{r.entity === 'tariff' ? r.entity_key.split(':').slice(1).join(' ') : ''} {r.detail ? JSON.stringify(r.detail).slice(0, 160) : ''}</td></tr>)}
          {!log.rows.length && <tr><td colSpan={4} className="muted">Belum ada riwayat.</td></tr>}</tbody></table></div>
    </Modal>}
  </>;
}

/* ---------------- Matriks tarif ---------------- */
function Matrix({ schedules, sel, setSel, current, setting, canWrite, toast, onChanged }) {
  const [f, setF] = useState({ q: '', type: '', kind: '', missing: '' });
  const [data, setData] = useState(null); const [ed, setEd] = useState(null);
  const load = useCallback(() => { if (!sel) return; api(`/api/hcs/schedules/${sel}?${new URLSearchParams(f)}`).then(setData).catch(e => toast('Gagal memuat', e.message, 'danger')); }, [sel, f, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const editable = canWrite && data?.schedule?.status === 'DRAFT';
  const cols = useMemo(() => CLASS_CODES.filter(c => (data?.items || []).some(i => i.tariffs.some(t => t.class_code === c))), [data]);
  const shown = cols.length ? cols : ['NONE', 'II'];
  const fill = async () => { try { const r = await api(`/api/hcs/schedules/${sel}`, 'POST', { action: 'fill_classes' }); toast('Kelas dilengkapi', `${r.filled} sel tarif dihitung dari faktor kelas`); load(); onChanged(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const exportCsv = () => {
    const rows = (data?.items || []).flatMap(i => i.tariffs.map(t => ({ jenis: i.item_type, kode: i.code, nama: i.name, kelas: t.class_code, ...Object.fromEntries(COMPONENTS.map(([k]) => [k, t[k]])), total: t.total })));
    csvDownload(`tarif-${data?.schedule?.code || 'daftar'}.csv`, [['jenis', 'jenis'], ['kode', 'kode'], ['nama', 'nama'], ['kelas', 'kelas'], ...COMPONENTS.map(([k]) => [k, k]), ['total', 'total']], rows);
  };
  if (!schedules.length) return <p className="muted">Belum ada daftar tarif. Buat di tab Daftar Tarif.</p>;
  return <>
    <div className="row wl-filters">
      <select value={sel || ''} onChange={e => setSel(e.target.value)} aria-label="Daftar tarif" className="hcs-sel">{schedules.map(s => <option key={s.id} value={s.id}>{s.code} — {SCHEDULE_STATUS[s.status][0]}{s.is_assumption ? ' (asumsi)' : ''}</option>)}</select>
      <div className="search-box grow"><Search size={15} /><input value={f.q} onChange={e => setF(x => ({ ...x, q: e.target.value }))} placeholder="Cari kode atau nama…" aria-label="Cari item tarif" /></div>
      <select value={f.type} onChange={e => setF(x => ({ ...x, type: e.target.value }))} aria-label="Jenis item"><option value="">Tindakan & layanan</option><option value="TINDAKAN">Tindakan</option><option value="LAYANAN">Layanan / akomodasi</option></select>
      <select value={f.missing} onChange={e => setF(x => ({ ...x, missing: e.target.value }))} aria-label="Kelengkapan tarif"><option value="">Semua item</option><option value="yes">Belum bertarif</option><option value="no">Sudah bertarif</option></select>
    </div>
    {data && <div className="row hcs-actions">
      <span className={`pill-mini ${SCHEDULE_STATUS[data.schedule.status][1]}`}>{SCHEDULE_STATUS[data.schedule.status][0]}</span>
      {data.schedule.is_assumption && <span className="pill-mini warn">ASUMSI — bukan tarif resmi</span>}
      {!editable && data.schedule.status !== 'DRAFT' && <small className="muted">Terkunci. Gunakan “Salin jadi draf baru” di tab Daftar Tarif untuk revisi.</small>}
      <span className="grow" />
      {editable && <button className="btn" onClick={fill} title={`Isi sel kosong dari kelas acuan ${setting?.base_class || 'II'} × faktor kelas`}><Sparkles size={15} /> Lengkapi kelas dari faktor</button>}
      <button className="btn" onClick={exportCsv}><Download size={15} /> Ekspor CSV</button>
    </div>}
    <div className="tbl-wrap hcs-matrix"><table className="tbl cardify"><thead><tr><th>Item</th><th>Satuan</th>{shown.map(c => <th key={c} className="num">{classLabel(c)}</th>)}</tr></thead>
      <tbody>{data?.items.map(i => {
        const by = Object.fromEntries(i.tariffs.map(t => [t.class_code, t]));
        return <tr key={`${i.item_type}-${i.code}`} className={editable || i.tariffs.length ? 'click' : ''} onClick={() => (editable || i.tariffs.length) && setEd({ item: i, rows: Object.fromEntries(CLASS_CODES.map(c => [c, by[c] ? Object.fromEntries(COMPONENTS.map(([k]) => [k, String(Number(by[c][k]))])) : null])) })}>
          <td><b>{i.name}</b><small className="muted block"><span className="code">{i.code}</span> · {i.item_type === 'LAYANAN' ? SERVICE_CATEGORIES[i.kind] || 'Layanan' : PROC_KINDS[i.kind] || i.kind}{!i.is_active && ' · nonaktif'}</small></td>
          <td className="small">{CHARGE_UNITS[i.charge_unit] || '—'}</td>
          {shown.map(c => <td key={c} className="num">{by[c] ? rupiah(by[c].total) : <span className="muted">—</span>}</td>)}</tr>;
      })}
        {data && !data.items.length && <tr><td colSpan={shown.length + 2} className="muted">Tidak ada item.</td></tr>}{!data && <tr><td colSpan={shown.length + 2} className="muted">Memuat…</td></tr>}</tbody></table></div>
    {ed && <ItemEditor ed={ed} setEd={setEd} editable={editable} setting={setting} schedule={data.schedule} toast={toast} onSaved={() => { setEd(null); load(); onChanged(); }} />}
  </>;
}

function ItemEditor({ ed, setEd, editable, setting, schedule, toast, onSaved }) {
  const i = ed.item;
  const relevant = i.item_type === 'TINDAKAN' ? classesFor(i.care_settings || []) : (i.care_settings?.[0] === 'RI' && !['INTENSIF'].includes(i.kind) ? CLASSES.map(c => c[0]).filter(c => c !== 'NONE') : ['NONE']);
  const classes = CLASS_CODES.filter(c => relevant.includes(c) || ed.rows[c]);
  const base = setting?.base_class || 'II';
  const setCell = (c, k, v) => setEd(x => ({ ...x, rows: { ...x.rows, [c]: { ...(x.rows[c] || Object.fromEntries(COMPONENTS.map(([kk]) => [kk, '0']))), [k]: v.replace(/[^\d.]/g, '') } } }));
  const fromBase = () => {
    const ref = ed.rows[base] || ed.rows.NONE;
    if (!ref) { toast('Isi kelas acuan dulu', `Lengkapi komponen kelas ${classLabel(base)} (atau Non-kelas) lalu ulangi.`, 'warn'); return; }
    const refF = setting.class_factor[ed.rows[base] ? base : 'NONE'] || 1;
    setEd(x => ({ ...x, rows: { ...x.rows, ...Object.fromEntries(classes.filter(c => !x.rows[c]).map(c => [c, Object.fromEntries(Object.entries(scaleClass(ref, (setting.class_factor[c] || 1) / refF, setting.rounding)).map(([k, v]) => [k, String(v)]))])) } }));
  };
  const save = async () => {
    try {
      await api(`/api/hcs/schedules/${schedule.id}`, 'POST', { action: 'save_item', item_type: i.item_type, item_code: i.code,
        rows: CLASS_CODES.map(c => ed.rows[c] ? { class_code: c, ...ed.rows[c] } : { class_code: c, jasa_sarana: '', jasa_medis: '', jasa_keperawatan: '', jasa_lain: '' }) });
      toast('Tarif tersimpan', i.name); onSaved();
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
  };
  return <Modal wide title={i.name} onClose={() => setEd(null)} footer={editable ? <><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan tarif</button></> : undefined}>
    <p className="small muted"><span className="code">{i.code}</span> · {CHARGE_UNITS[i.charge_unit] || ''} · {schedule.code}{schedule.is_assumption && ' · ASUMSI'}</p>
    {editable && <div className="row hcs-actions"><button type="button" className="btn sm" onClick={fromBase}><Calculator size={14} /> Isi kelas kosong dari {classLabel(base)} × faktor kelas</button></div>}
    <div className="tbl-wrap"><table className="tbl compact hcs-edit"><thead><tr><th>Kelas</th>{COMPONENTS.map(([k, l]) => <th key={k} className="num">{l}</th>)}<th className="num">Total</th>{editable && <th />}</tr></thead>
      <tbody>{classes.map(c => { const r = ed.rows[c]; return <tr key={c}>
        <td><b>{classLabel(c)}</b>{setting && <small className="muted block">faktor {setting.class_factor[c]}</small>}</td>
        {COMPONENTS.map(([k, l]) => <td key={k} className="num">{editable ? <input inputMode="numeric" aria-label={`${l} ${classLabel(c)}`} value={r?.[k] ?? ''} placeholder="—" onChange={e => setCell(c, k, e.target.value)} /> : r ? rupiah(r[k]) : '—'}</td>)}
        <td className="num"><b>{r ? rupiah(totalOf(r)) : '—'}</b></td>
        {editable && <td>{r && <button type="button" className="btn sm" aria-label={`Kosongkan ${classLabel(c)}`} onClick={() => setEd(x => ({ ...x, rows: { ...x.rows, [c]: null } }))}><Trash2 size={14} /></button>}</td>}</tr>; })}</tbody></table></div>
    <small className="muted">Jasa sarana mencakup akomodasi, bahan & alat habis pakai non-obat, dan biaya operasional; jasa pelayanan adalah imbalan pelaksana (medis, keperawatan, nakes lain/manajemen). Kosongkan baris bila tindakan tidak tersedia di kelas tersebut.</small>
  </Modal>;
}

/* ---------------- Estimasi biaya (HPK) ---------------- */
function Estimate({ toast }) {
  const [t, setT] = useState(''); const [opts, setOpts] = useState([]);
  const [items, setItems] = useState([]); const [cls, setCls] = useState('II'); const [payer, setPayer] = useState('UMUM'); const [on, setOn] = useState(''); const [out, setRes] = useState(null);
  useEffect(() => { if (t.trim().length < 2) { setOpts([]); return; } const h = setTimeout(() => api(`/api/hcs/estimate?q=${encodeURIComponent(t)}`, 'GET', undefined, { background: true }).then(setOpts).catch(() => setOpts([])), 300); return () => clearTimeout(h); }, [t]);
  useEffect(() => {
    if (!items.length) { setRes(null); return; }
    let live = true; // abaikan respons lama bila masukan sudah berubah
    const body = { items, class_code: cls, payer, on: on || null }, k = JSON.stringify(body);
    const h = setTimeout(() => api('/api/hcs/estimate', 'POST', body)
      .then(r => { if (live) setRes({ ...r, _k: k }); }).catch(e => { if (live) toast('Gagal menghitung', e.message, 'danger'); }), 200);
    return () => { live = false; clearTimeout(h); };
  }, [items, cls, payer, on, toast]);
  // hasil hanya dipakai bila sesuai masukan saat ini (baris dipasangkan per indeks item)
  const res = out && out._k === JSON.stringify({ items, class_code: cls, payer, on: on || null }) ? out : null;
  const add = o => { if (items.length >= 100) { toast('Batas tercapai', 'Estimasi maksimal 100 item.', 'warn'); return; } setItems(x => [...x, { item_type: o.item_type, item_code: o.code, name: o.name, qty: 1, cito: false }]); setT(''); setOpts([]); };
  const upd = (idx, k, v) => setItems(x => x.map((r, i) => (i === idx ? { ...r, [k]: v } : r)));
  return <>
    <p className="small muted">Perkiraan biaya untuk menjelaskan hak pasien atas informasi biaya (STARKES bab HPK) — memakai daftar tarif yang <b>berlaku</b> pada tanggal pelayanan.</p>
    <div className="form-grid g3 hcs-form">
      <label>Kelas perawatan<select value={cls} onChange={e => setCls(e.target.value)}>{CLASSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label>Penjamin<select value={payer} onChange={e => setPayer(e.target.value)}>{Object.entries(PAYER_SCOPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Tanggal pelayanan<input type="date" value={on} onChange={e => setOn(e.target.value)} /></label>
    </div>
    <div className="hcs-term"><div className="search-box"><Search size={15} /><input value={t} onChange={e => setT(e.target.value)} placeholder="Tambah tindakan / layanan (nama, kode, ICD-9-CM)…" aria-label="Cari item estimasi" /></div>
      {opts.length > 0 && <ul className="pick-list">{opts.map(o => <li key={`${o.item_type}-${o.code}`}><button type="button" onClick={() => add(o)}><span className="code">{o.code}</span><span>{o.name} <small className="muted">{o.item_type === 'LAYANAN' ? 'layanan' : 'tindakan'} · {CHARGE_UNITS[o.charge_unit] || ''}</small></span></button></li>)}</ul>}</div>
    {items.length > 0 && <div className="hcs-print">
      <div className="hcs-print-head"><b>Estimasi Biaya Pelayanan</b><span>{classLabel(cls)} · {PAYER_SCOPES[payer]} · {res?.schedule ? `${res.schedule.code}${res.schedule.legal_basis ? ` (${res.schedule.legal_basis})` : ''}` : 'tidak ada daftar tarif berlaku'}</span></div>
      <div className="tbl-wrap"><table className="tbl compact hcs-est"><thead><tr><th>Item</th><th className="num">Jumlah</th><th>Cito</th><th className="num">Tarif satuan</th><th className="num">Subtotal</th><th className="no-print" /></tr></thead>
        <tbody>{items.map((it, idx) => { const l = res?.lines?.[idx]; return <tr key={idx}>
          <td>{it.name}<small className="muted block">{it.item_code}{l?.class_used && l.class_used !== cls ? ` · tarif ${classLabel(l.class_used)}` : ''}</small></td>
          <td className="num"><input className="hcs-qty" inputMode="numeric" aria-label="Jumlah" value={it.qty} onChange={e => upd(idx, 'qty', String(Math.min(365, Number(e.target.value.replace(/\D/g, '')) || 1)))} /></td>
          <td>{it.item_type === 'TINDAKAN' ? <input type="checkbox" aria-label="Cito" checked={!!it.cito} onChange={e => upd(idx, 'cito', e.target.checked)} /> : '—'}</td>
          <td className="num">{l ? (l.unit_price == null ? <span className="pill-mini warn">Belum bertarif</span> : rupiah(l.unit_price)) : '…'}</td>
          <td className="num">{l?.subtotal != null ? rupiah(l.subtotal) : '—'}</td>
          <td className="no-print"><button type="button" className="btn sm" aria-label="Hapus item" onClick={() => setItems(x => x.filter((_, i) => i !== idx))}><Trash2 size={14} /></button></td></tr>; })}</tbody>
        <tfoot><tr><td colSpan={4}><b>Total perkiraan</b>{res?.missing > 0 && <small className="muted block">{res.missing} item belum bertarif tidak dihitung</small>}</td><td className="num"><b>{rupiah(res?.total || 0)}</b></td><td className="no-print" /></tr></tfoot></table></div>
      {res && <p className="small muted">{res.disclaimer}{res.cito_pct ? ` Tindakan cito dikenai tambahan ${res.cito_pct}%.` : ''} Belum termasuk obat, BMHP, dan pemeriksaan yang belum direncanakan. Untuk pasien JKN, pembayaran mengikuti tarif INA-CBG sesuai ketentuan.</p>}
    </div>}
    {items.length > 0 && <div className="row hcs-actions"><button className="btn" onClick={() => window.print()}><Printer size={15} /> Cetak</button><button className="btn" onClick={() => setItems([])}>Kosongkan</button></div>}
  </>;
}

/* ---------------- Pengaturan ---------------- */
function Settings({ setting, canWrite, toast, onSaved }) {
  const [s, setS] = useState(setting);
  useEffect(() => { setS(setting); }, [setting]);
  if (!s) return <p className="muted">Memuat…</p>;
  const set = k => e => setS(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const save = async () => { try { onSaved(await api('/api/hcs/settings', 'POST', s)); toast('Pengaturan tersimpan'); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return <section className="ehr-card hcs-card">
    <div className="form-grid g3 hcs-form">
      <label>Kelas RS (penetapan saat ini)<input value={s.hospital_class} onChange={set('hospital_class')} disabled={!canWrite} /></label>
      <label>Regional tarif INA-CBG<input value={s.inacbg_regional} onChange={set('inacbg_regional')} disabled={!canWrite} /></label>
      <label>Kelas RS untuk tarif INA-CBG<input value={s.inacbg_hospital_class} onChange={set('inacbg_hospital_class')} disabled={!canWrite} /></label>
      <label className="span3">Catatan klasifikasi (PMK 6/2026)<textarea rows={2} value={s.classification_note} onChange={set('classification_note')} disabled={!canWrite} /></label>
      <label>Bentuk pengelolaan<input value={s.ownership} onChange={set('ownership')} disabled={!canWrite} /></label>
      <label className="span2">Kewenangan penetapan tarif<textarea rows={2} value={s.tariff_authority} onChange={set('tariff_authority')} disabled={!canWrite} /></label>
      <label>Kelas acuan<select value={s.base_class} onChange={set('base_class')} disabled={!canWrite}>{CLASSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label>Tambahan cito (%)<input inputMode="numeric" value={s.cito_pct} onChange={set('cito_pct')} disabled={!canWrite} /></label>
      <label>Pembulatan (Rp)<select value={s.rounding} onChange={e => setS(x => ({ ...x, rounding: Number(e.target.value) }))} disabled={!canWrite}>{[0, 100, 500, 1000, 5000].map(v => <option key={v} value={v}>{v ? rupiah(v) : 'Tanpa pembulatan'}</option>)}</select></label>
    </div>
    <h4>Faktor kelas terhadap kelas acuan <small className="muted">(ASUMSI — pola PMK 85/2015: kelas III &lt; kelas II = titik impas &lt; kelas lain)</small></h4>
    <div className="hcs-factors">{CLASSES.map(([k, l]) => <label key={k}>{l}<input inputMode="decimal" value={s.class_factor[k]} disabled={!canWrite} onChange={e => setS(x => ({ ...x, class_factor: { ...x.class_factor, [k]: e.target.value } }))} /></label>)}</div>
    <label>Teks penafian estimasi biaya<textarea rows={2} value={s.estimate_disclaimer} onChange={set('estimate_disclaimer')} disabled={!canWrite} /></label>
    <label className="check"><input type="checkbox" checked={!!s.assumption} onChange={set('assumption')} disabled={!canWrite} /> Parameter masih asumsi (belum ditetapkan manajemen)</label>
    {canWrite && <div className="row hcs-actions"><button className="btn primary" onClick={save}>Simpan pengaturan</button></div>}
  </section>;
}

/* ---------------- Acuan regulasi ---------------- */
const REGS = [
  ['Permenkes 6/2026 tentang Rumah Sakit', 'Ps. 71: RS menetapkan tarif berdasarkan pola tarif nasional (Menteri) dan pagu tarif maksimal (gubernur); tarif JKN mengacu standar tarif Menteri. Ps. 72: prinsip keterjangkauan, keadilan, keberlanjutan. Ps. 12: klasifikasi per kelompok pelayanan (dasar, madya, utama, paripurna). Ps. 15 ayat (5): rawat inap nonintensif di kelas rawat inap standar dan kelas eksekutif. Ps. 83: masa penyesuaian 2 tahun. Ps. 84: mencabut Permenkes 85/2015.'],
  ['Permenkes 85/2015 — Pola Tarif Nasional RS (dicabut, rujukan struktur)', 'Tarif = jasa sarana + jasa pelayanan; tindakan operatif & non-operatif dikategorikan kecil, sedang, besar, khusus; kelas III di bawah kelas II (titik impas), kelas lain di atasnya berdasarkan kepatutan; unit cost per kegiatan. Dipakai sebagai kerangka sampai pola tarif nasional baru ditetapkan Menteri.'],
  ['Permendagri 79/2018 — BLUD', 'Tarif layanan RSUD berstatus BLUD ditetapkan dengan Peraturan Kepala Daerah atas usulan pemimpin BLUD, berdasarkan biaya satuan per unit layanan.'],
  ['Perpres 59/2024 — Jaminan Kesehatan (KRIS)', 'Kelas Rawat Inap Standar dengan kriteria sarana-prasarana; diterapkan bertahap.'],
  ['Permenkes 3/2023 — Standar Tarif JKN', 'Tarif INA-CBG per regional & kelas RS untuk klaim BPJS; iDRG (strata dasar–paripurna) masih tahap uji coba per akhir 2026. Tarif RS di modul ini menjadi acuan pasien umum/asuransi dan analisis selisih biaya.'],
  ['KMK HK.01.07/MENKES/1596/2024 — Standar Akreditasi RS (STARKES)', 'HPK: pasien/keluarga memperoleh informasi termasuk perkiraan biaya. TKRS: pimpinan menetapkan & meninjau tarif. MRMIK: kodifikasi tindakan memakai ICD-9-CM. Jejak audit perubahan tarif tersedia di riwayat daftar tarif.'],
];
function Regulations({ setting }) {
  return <section className="ehr-card hcs-card">
    <p className="small">Ringkasan acuan (diperiksa 14 Desember 2026). Verifikasi ulang naskah resmi di JDIH Kemenkes/BPK sebelum SK tarif ditetapkan.</p>
    <ul className="hcs-regs">{REGS.map(([t, d]) => <li key={t}><b>{t}</b><p>{d}</p></li>)}</ul>
    {setting && <p className="small muted">Profil RS di aplikasi: kelas {setting.hospital_class} · INA-CBG {setting.inacbg_regional}, kelas {setting.inacbg_hospital_class} · {setting.ownership}.</p>}
  </section>;
}
