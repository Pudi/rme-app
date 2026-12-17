'use client';
import { useEffect, useState } from 'react';
import { AlertTriangle, Check, FilePlus2, Scissors, ShoppingCart, Star, Truck, X } from 'lucide-react';
import { Modal } from '../ui';
import { comparePrice } from '@/lib/inv-ekat-calc';
import { api } from '@/lib/client';
import { Empty, Field, ItemPicker, Kpi, Seg, Skel, Tag, dmy, dmyHm, nf, rp, today, useInv, useInvCtx, usePost } from './Common';

/* Pengadaan (blueprint 1.4–1.5): titik pesan ulang dinamis (safety stock = Z·√(LT·σd² + d²·σLT²), tingkat layanan menurut VEN×ABC) →
   PR otomatis (dihitung di server) → persetujuan Kepala Instalasi (pembuat ≠ penyetuju) → PO per pemasok terbaik (skor 0–100) → penerimaan. */
const PR_TONE = { DRAFT: 'warn', APPROVED: 'ok', REJECTED: 'bad', CONVERTED: 'info' };
const PO_TONE = { DRAFT: 'warn', APPROVED: 'ok', SENT: 'info', PARTIAL: 'warn', CLOSED: '', CANCELLED: 'bad' };
const PO_L = { DRAFT: 'Draf', APPROVED: 'Disetujui', SENT: 'Terkirim', PARTIAL: 'Sebagian', CLOSED: 'Selesai', CANCELLED: 'Batal' };
const PR_L = { DRAFT: 'Menunggu persetujuan', APPROVED: 'Disetujui', REJECTED: 'Ditolak', CONVERTED: 'Sudah jadi PO' };

export default function Procurement() {
  const { perm } = useInvCtx();
  const [sub, setSub] = useState('rop');
  return <div className="sf-pane">
    <Seg value={sub} onChange={setSub} label="Pengadaan" items={[['rop', 'ROP & PR'], ['po', 'Purchase Order'], ['sup', 'Pemasok & skor']]} />
    {!perm.pengadaan.write && <p className="sf-co nc-callout info">Anda dapat melihat pengadaan. Membuat PR/PO memerlukan hak Pengadaan; persetujuan memerlukan hak Persetujuan PR/PO.</p>}
    {sub === 'rop' && <Rop />}{sub === 'po' && <Pos />}{sub === 'sup' && <Suppliers />}
  </div>;
}

function Rop() {
  const { perm } = useInvCtx();
  const [only, setOnly] = useState('trigger');
  const rop = useInv('reorder', { only });
  const prs = useInv('prs', {});
  const [post, busy] = usePost();
  const [open, setOpen] = useState(null);
  const d = rop.d;
  return <>
    <section className="um-kpi sf-kpi sf-kpi3"><Kpi i={0} I={AlertTriangle} tone="bad" value={d ? nf(d.triggered, 0) : '…'} label="Di bawah titik pesan ulang" sub={`jendela konsumsi ${d?.window_days || '…'} hari`} on={only === 'trigger'} onClick={() => setOnly('trigger')} />
      <Kpi i={1} I={ShoppingCart} tone="all" value={d ? nf(d.total_items, 0) : '…'} label="Item dipantau" sub="obat & BMHP aktif" on={only === 'used'} onClick={() => setOnly('used')} />
      <Kpi i={2} I={FilePlus2} tone="warn" value={prs.d ? nf(prs.d.rows.filter(p => p.status === 'DRAFT').length, 0) : '…'} label="PR menunggu persetujuan" sub="" /></section>
    <div className="sf-tools"><Seg value={only} onChange={setOnly} label="Cakupan" items={[['trigger', 'Perlu dipesan'], ['used', 'Ada konsumsi'], ['all', 'Semua']]} />
      {perm.pengadaan.write && <button className="btn primary" disabled={busy} onClick={async () => { const r = await post('pr_rop', {}, x => `PR ${x.number} dibuat dari perhitungan ROP.`); if (r) { prs.load(true); setOpen(r.id); } }}><FilePlus2 size={15} /> Buat PR dari ROP</button>}</div>
    {rop.loading && !d ? <Skel n={4} /> : !d?.rows.length ? <Empty I={Check} title="Tidak ada item di bawah ROP">Konsumsi dihitung dari resep yang diserahkan dalam {d?.window_days || 90} hari terakhir. Item tanpa riwayat penyerahan tidak dipesan otomatis.</Empty> :
      <div className="tbl-wrap"><table className="tbl compact sf-rop"><thead><tr><th>Item</th><th>VEN·ABC</th><th className="r">Rata² /hari</th><th className="r">σ</th><th className="r">LT</th><th className="r">Safety</th><th className="r">ROP</th><th className="r">Saldo</th><th className="r">Sedang dipesan</th><th className="r">Saran</th></tr></thead>
        <tbody>{d.rows.map(r => <tr key={r.item_id} className={r.trigger ? 'crit' : ''}><td><b>{r.name}</b><small className="muted"> {r.code}</small>{r.in_pr && <Tag tone="info">sudah di PR</Tag>}</td><td>{r.ven}·{r.abc}<small className="muted"> {Math.round(r.service * 1000) / 10}%</small></td>
          <td className="r">{nf(r.d_avg)}</td><td className="r">{nf(r.sigma_d)}</td><td className="r">{nf(r.lt_avg, 1)} h</td><td className="r">{nf(r.safety)}</td><td className="r"><b>{nf(r.rop)}</b></td><td className="r">{nf(r.on_hand)}<small className="muted"> ({r.days_cover == null ? '–' : `${nf(r.days_cover, 0)} h`})</small></td><td className="r">{nf(r.on_order)}</td><td className="r"><b>{r.suggest ? `${nf(r.suggest, 0)} ${r.unit}` : '–'}</b></td></tr>)}</tbody></table></div>}
    <h4 className="sf-h">Permintaan pembelian (PR)</h4>
    {prs.loading && !prs.d ? <Skel n={2} /> : !prs.d?.rows.length ? <p className="muted">Belum ada PR.</p> : <div className="sf-list">{prs.d.rows.map(p => <button key={p.id} className="sf-row sf-row-r" onClick={() => setOpen(p.id)}>
      <span className="sf-rn"><b>{p.number}</b><small>{p.source === 'ROP' ? 'Otomatis (ROP)' : 'Manual'} · {p.lines} item · {p.created_by_name} {dmyHm(p.created_at)}</small></span><span className="sf-rq"><Tag tone={PR_TONE[p.status]}>{PR_L[p.status]}</Tag></span><span className="sf-re" /><span className="sf-rs"><small className="muted">{p.decided_by_name ? `oleh ${p.decided_by_name}` : ''}</small></span></button>)}</div>}
    {open && <PrModal id={open} onClose={() => setOpen(null)} onChanged={() => { prs.load(true); rop.load(true); }} />}
  </>;
}

function PrModal({ id, onClose, onChanged }) {
  const { perm } = useInvCtx();
  const { d, load } = useInv('pr', { id });
  const sc = useInv('scores', {});
  const [post, busy] = usePost();
  const [note, setNote] = useState('');
  if (!d) return <Modal title="PR" onClose={onClose}><Skel n={3} /></Modal>;
  const { pr, lines } = d;
  const act = async (a, b, ok) => { const r = await post(a, b, ok); if (r) { load(true); onChanged(); } return r; };
  const edit = pr.status === 'DRAFT' || pr.status === 'APPROVED';
  return <Modal wide title={<span className="sf-mt">{pr.number} <Tag tone={PR_TONE[pr.status]}>{PR_L[pr.status]}</Tag><small>{pr.source === 'ROP' ? 'Otomatis dari ROP' : 'Manual'} · {pr.created_by_name} {dmyHm(pr.created_at)}</small></span>} onClose={onClose}
    footer={<>{pr.status === 'DRAFT' && perm.approve.write && <><button className="btn danger" disabled={busy || note.trim().length < 5} onClick={() => act('pr_decide', { id: pr.id, decision: 'REJECT', note }, 'PR ditolak.')}>Tolak</button><button className="btn primary" disabled={busy} onClick={() => act('pr_decide', { id: pr.id, decision: 'APPROVE', note }, 'PR disetujui.')}>Setujui</button></>}
      {pr.status === 'APPROVED' && perm.pengadaan.write && <button className="btn primary" disabled={busy} onClick={() => act('pr_convert', { id: pr.id }, r => `${r.po.length} PO draf dibuat (per pemasok).`)}><ShoppingCart size={15} /> Jadikan PO per pemasok</button>}</>}>
    {pr.note && <p className="muted">{pr.note}</p>}
    {pr.decision_note && <p className="sf-co nc-callout info">Keputusan {pr.decided_by_name}: {pr.decision_note}</p>}
    <div className="sf-list sf-list-sm">{lines.map(l => <div key={l.id} className="sf-brow"><span className="sf-rn"><b>{l.name}</b><small>{l.code}{l.calc ? ` · ROP ${nf(l.calc.rop)} · safety ${nf(l.calc.safety)} · saldo ${nf(l.calc.on_hand)} · ${l.calc.ven}·${l.calc.abc}` : ''}</small></span>
      <span className="sf-rq"><b>{nf(l.qty, 0)}</b><small>{l.unit}</small></span>
      <span className="sf-rs sf-rs-w">{edit && perm.pengadaan.write ? <select aria-label={`Pemasok ${l.name}`} value={l.supplier_id || ''} onChange={e => act('pr_supplier', { line_id: l.id, supplier_id: e.target.value || null }, 'Pemasok diperbarui.')}>
        <option value="">— pilih pemasok —</option>{sc.d?.rows.map(s => <option key={s.supplier_id} value={s.supplier_id}>#{s.rank} {s.name} · skor {Math.round(s.score)}</option>)}</select> : <small>{l.supplier_name || 'belum dipilih'}</small>}
        {edit && perm.pengadaan.write && <button className="btn sm" title="Bagi pesanan ke beberapa pemasok teratas" disabled={busy} onClick={() => act('pr_split', { line_id: l.id }, r => `Pesanan dibagi ke ${r.parts} pemasok.`)}><Scissors size={13} /></button>}</span></div>)}</div>
    {pr.status === 'DRAFT' && perm.approve.write && <Field label="Catatan keputusan (wajib bila menolak)"><input value={note} onChange={e => setNote(e.target.value)} /></Field>}
  </Modal>;
}

function Pos() {
  const { perm } = useInvCtx();
  const [st, setSt] = useState('');
  const { d, load, loading } = useInv('pos', { status: st });
  const [open, setOpen] = useState(null);
  const [mk, setMk] = useState(false);
  return <>
    <div className="sf-tools"><Seg value={st} onChange={setSt} label="Status PO" items={[['', 'Semua'], ['DRAFT', 'Draf'], ['APPROVED', 'Disetujui'], ['SENT', 'Terkirim'], ['PARTIAL', 'Sebagian'], ['CLOSED', 'Selesai']]} />{perm.pengadaan.write && <button className="btn primary" onClick={() => setMk(true)}><FilePlus2 size={15} /> PO baru</button>}</div>
    {loading && !d ? <Skel n={3} /> : !d?.rows.length ? <Empty I={Truck} title="Belum ada PO">PO dibuat dari PR yang disetujui atau manual.</Empty> :
      <div className="sf-list">{d.rows.map(p => <button key={p.id} className="sf-row sf-row-r" onClick={() => setOpen(p.id)}>
        <span className="sf-rn"><b>{p.number}</b><small>{p.supplier_name} · {p.lines} item · janji {dmy(p.promised_date)}{p.pr_number ? ` · dari ${p.pr_number}` : ''}</small></span><span className="sf-rq"><b>{rp(p.total)}</b></span>
        <span className="sf-re"><small>{Math.round(p.received_pct * 100)}% diterima</small></span><span className="sf-rs"><Tag tone={PO_TONE[p.status]}>{PO_L[p.status]}</Tag></span></button>)}</div>}
    {open && <PoModal id={open} onClose={() => setOpen(null)} onChanged={() => load(true)} />}
    {mk && <PoForm onClose={() => setMk(false)} onDone={id => { setMk(false); load(true); setOpen(id); }} />}
  </>;
}
/* Pembanding harga PO terhadap harga acuan e-Katalog (informasi saja; tidak memblokir) */
export function EkatBadge({ e }) {
  if (!e) return <span className="muted">–</span>;
  const p = e.diff_pct == null ? '' : `${e.diff_pct > 0 ? '+' : ''}${String(e.diff_pct).replace('.', ',')}%`;
  if (e.level === 'above') return <Tag tone="warn" title={`Acuan ${rp(e.ref_price)}${e.supplier ? ` (${e.supplier})` : ''}`}>{p} di atas acuan</Tag>;
  if (e.level === 'below' || e.level === 'ok') return <Tag tone="ok" title={`Acuan ${rp(e.ref_price)}${e.supplier ? ` (${e.supplier})` : ''}`}>{e.level === 'ok' ? 'sesuai acuan' : `${p} di bawah acuan`}</Tag>;
  if (e.level === 'stale') return <Tag title={`Acuan kedaluwarsa ${rp(e.ref_price)}`}>acuan kedaluwarsa</Tag>;
  if (e.level === 'noprice') return <Tag title={`Kode ${e.code} belum punya harga di e-Katalog terimpor`}>belum ada harga acuan</Tag>;
  return <span className="muted" title="Isi kode e-Katalog di atribut obat (Formularium)">tanpa kode</span>;
}
function PoModal({ id, onClose, onChanged }) {
  const { perm } = useInvCtx();
  const { d, load } = useInv('po', { id });
  const [post, busy] = usePost();
  const [note, setNote] = useState('');
  if (!d) return <Modal title="PO" onClose={onClose}><Skel n={3} /></Modal>;
  const { po, lines } = d;
  const act = async (a, ok) => { const r = await post('po_act', { id: po.id, act: a, note }, ok); if (r) { load(true); onChanged(); setNote(''); } };
  const total = lines.reduce((n, l) => n + l.qty * l.unit_price * (1 - l.discount_pct / 100), 0);
  return <Modal wide title={<span className="sf-mt">{po.number} <Tag tone={PO_TONE[po.status]}>{PO_L[po.status]}</Tag><small>{po.supplier_name} · {dmy(po.order_date)} → janji {dmy(po.promised_date)}</small></span>} onClose={onClose}
    footer={<>{['DRAFT', 'APPROVED', 'SENT'].includes(po.status) && perm.pengadaan.write && <button className="btn danger" disabled={busy || note.trim().length < 5} onClick={() => act('cancel', 'PO dibatalkan.')}>Batalkan</button>}
      {['PARTIAL', 'SENT', 'APPROVED'].includes(po.status) && perm.pengadaan.write && <button className="btn" disabled={busy || note.trim().length < 5} onClick={() => act('close', 'PO ditutup.')}>Tutup (sisa tidak dikirim)</button>}
      {po.status === 'DRAFT' && perm.approve.write && <button className="btn primary" disabled={busy} onClick={() => act('approve', 'PO disetujui.')}><Check size={15} /> Setujui</button>}
      {po.status === 'APPROVED' && perm.pengadaan.write && <button className="btn primary" disabled={busy} onClick={() => act('send', 'PO ditandai terkirim ke pemasok.')}><Truck size={15} /> Tandai terkirim</button>}</>}>
    <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Item</th><th className="r">Jumlah</th><th className="r">Harga</th><th className="r">Disk.</th><th className="r">Diterima</th><th>e-Katalog</th></tr></thead>
      <tbody>{lines.map(l => <tr key={l.id}><td>{l.name}<small className="muted"> {l.code}</small></td><td className="r">{nf(l.qty, 0)} {l.unit}</td><td className="r">{rp(l.unit_price)}</td><td className="r">{l.discount_pct}%</td><td className="r">{nf(l.qty_received, 0)}</td><td><EkatBadge e={l.ekat} /></td></tr>)}</tbody>
      <tfoot><tr><td colSpan="2"><b>Total</b></td><td className="r" colSpan="4"><b>{rp(total)}</b></td></tr></tfoot></table></div>
    {po.cancel_reason && <p className="muted">Catatan: {po.cancel_reason}</p>}
    {['DRAFT', 'APPROVED', 'SENT', 'PARTIAL'].includes(po.status) && <Field label="Catatan (wajib untuk batal/tutup)"><input value={note} onChange={e => setNote(e.target.value)} /></Field>}
    {po.status === 'DRAFT' && <p className="muted small">Harga beli awal diambil dari faktur terakhir pemasok; ubah di “PO baru” bila perlu. Persetujuan harus oleh orang lain selain pembuat.</p>}
  </Modal>;
}
function PoForm({ onClose, onDone }) {
  const sup = useInv('suppliers', {});
  const [h, setH] = useState({ supplier_id: '', promised_date: '', note: '' });
  const [lines, setLines] = useState([]);
  const [post, busy] = usePost();
  const { boot } = useInvCtx();
  const [refs, setRefs] = useState({});
  const idKey = lines.map(l => l.item.item_id).join(',');
  useEffect(() => { if (!idKey) return; api(`/api/inv?view=ekat_items&ids=${idKey}`, 'GET', undefined, { background: true }).then(r => setRefs(r.rows || {})).catch(() => {}); }, [idKey]);
  const ok = h.supplier_id && lines.length && lines.every(l => Number(l.qty) > 0);
  return <Modal wide title="Purchase Order baru" onClose={onClose} footer={<button className="btn primary" disabled={busy || !ok} onClick={async () => { const r = await post('po_save', { ...h, lines: lines.map(l => ({ item_id: l.item.item_id, qty: l.qty, unit_price: l.unit_price || 0, discount_pct: l.discount_pct || 0 })) }, x => `PO ${x.number} dibuat (draf).`); if (r) onDone(r.id); }}>Simpan draf PO</button>}>
    <div className="sf-form"><Field label="Pemasok *"><select value={h.supplier_id} onChange={e => setH(x => ({ ...x, supplier_id: e.target.value }))}><option value="">— pilih —</option>{sup.d?.rows.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <Field label="Janji kirim"><input type="date" value={h.promised_date} onChange={e => setH(x => ({ ...x, promised_date: e.target.value }))} /></Field><Field label="Catatan"><input value={h.note} onChange={e => setH(x => ({ ...x, note: e.target.value }))} /></Field></div>
    <ItemPicker onPick={it => setLines(ls => (ls.some(l => l.item.item_id === it.item_id) ? ls : [...ls, { item: it, qty: '', unit_price: '', discount_pct: '0' }]))} />
    {lines.map((l, i) => <div key={l.item.item_id} className="sf-brow"><span className="sf-rn"><b>{l.item.name}</b><small>{l.item.code} · {l.item.unit}</small></span>
      {[['qty', 'Jumlah'], ['unit_price', 'Harga (Rp)'], ['discount_pct', 'Diskon %']].map(([k, lb]) => <label key={k} className="sf-rc"><small>{lb}</small><input inputMode="decimal" value={l[k]} onChange={e => setLines(ls => ls.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} /></label>)}
      {refs[l.item.item_id] && (() => { const r = refs[l.item.item_id], price = Number(l.unit_price) * (1 - (Number(l.discount_pct) || 0) / 100), c = r.ref_price != null ? comparePrice(l.unit_price === '' ? null : price, { price: r.ref_price, supplier: r.supplier, state: r.state }, boot?.settings?.ekat_tol_pct || 0) : r;
        return <span className="sf-rc"><small>e-Katalog</small>{c.level === 'ref' ? <Tag title={r.supplier || ''}>acuan {rp(c.ref_price)}</Tag> : <EkatBadge e={{ ...r, ...c }} />}</span>; })()}
      <button className="btn sm" onClick={() => setLines(ls => ls.filter((_, j) => j !== i))} aria-label="Hapus"><X size={13} /></button></div>)}</Modal>;
}

function Suppliers() {
  const { perm } = useInvCtx();
  const { d, load, loading } = useInv('scores', {});
  const [edit, setEdit] = useState(null);
  const { d: all, load: loadAll } = useInv('suppliers', { all: 1 });
  const PARTS = [['lead', 'Ketepatan'], ['fill', 'Pemenuhan'], ['quality', 'Mutu & ED'], ['price', 'Harga & termin'], ['legal', 'Legalitas']];
  return <>
    <div className="sf-tools"><span className="muted">Skor 0–100 = ketepatan kirim 30% · pemenuhan 25% · mutu/ED/penolakan/suhu 20% · harga & termin 15% · legalitas (izin PBF, CDOB, faktur pajak) 10% — bobot di Mutu › Pengaturan. Nilai 50 = belum ada riwayat.</span>
      {perm.pengadaan.write && <button className="btn primary" onClick={() => setEdit({})}><FilePlus2 size={15} /> Pemasok baru</button>}</div>
    {loading && !d ? <Skel n={3} /> : !d?.rows.length ? <Empty I={Star} title="Belum ada pemasok">Tambahkan PBF beserta izin & sertifikat CDOB.</Empty> :
      <div className="sf-list">{d.rows.map(s => <div key={s.supplier_id} className="sf-row sf-row-s"><span className="sf-rn"><b>#{s.rank} {s.name}</b><small>{s.code} · lead {s.lead_days} h · termin {s.pay_term_days} h · {s.n_deliveries} pengiriman/th</small>
        <span className="sf-fl">{!s.license_valid && <Tag tone="bad">izin PBF kedaluwarsa</Tag>}{!s.cdob_valid && <Tag tone="bad">CDOB kedaluwarsa</Tag>}{s.thin && <Tag>data kurang</Tag>}</span></span>
        <span className="sf-rq"><b className={s.score >= 75 ? 'ok-txt' : s.score < 50 ? 'bad-txt' : ''}>{Math.round(s.score)}</b><small>skor</small></span>
        <span className="sf-re sf-bars">{PARTS.map(([k, l]) => <span key={k} title={`${l}: ${Math.round(s.parts[k])}`} className="sf-bar"><i style={{ width: `${s.parts[k]}%` }} /><small>{l}</small></span>)}</span>
        <span className="sf-rs">{perm.pengadaan.write && <button className="btn sm" onClick={() => setEdit(all?.rows.find(x => x.id === s.supplier_id) || {})}>Ubah</button>}</span></div>)}</div>}
    {edit && <SupModal s={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(true); loadAll(true); }} />}
  </>;
}
function SupModal({ s, onClose, onDone }) {
  const [f, setF] = useState({ id: s.id, code: s.code || '', name: s.name || '', pbf_license: s.pbf_license || '', license_exp: s.license_exp || '', cdob_no: s.cdob_no || '', cdob_exp: s.cdob_exp || '', npwp: s.npwp || '', address: s.address || '', phone: s.phone || '', contact: s.contact || '', pay_term_days: s.pay_term_days ?? 30, lead_days: s.lead_days ?? 7, is_active: s.is_active !== false });
  const [post, busy] = usePost();
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  return <Modal wide title={s.id ? `Ubah pemasok · ${s.name}` : 'Pemasok baru'} onClose={onClose} footer={<button className="btn primary" disabled={busy || !f.name.trim()} onClick={async () => { if (await post('supplier_save', f, 'Pemasok disimpan.')) onDone(); }}>Simpan</button>}>
    <div className="sf-form"><Field label="Nama PBF *"><input value={f.name} onChange={e => set('name', e.target.value)} /></Field><Field label="Kode" hint="Kosong = otomatis"><input value={f.code} onChange={e => set('code', e.target.value)} /></Field>
      <Field label="No. izin PBF (SIPNBF)"><input value={f.pbf_license} onChange={e => set('pbf_license', e.target.value)} /></Field><Field label="Izin berlaku s.d."><input type="date" value={f.license_exp} onChange={e => set('license_exp', e.target.value)} /></Field>
      <Field label="No. sertifikat CDOB"><input value={f.cdob_no} onChange={e => set('cdob_no', e.target.value)} /></Field><Field label="CDOB berlaku s.d."><input type="date" value={f.cdob_exp} onChange={e => set('cdob_exp', e.target.value)} /></Field>
      <Field label="NPWP"><input value={f.npwp} onChange={e => set('npwp', e.target.value)} /></Field><Field label="Kontak"><input value={f.contact} onChange={e => set('contact', e.target.value)} /></Field>
      <Field label="Telepon"><input value={f.phone} onChange={e => set('phone', e.target.value)} /></Field><Field label="Alamat"><input value={f.address} onChange={e => set('address', e.target.value)} /></Field>
      <Field label="Lead time (hari)"><input inputMode="numeric" value={f.lead_days} onChange={e => set('lead_days', e.target.value)} /></Field><Field label="Termin bayar (hari)"><input inputMode="numeric" value={f.pay_term_days} onChange={e => set('pay_term_days', e.target.value)} /></Field>
      <label className="fx-ck"><input type="checkbox" checked={f.is_active} onChange={e => set('is_active', e.target.checked)} /><span><b>Aktif</b></span></label></div></Modal>;
}
