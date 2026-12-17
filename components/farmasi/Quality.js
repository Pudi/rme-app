'use client';
import { useEffect, useState } from 'react';
import { Activity, AlertTriangle, BadgeCheck, ClipboardCheck, Clock, FileSearch, Gauge, MapPin, PackageX, Pill, ScanBarcode, Settings2, ShieldAlert, ShieldCheck, Siren, Snowflake, Tags } from 'lucide-react';
import { Modal, useToast } from '../ui';
import { api } from '@/lib/client';
import { MODES } from '@/lib/inv-calc';
import { Empty, Field, Kpi, Seg, Skel, Tag, dmy, dmyHm, nf, rp, useInv, useInvCtx, usePost } from './Common';
import DepoRules from './DepoRules';
import AnchorPanel from './Integrity';

/* Mutu & Audit (v0.106.0): indikator mutu farmasi (JCI MMU / SNARS PKPO), recall per batch dengan dampak ke pasien, jejak audit tak dapat diubah
   (rantai hash SHA-256), dan pengaturan (mode stok, ambang ED, rantai dingin, toleransi, target TAT, routing depo, lokasi, penugasan pengguna). */
export default function Quality({ sub: sub0 = 'dasbor' }) {
  const { perm } = useInvCtx();
  const subs = [['dasbor', 'Dasbor mutu'], ...(perm.mutu.read ? [['recall', 'Recall batch'], ['audit', 'Jejak audit']] : []), ...(perm.config.read ? [['atur', 'Pengaturan']] : [])];
  const [sub, setSub] = useState(subs.some(s => s[0] === sub0) ? sub0 : 'dasbor');
  return <div className="sf-pane"><Seg value={sub} onChange={setSub} label="Mutu & audit" items={subs} />
    {sub === 'dasbor' && <Dashboard go={setSub} />}{sub === 'recall' && <Recalls />}{sub === 'audit' && <Audit />}{sub === 'atur' && <Settings />}</div>;
}

/* ---------- Dasbor mutu ---------- */
const pctTone = (v, good, warn) => (v == null ? 'gray' : v >= good ? 'ok' : v >= warn ? 'warn' : 'bad');
function Dashboard({ go }) {
  const { d, loading } = useInv('quality', {}, { poll: 120000 });
  const { boot } = useInvCtx();
  const bc = useInv('bcma_stats', { days: 30 });
  if (loading && !d) return <Skel n={4} />;
  if (!d) return <Empty I={Gauge} title="Dasbor belum dapat dimuat">Anda memerlukan hak akses Mutu atau Pengadaan.</Empty>;
  const tiers = boot?.settings?.ed_tiers || [12, 6, 3];
  const vz = d.v_items.zero;
  return <>
    {d.mode === 'off' && <p className="sf-co nc-callout info"><AlertTriangle size={15} /> Mode stok <b>belum dipakai</b>, sehingga indikator berbasis stok (cakupan potong stok, stok-out) belum bermakna. Aktifkan <i>Pantau (paralel)</i> di tab Pengaturan setelah penerimaan awal & opname selesai.</p>}
    {d.mode === 'warn' && <p className="sf-co nc-callout warn"><Activity size={15} /> <b>Masa paralel (shadow run)</b>: stok dipotong bila tersedia, tanpa memblokir penyerahan. Pindah ke mode <i>Ketat</i> bila cakupan potong stok ≥ 95 % dan akurasi opname ≥ 98 %.</p>}
    <section className="um-kpi sf-kpi" aria-label="Indikator mutu">
      <Kpi i={0} I={ShieldCheck} tone={d.audit.ok === false ? 'bad' : d.audit.ok ? 'ok' : 'gray'} value={d.audit.ok === false ? 'Rusak' : d.audit.ok ? 'Utuh' : '–'} label="Rantai audit" sub={`${nf(d.audit.checked, 0)} catatan terverifikasi`} onClick={() => go('audit')} />
      <Kpi i={1} I={PackageX} tone={d.ed.expired > 0 ? 'bad' : 'ok'} value={nf(d.ed.expired, 0)} label="Batch kedaluwarsa masih bersaldo" sub="musnahkan dengan berita acara" />
      <Kpi i={2} I={Clock} tone={d.ed.ed3 > 0 ? 'warn' : 'ok'} value={nf(d.ed.ed3, 0)} label={`Batch ED ≤ ${tiers[2]} bln`} sub={`${nf(d.ed.ed6, 0)} batch ${tiers[2]}–${tiers[1]} bln · ${nf(d.ed.ed12, 0)} batch ${tiers[1]}–${tiers[0]} bln`} />
      <Kpi i={3} I={ShieldAlert} tone={vz > 0 ? 'bad' : d.v_items.total ? 'ok' : 'gray'} value={d.v_items.total ? `${vz}/${d.v_items.total}` : '–'} label="Obat vital kosong" sub="indikator stock-out (target 0)" />
      <Kpi i={4} I={ClipboardCheck} tone={pctTone(d.opname.accuracy, 98, 95)} value={d.opname.accuracy == null ? '–' : `${nf(d.opname.accuracy, 1)}%`} label="Akurasi opname (90 hari)" sub={d.opname.n ? `${d.opname.n} opname · ${d.opname.lines} baris` : 'belum ada opname'} />
      <Kpi i={5} I={Gauge} tone={pctTone(d.coverage.pct, 95, 80)} value={d.coverage.pct == null ? '–' : `${d.coverage.pct}%`} label="Cakupan potong stok" sub={d.coverage.lines ? `${d.coverage.covered} dari ${d.coverage.lines} item resep (30 hari)` : 'belum ada penyerahan di mode aktif'} />
    </section>
    <section className="sf-kpi3" aria-label="Waktu tunggu & kualitas">
      <div className="sf-card"><h4><Clock size={15} /> Waktu tunggu resep (30 hari)</h4>
        <TatRow label="Obat jadi" st={d.tat.ready} target={d.tat.target.ready} /><TatRow label="Racikan" st={d.tat.compound} target={d.tat.target.compound} />
        <small className="muted">Target blueprint {d.tat.target.ready}/{d.tat.target.compound} menit; SPM Kemenkes 30/60 menit. Diatur di Pengaturan.</small></div>
      <div className="sf-card"><h4><PackageX size={15} /> Pemusnahan & karantina</h4>
        <p className="sf-par"><b>{d.writeoff.pct == null ? '–' : `${nf(d.writeoff.pct, 1)}%`}</b> nilai dimusnahkan dari nilai diterima (12 bln) <small className="muted">· dimusnahkan {rp(d.writeoff.disposed)}</small></p>
        <p className="sf-par"><b>{d.quarantine.n}</b> batch di karantina {d.quarantine.n > 0 && <small className={d.quarantine.oldest_days > 3 ? 'bad-txt' : 'muted'}>· tertua {d.quarantine.oldest_days} hari</small>}</p></div>
      {bc.d?.stats && <div className="sf-card"><h4><ScanBarcode size={15} /> Pindai tempat tidur (BCMA · 30 hari)</h4>
        <p className="sf-par"><b>{bc.d.stats.coverage == null ? '–' : `${nf(bc.d.stats.coverage, 1)}%`}</b> pemberian obat dipindai <small className="muted">· {nf(bc.d.stats.scanned, 0)} dari {nf(bc.d.stats.given, 0)} pemberian</small></p>
        <p className="sf-par"><b>{nf(bc.d.stats.mismatch, 0)}</b> salah pasien/obat tertangkap <small className="muted">· {nf(bc.d.stats.override, 0)} dilanjutkan dengan alasan tanpa pindai · mode {boot?.settings?.bcma === 'required' ? 'wajib' : 'opsional'}</small></p>
        {bc.d.recent?.length > 0 && <small className="muted">Terakhir: {bc.d.recent.slice(0, 3).map(r => `${r.name || 'obat'} (${r.user_name || '–'})`).join('; ')}</small>}</div>}
      <div className="sf-card"><h4><Tags size={15} /> Kelengkapan data</h4>
        <p className="sf-par"><b>{d.no_price ?? '–'}</b> obat aktif belum bertarif di <i>Master Tarif › Harga Obat & BMHP</i> <small className="muted">· tidak ikut dihitung di Biaya Berjalan</small></p></div>
    </section></>;
}
function TatRow({ label, st, target }) {
  const tone = st.within == null ? '' : st.within >= 90 ? 'ok-txt' : st.within >= 70 ? '' : 'bad-txt';
  return <div className="sf-tat"><span>{label}</span>{st.n ? <><div className="sf-tat-t" aria-hidden="true"><i style={{ width: `${st.within}%` }} /></div><b className={tone}>{st.within}%</b><small className="muted">≤ {target} mnt · rerata {st.avg} mnt · n={st.n}</small></> : <small className="muted">belum ada data</small>}</div>;
}

/* ---------- Recall ---------- */
const RES = { RETURN: 'Retur ke PBF', DESTROY: 'Musnahkan', RELEASE: 'Batalkan recall (lepas tahan)' };
function Recalls() {
  const { d, load, loading } = useInv('recalls');
  const [mk, setMk] = useState(false);
  const [open, setOpen] = useState(null);
  const { perm } = useInvCtx();
  return <>
    <div className="sf-tools"><p className="muted sf-grow">Penarikan obat per batch: stok batch ditahan di semua lokasi, dan daftar pasien yang sudah menerima batch tersebut ditelusuri dari kartu stok.</p>
      {perm.mutu.write && <button className="btn danger" onClick={() => setMk(true)}><Siren size={15} /> Mulai recall</button>}</div>
    {loading && !d ? <Skel n={3} /> : !d?.rows.length ? <Empty I={Siren} title="Belum ada recall">Recall dimulai bila ada pemberitahuan BPOM/PBF atau temuan mutu pada suatu batch.</Empty> :
      <div className="sf-list sf-list-sm">{d.rows.map(r => <button key={r.id} className="sf-row sf-row-r" onClick={() => setOpen(r.id)}>
        <span className="sf-rn"><b>{r.number}</b><small>{dmyHm(r.created_at)} · {r.created_by_name || '–'}{r.ref_no ? ` · ${r.ref_no}` : ''}</small><small>{r.reason}</small></span>
        <span className="sf-rq"><b>{r.batches}</b><small>batch</small></span><span className="sf-re"><b>{nf(r.patients, 0)}</b><small>pasien</small></span>
        <span className="sf-rs"><Tag tone={r.status === 'OPEN' ? 'bad' : 'ok'}>{r.status === 'OPEN' ? 'Terbuka' : 'Selesai'}</Tag></span></button>)}</div>}
    {mk && <StartRecall onClose={() => setMk(false)} onDone={() => { setMk(false); load(); }} />}
    {open && <RecallModal id={open} onClose={() => setOpen(null)} onDone={load} />}</>;
}
function StartRecall({ onClose, onDone }) {
  const [term, setTerm] = useState('');
  const [qd, setQd] = useState('');
  const [sel, setSel] = useState([]);
  const [src, setSrc] = useState('BPOM');
  const [ref, setRef] = useState('');
  const [why, setWhy] = useState('');
  const [post, busy] = usePost();
  useEffect(() => { const t = setTimeout(() => setQd(term.trim()), 300); return () => clearTimeout(t); }, [term]);
  const found = useInv('batches', { q: qd }, { skip: qd.length < 2 });
  const ids = sel.map(s => s.batch_id).join(',');
  const prev = useInv('recall_preview', { ids }, { skip: !sel.length });
  const p = prev.d;
  const add = b => setSel(s => (s.some(x => x.batch_id === b.batch_id) ? s : [...s, b]));
  const ok = sel.length > 0 && why.trim().length >= 10;
  const go = async () => { const r = await post('recall_start', { batch_ids: sel.map(s => s.batch_id), source: src, ref_no: ref, reason: why }, x => `Recall ${x.number}: ${nf(x.locked, 0)} unit ditahan, ${x.patients} pasien tercatat.`); if (r) onDone(); };
  return <Modal title="Mulai recall batch" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn danger" disabled={!ok || busy} onClick={go}>{busy ? 'Memproses…' : 'Tahan batch & mulai recall'}</button></>}>
    <div className="sf-form">
      <Field label="Cari batch (no. batch / nama obat)"><input value={term} onChange={e => setTerm(e.target.value)} placeholder="mis. nama obat atau nomor batch" autoFocus /></Field>
      {qd.length >= 2 && <div className="sf-list sf-list-sm">{found.loading && !found.d ? <Skel n={2} /> : !found.d?.rows.length ? <small className="muted">Batch tidak ditemukan.</small> : found.d.rows.map(b => <button key={b.batch_id} type="button" className="sf-row sf-row-s" onClick={() => add(b)}>
        <span className="sf-rn"><b>{b.name}</b><small>Batch {b.batch_no} · ED {dmy(b.expiry)}{b.supplier ? ` · ${b.supplier}` : ''}</small></span><span className="sf-rq"><b>{nf(b.on_hand)}</b><small>{b.unit}</small></span></button>)}</div>}
      {sel.length > 0 && <div className="sf-chips" aria-label="Batch dipilih">{sel.map(b => <button key={b.batch_id} type="button" className="fx-chip btnish on2" onClick={() => setSel(s => s.filter(x => x.batch_id !== b.batch_id))} title="Klik untuk melepas">{b.name} · {b.batch_no} ✕</button>)}</div>}
      {sel.length > 0 && (prev.loading && !p ? <Skel n={1} /> : p && <div className="sf-co nc-callout warn"><b>Dampak:</b> {nf(p.total_on_hand)} unit bersaldo di {new Set(p.stock.map(s => s.location_id)).size} lokasi akan ditahan; {p.patients_count} pasien telah menerima batch ini{p.transfers.length > 0 && <> · {p.transfers.length} transfer sedang berjalan ({p.transfers.map(t => t.number).join(', ')})</>}.</div>)}
      <div className="sf-form-l"><Field label="Sumber"><select value={src} onChange={e => setSrc(e.target.value)}>{['BPOM', 'PBF / prinsipal', 'Temuan internal', 'Laporan MESO / KTD', 'Lainnya'].map(x => <option key={x}>{x}</option>)}</select></Field>
        <Field label="No. surat / referensi"><input value={ref} onChange={e => setRef(e.target.value)} maxLength={80} /></Field></div>
      <Field label="Alasan / uraian recall" hint="Minimal 10 karakter. Tercatat di jejak audit."><textarea rows={3} value={why} onChange={e => setWhy(e.target.value)} maxLength={1000} /></Field>
    </div></Modal>;
}
function RecallModal({ id, onClose, onDone }) {
  const { perm } = useInvCtx();
  const { d, load } = useInv('recall', { id });
  const [res, setRes] = useState('RETURN');
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [post, busy] = usePost();
  const r = d?.recall, live = d?.live;
  const close = async () => { const x = await post('recall_close', { id, resolution: res, ref_no: ref, note }, y => `Recall ditutup: ${nf(y.handled)} unit diselesaikan.`); if (x) { await load(); onDone(); } };
  return <Modal title={r ? `Recall ${r.number}` : 'Recall'} onClose={onClose}>
    {!d ? <Skel n={3} /> : <div className="sf-form">
      <p><Tag tone={r.status === 'OPEN' ? 'bad' : 'ok'}>{r.status === 'OPEN' ? 'Terbuka' : 'Selesai'}</Tag> <small className="muted">{dmyHm(r.created_at)} · {r.created_by_name || '–'} · {r.source || '–'}{r.ref_no ? ` · ${r.ref_no}` : ''}</small></p>
      <p>{r.reason}</p>
      {r.close_note && <p className="sf-co nc-callout ok"><BadgeCheck size={15} /> {r.close_note} <small className="muted">· {r.closed_by_name || '–'} · {dmyHm(r.closed_at)}</small></p>}
      <h4 className="sf-h">Batch & lokasi</h4>
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Obat</th><th>Batch</th><th>ED</th><th>Lokasi</th><th>Status</th><th className="r">Jumlah</th></tr></thead><tbody>
        {live.batches.map(b => { const ss = live.stock.filter(s => s.batch_id === b.batch_id); return ss.length ? ss.map(s => <tr key={b.batch_id + s.location_id + s.status}><td>{b.name}</td><td>{b.batch_no}</td><td>{dmy(b.expiry)}</td><td>{s.loc_code}</td><td><Tag tone={s.status === 'RECALL' ? 'bad' : ''}>{s.status}</Tag></td><td className="r">{nf(s.qty)} {b.unit}</td></tr>)
          : <tr key={b.batch_id}><td>{b.name}</td><td>{b.batch_no}</td><td>{dmy(b.expiry)}</td><td colSpan={3} className="muted">tidak ada stok tersisa</td></tr>; })}</tbody></table></div>
      {live.transfers.length > 0 && <p className="sf-co nc-callout warn"><AlertTriangle size={15} /> Transfer masih berjalan membawa batch ini: {live.transfers.map(t => `${t.number} → ${t.to_code} (${t.status})`).join(', ')}. Hubungi unit penerima.</p>}
      <h4 className="sf-h">Pasien yang menerima ({live.patients_count})</h4>
      {live.patients.length === 0 ? <small className="muted">Tidak ada penyerahan tercatat untuk batch ini (mungkin diserahkan sebelum mode stok aktif).</small> :
        <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Pasien</th><th>No. RM</th><th>Unit</th><th>DPJP / penulis resep</th><th>Resep</th><th>Obat</th><th className="r">Jumlah</th></tr></thead><tbody>
          {live.patients.map((x, i) => <tr key={i}><td>{x.patient}</td><td>{x.mrn || '–'}</td><td>{x.unit || x.encounter_class}</td><td>{x.prescriber || '–'}</td><td>{x.rx_number}<br /><small className="muted">{dmy(x.dispensed_at)}</small></td><td>{x.drug}</td><td className="r">{nf(x.qty)} {x.drug_unit}</td></tr>)}</tbody></table></div>}
      {r.status === 'OPEN' && perm.mutu.write && <>
        <h4 className="sf-h">Selesaikan recall</h4>
        <Seg value={res} onChange={setRes} label="Penyelesaian" items={Object.entries(RES)} />
        {res !== 'RELEASE' && <Field label={res === 'RETURN' ? 'No. nota retur ke PBF' : 'No. berita acara pemusnahan'}><input value={ref} onChange={e => setRef(e.target.value)} maxLength={60} /></Field>}
        <Field label="Catatan penutupan"><textarea rows={2} value={note} onChange={e => setNote(e.target.value)} maxLength={300} /></Field>
        <button className="btn primary" disabled={busy || note.trim().length < 5 || (res !== 'RELEASE' && !ref.trim())} onClick={close}>{busy ? 'Memproses…' : 'Tutup recall'}</button></>}
    </div>}
  </Modal>;
}

/* ---------- Jejak audit ---------- */
function Audit() {
  const [term, setTerm] = useState('');
  const [qd, setQd] = useState('');
  const [ent, setEnt] = useState('');
  const [rows, setRows] = useState([]);
  const [next, setNext] = useState(null);
  const [more, setMore] = useState(false);
  const [ver, setVer] = useState(null);
  const [vb, setVb] = useState(false);
  const toast = useToast();
  useEffect(() => { const t = setTimeout(() => setQd(term.trim()), 300); return () => clearTimeout(t); }, [term]);
  const { d, loading } = useInv('audit', { q: qd, entity: ent });
  useEffect(() => { if (d) { setRows(d.rows); setNext(d.next); setMore(d.rows.length >= 60); } }, [d]);
  const loadMore = async () => {
    try { const r = await api(`/api/inv?view=audit&q=${encodeURIComponent(qd)}&entity=${ent}&before=${next}`); setRows(x => [...x, ...r.rows]); setNext(r.next); setMore(r.rows.length >= 60); } catch (e) { toast('Gagal memuat', e.message, 'danger'); }
  };
  const verify = async () => { setVb(true); try { setVer(await api('/api/inv?view=audit_verify')); } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setVb(false); } };
  return <>
    <AnchorPanel />
    <div className="sf-tools"><div className="field kp-search sf-grow"><FileSearch size={16} aria-hidden="true" /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari pelaku, aksi, nomor, alasan…" aria-label="Cari audit" /></div>
      <select value={ent} onChange={e => setEnt(e.target.value)} aria-label="Entitas"><option value="">Semua entitas</option>{['stock', 'item', 'po', 'pr', 'receipt', 'transfer', 'recall', 'fm_proposal', 'setting', 'location', 'rx_item'].map(x => <option key={x}>{x}</option>)}</select>
      <button className="btn" onClick={verify} disabled={vb}><ShieldCheck size={15} /> {vb ? 'Memverifikasi…' : 'Verifikasi rantai'}</button></div>
    {ver && <p className={`sf-co nc-callout ${ver.ok ? 'ok' : 'danger'}`}>{ver.ok ? <><BadgeCheck size={15} /> Rantai hash utuh: {nf(ver.checked, 0)} catatan terverifikasi, tidak ada perubahan/penghapusan.</> : <><Siren size={15} /> <b>Rantai audit rusak</b> pada catatan #{ver.broken_id}. Segera laporkan ke Komite Mutu & TI.</>}</p>}
    {loading && !rows.length ? <Skel n={5} /> : !rows.length ? <Empty I={FileSearch} title="Belum ada catatan audit">Setiap perubahan stok, persetujuan, dan pengaturan tercatat di sini.</Empty> :
      <div className="tbl-wrap"><table className="tbl compact sf-aud"><thead><tr><th>Waktu</th><th>Pelaku</th><th>Aksi</th><th>Objek</th><th>Alasan / perubahan</th><th>Hash</th></tr></thead><tbody>
        {rows.map(r => <tr key={r.id}><td>{dmyHm(r.at)}</td><td>{r.actor_name || '–'}<br /><small className="muted">{r.role || ''}</small></td><td><Tag>{r.action}</Tag></td><td>{r.entity}<br /><small className="muted">{String(r.entity_id || '').slice(0, 14)}</small></td>
          <td>{r.reason || <small className="muted">{summ(r.before, r.after)}</small>}</td><td><code>{r.hash}</code></td></tr>)}</tbody></table></div>}
    {more && <div className="kp-pager sf-pager"><button className="btn sm" onClick={loadMore}>Muat lebih banyak</button></div>}</>;
}
const summ = (b, a) => { try { const s = JSON.stringify(a ?? b ?? ''); return s.length > 90 ? `${s.slice(0, 90)}…` : s; } catch { return ''; } };

/* ---------- Pengaturan ---------- */
const CLASSES = [['AMB', 'Rawat jalan'], ['EMER', 'IGD'], ['IMP', 'Rawat inap'], ['CHEMO', 'Sitostatika']];
const MODE_HELP = { off: 'Resep tetap dilayani seperti biasa, stok tidak berubah. Gunakan selama penerimaan awal & opname pertama.', warn: 'Setiap penyerahan memotong stok FEFO bila tersedia; kekurangan hanya diberi peringatan. Jalankan 2–4 minggu sambil membandingkan dengan kartu stok manual.', strict: 'Penyerahan ditolak bila stok batch (belum kedaluwarsa, berstatus lepas) di depo tidak cukup. Aktifkan setelah cakupan ≥ 95 % dan akurasi opname ≥ 98 %.' };
function Settings() {
  const { reload } = useInvCtx();
  const { d, load, loading } = useInv('admin');
  const [post, busy] = usePost();
  const [f, setF] = useState(null);
  const [edLoc, setEdLoc] = useState(null);
  const [usr, setUsr] = useState(null);
  useEffect(() => { if (d?.settings) setF(JSON.parse(JSON.stringify(d.settings))); }, [d]);
  if (loading && !d) return <Skel n={4} />;
  if (!d || !f) return <Empty I={Settings2} title="Pengaturan tidak dapat dimuat">Memerlukan hak akses Pengaturan Farmasi.</Empty>;
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const num = (k, lo, hi, step = 1, unit = '') => <input type="number" min={lo} max={hi} step={step} value={f[k] ?? ''} onChange={e => set(k, e.target.value === '' ? '' : Number(e.target.value))} aria-label={k} />;
  const depos = d.locations.filter(l => l.kind === 'DEPO' && l.is_active);
  const changed = JSON.stringify(f) !== JSON.stringify(d.settings);
  const save = async () => {
    const r = await post('settings_save', { mode: f.mode, ed_tiers: f.ed_tiers, cold_range: f.cold_range, min_shelf_months: f.min_shelf_months, qty_tol_pct: f.qty_tol_pct, price_tol_pct: f.price_tol_pct, total_tol: f.total_tol, adjust_limit: f.adjust_limit, fm_quorum: f.fm_quorum,
      window_days: f.window_days, review_days: f.review_days, ekat_tol_pct: f.ekat_tol_pct, bcma: f.bcma, bud_facility: f.bud_facility, default_lead_days: f.default_lead_days, default_lead_sd: f.default_lead_sd, tat: f.tat, routing: f.routing, reason: 'Ubah pengaturan SIM-Farmasi' }, 'Pengaturan tersimpan.');
    if (r) { await load(); reload(); }
  };
  return <>
    <section className="sf-card"><h4><Pill size={15} /> Mode pemotongan stok</h4>
      <div className="sf-modes" role="radiogroup" aria-label="Mode stok">{Object.entries(MODES).map(([k, l]) => <label key={k} className={`sf-mode${f.mode === k ? ' on' : ''}`}><input type="radio" name="mode" checked={f.mode === k} onChange={() => set('mode', k)} /><span><b>{l}</b><small>{MODE_HELP[k]}</small></span></label>)}</div></section>
    <section className="sf-card"><h4><Clock size={15} /> Kedaluwarsa & rantai dingin</h4>
      <div className="sf-form-l"><Field label="Ambang ED (bulan) — rencana retur"><input type="number" min={1} max={60} value={f.ed_tiers[0]} onChange={e => set('ed_tiers', [Number(e.target.value), f.ed_tiers[1], f.ed_tiers[2]])} /></Field>
        <Field label="Prioritas distribusi"><input type="number" min={1} max={60} value={f.ed_tiers[1]} onChange={e => set('ed_tiers', [f.ed_tiers[0], Number(e.target.value), f.ed_tiers[2]])} /></Field>
        <Field label="Blokir distribusi reguler"><input type="number" min={1} max={60} value={f.ed_tiers[2]} onChange={e => set('ed_tiers', [f.ed_tiers[0], f.ed_tiers[1], Number(e.target.value)])} /></Field>
        <Field label="Sisa ED minimal saat diterima (bln)">{num('min_shelf_months', 0, 60)}</Field></div>
      <div className="sf-form-l"><Field label={<><Snowflake size={13} /> Suhu min (°C)</>}><input type="number" step="0.5" value={f.cold_range[0]} onChange={e => set('cold_range', [Number(e.target.value), f.cold_range[1]])} /></Field>
        <Field label="Suhu maks (°C)"><input type="number" step="0.5" value={f.cold_range[1]} onChange={e => set('cold_range', [f.cold_range[0], Number(e.target.value)])} /></Field></div></section>
    <section className="sf-card"><h4><ClipboardCheck size={15} /> Penerimaan & persetujuan</h4>
      <div className="sf-form-l"><Field label="Toleransi jumlah (%)">{num('qty_tol_pct', 0, 50, 0.5)}</Field><Field label="Toleransi harga (%)">{num('price_tol_pct', 0, 50, 0.5)}</Field><Field label="Toleransi total faktur (Rp)">{num('total_tol', 0, 1000000)}</Field>
        <Field label="Batas penyesuaian stok tanpa persetujuan (Rp)" hint="Di atas nilai ini perlu hak Persetujuan Pengadaan.">{num('adjust_limit', 0, 10000000000, 100000)}</Field>
        <Field label="Kuorum suara KFT" hint="Suara minimal sebelum keputusan formularium dapat ditandatangani.">{num('fm_quorum', 1, 15)}</Field></div></section>
    <section className="sf-card"><h4><Gauge size={15} /> Target waktu tunggu & perencanaan</h4>
      <div className="sf-form-l"><Field label="Obat jadi (menit)"><input type="number" min={1} max={240} value={f.tat.ready} onChange={e => set('tat', { ...f.tat, ready: Number(e.target.value) })} /></Field>
        <Field label="Racikan (menit)"><input type="number" min={1} max={480} value={f.tat.compound} onChange={e => set('tat', { ...f.tat, compound: Number(e.target.value) })} /></Field>
        <Field label="Jendela konsumsi ROP (hari)">{num('window_days', 14, 365)}</Field><Field label="Periode tinjau (hari)">{num('review_days', 1, 60)}</Field>
        <Field label="Lead time bawaan (hari)">{num('default_lead_days', 1, 120)}</Field><Field label="Simpangan lead time (hari)">{num('default_lead_sd', 0, 60)}</Field></div></section>
    <section className="sf-card"><h4><ShieldCheck size={15} /> Keselamatan pemberian & sitostatika</h4>
      <div className="sf-form-l"><Field label="Pindai tempat tidur (BCMA)" hint="Opsional = tersedia, tidak wajib. Wajib = pemberian obat harus dipindai atau perawat mengisi alasan."><select value={f.bcma || 'optional'} onChange={e => set('bcma', e.target.value)}><option value="optional">Opsional</option><option value="required">Wajib (atau beralasan)</option></select></Field>
        <Field label="Ruang racik sitostatika (USP &lt;797&gt;)" hint="Menentukan batas BUD usulan di lembar kerja sitostatika. ASUMSI — sahkan Kepala Instalasi."><select value={f.bud_facility || 'cat1'} onChange={e => set('bud_facility', e.target.value)}><option value="cat1">Kategori 1 — BSC di area tidak terpisah (12 jam / 24 jam)</option><option value="cat2">Kategori 2 — ruang bersih aseptik (4 hari / 10 hari)</option></select></Field>
        <Field label="Toleransi harga PO di atas e-Katalog (%)">{num('ekat_tol_pct', 0, 100, 0.5)}</Field></div></section>
    <DepoRules />
    <section className="sf-card"><h4><MapPin size={15} /> Depo cadangan per jenis kunjungan</h4>
      <p className="muted">Dipakai bila tidak ada aturan depo yang cocok; hasilnya menjadi pilihan awal di dialog Serahkan, dan apoteker tetap dapat memilih depo lain.</p>
      <div className="sf-form-l">{CLASSES.map(([k, l]) => <Field key={k} label={l}><select value={f.routing[k] || ''} onChange={e => set('routing', { ...f.routing, [k]: e.target.value })}><option value="">— pilih manual —</option>{depos.map(l2 => <option key={l2.id} value={l2.code}>{l2.code} · {l2.name}</option>)}</select></Field>)}</div></section>
    <div className="ax-save sf-sticky" role="region" aria-label="Simpan pengaturan"><span>{changed ? 'Ada perubahan belum disimpan' : 'Tidak ada perubahan'}</span><button className="btn primary" disabled={!changed || busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan pengaturan'}</button></div>
    <section className="sf-card"><div className="sf-tools"><h4><MapPin size={15} /> Gudang & depo</h4><button className="btn sm" onClick={() => setEdLoc({})}>Tambah lokasi</button></div>
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Kode</th><th>Nama</th><th>Jenis</th><th>Melayani</th><th>Status</th><th /></tr></thead><tbody>
        {d.locations.filter(l => l.kind !== 'TRANSIT').map(l => <tr key={l.id}><td><b>{l.code}</b></td><td>{l.name}</td><td>{l.kind}{l.kind === 'DEPO' && !l.dispense && <small className="muted"> (non-resep)</small>}</td><td>{l.serves || '–'}</td><td><Tag tone={l.is_active ? 'ok' : ''}>{l.is_active ? 'Aktif' : 'Nonaktif'}</Tag></td><td><button className="btn sm" onClick={() => setEdLoc(l)}>Ubah</button></td></tr>)}</tbody></table></div></section>
    <section className="sf-card"><h4><Activity size={15} /> Penugasan petugas ke depo/gudang</h4>
      <p className="muted">Petugas tanpa penugasan dapat bekerja di semua lokasi. Setelah ditugaskan, hanya di lokasi yang dipilih.</p>
      <div className="sf-list sf-list-sm">{d.users.map(u => <button key={u.id} className="sf-row sf-row-s" onClick={() => setUsr(u)}><span className="sf-rn"><b>{u.nama}</b><small>{u.group_kode.replace('_', ' ').toLowerCase()}</small></span>
        <span className="sf-rs">{u.location_ids.length ? d.locations.filter(l => u.location_ids.includes(l.id)).map(l => <Tag key={l.id}>{l.code}</Tag>) : <small className="muted">semua lokasi</small>}</span></button>)}</div></section>
    {edLoc && <LocModal row={edLoc} onClose={() => setEdLoc(null)} onDone={() => { setEdLoc(null); load(); reload(); }} />}
    {usr && <UserLocModal user={usr} locations={d.locations.filter(l => l.kind !== 'TRANSIT' && l.is_active)} onClose={() => setUsr(null)} onDone={() => { setUsr(null); load(); reload(); }} />}</>;
}
function LocModal({ row, onClose, onDone }) {
  const [f, setF] = useState({ code: row.code || '', name: row.name || '', kind: row.kind || 'DEPO', dispense: row.dispense ?? true, serves: row.serves || '', notes: row.notes || '', is_active: row.is_active ?? true });
  const [post, busy] = usePost();
  const sv = new Set(f.serves.split(',').filter(Boolean));
  const tog = k => { const s = new Set(sv); s.has(k) ? s.delete(k) : s.add(k); setF({ ...f, serves: [...s].join(',') }); };
  const go = async () => { const r = await post('location_save', { id: row.id, ...f }, 'Lokasi tersimpan.'); if (r) onDone(); };
  return <Modal title={row.id ? 'Ubah lokasi' : 'Tambah lokasi'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !f.code.trim() || !f.name.trim()} onClick={go}>Simpan</button></>}>
    <div className="sf-form"><div className="sf-form-l"><Field label="Kode"><input value={f.code} onChange={e => setF({ ...f, code: e.target.value.toUpperCase() })} maxLength={20} /></Field>
      <Field label="Jenis"><select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value })}><option value="GUDANG">Gudang</option><option value="DEPO">Depo</option></select></Field></div>
      <Field label="Nama"><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} maxLength={120} /></Field>
      {f.kind === 'DEPO' && <><label className="fx-ck"><input type="checkbox" checked={f.dispense} onChange={e => setF({ ...f, dispense: e.target.checked })} /> Depo pelayanan resep (muncul di dialog Serahkan)</label>
        <div className="sf-checks" role="group" aria-label="Melayani">{[['AMB', 'Rawat jalan'], ['EMER', 'IGD'], ['IMP', 'Rawat inap'], ['CHEMO', 'Sitostatika'], ['OR', 'Kamar operasi']].map(([k, l]) => <label key={k} className="fx-ck"><input type="checkbox" checked={sv.has(k)} onChange={() => tog(k)} /> {l}</label>)}</div></>}
      <Field label="Catatan"><input value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} maxLength={300} /></Field>
      {row.id && <label className="fx-ck"><input type="checkbox" checked={f.is_active} onChange={e => setF({ ...f, is_active: e.target.checked })} /> Aktif</label>}</div></Modal>;
}
function UserLocModal({ user, locations, onClose, onDone }) {
  const [sel, setSel] = useState(new Set(user.location_ids));
  const [post, busy] = usePost();
  const tog = id => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const go = async () => { const r = await post('user_locations', { user_id: user.id, location_ids: [...sel] }, 'Penugasan tersimpan.'); if (r) onDone(); };
  return <Modal title={`Penugasan · ${user.nama}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={go}>Simpan</button></>}>
    <p className="muted">Kosongkan semua pilihan agar petugas dapat bekerja di semua lokasi.</p>
    <div className="sf-checks" role="group" aria-label="Lokasi">{locations.map(l => <label key={l.id} className="fx-ck"><input type="checkbox" checked={sel.has(l.id)} onChange={() => tog(l.id)} /> {l.code} · {l.name}</label>)}</div></Modal>;
}
