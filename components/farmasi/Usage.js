'use client';
import { useEffect, useState } from 'react';
import { ClipboardList, Info, Search, Undo2 } from 'lucide-react';
import { Modal } from '../ui';
import { Empty, Field, ItemPicker, LocSelect, Skel, Tag, dmy, nf, today, useInv, useInvCtx, usePost } from './Common';

/* Pemakaian BMHP/obat di ruangan & kamar operasi (v0.107.0): mengurangi stok depo (sesuai mode stok) dan menjadi umpan konsumsi ROP.
   BMHP yang sudah ditagihkan per pasien lewat Kasir terbaca otomatis dan tidak perlu dicatat lagi di sini. */
export default function Usage() {
  const { boot, perm } = useInvCtx();
  const [loc, setLoc] = useState('');
  const [term, setTerm] = useState('');
  const [qd, setQd] = useState('');
  const [days, setDays] = useState('30');
  const [add, setAdd] = useState(false);
  const [void_, setVoid] = useState(null);
  useEffect(() => { const t = setTimeout(() => setQd(term.trim()), 300); return () => clearTimeout(t); }, [term]);
  const { d, load, loading } = useInv('usage_list', { loc, q: qd, days });
  const off = boot?.settings?.mode === 'off';
  return <div className="sf-pane">
    <p className="sf-co nc-callout info"><Info size={15} /> Catat BMHP/obat yang <b>dipakai di ruangan atau kamar operasi</b> tanpa tagihan per pasien (stok ruangan, habis pakai). Jumlahnya masuk perhitungan titik pemesanan ulang (ROP){off ? '; stok belum dipotong karena mode stok belum dipakai' : ' dan memotong stok batch (FEFO) di lokasi yang dipilih'}.
      BMHP yang ditagihkan lewat Kasir sudah terbaca otomatis.</p>
    <div className="sf-tools"><LocSelect all value={loc} onChange={setLoc} /><div className="field kp-search sf-grow"><Search size={16} aria-hidden="true" /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari item atau unit pemakai…" aria-label="Cari pemakaian" /></div>
      <select value={days} onChange={e => setDays(e.target.value)} aria-label="Periode"><option value="7">7 hari</option><option value="30">30 hari</option><option value="90">90 hari</option></select>
      {perm.stok.write && <button className="btn primary" onClick={() => setAdd(true)}>Catat pemakaian</button>}</div>
    {loading && !d ? <Skel n={4} /> : !d?.rows.length ? <Empty I={ClipboardList} title="Belum ada pemakaian tercatat">Klik "Catat pemakaian" untuk menambah.</Empty> :
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Tanggal</th><th>Item</th><th>Jumlah</th><th>Unit pemakai</th><th>Lokasi</th><th>Petugas</th><th /></tr></thead><tbody>
        {d.rows.map(r => <tr key={r.id} className={r.voided ? 'sf-void' : ''}><td>{dmy(r.day)}</td><td><b>{r.name}</b><br /><small className="muted">{r.code}{r.kind === 'BMHP' ? ' · BMHP' : ''}</small></td><td>{nf(r.qty)} {r.unit}</td>
          <td>{r.unit_name}{r.note && <><br /><small className="muted">{r.note}</small></>}</td><td>{r.loc_code}<br /><small className="muted">{r.stock_taken ? 'stok dipotong' : 'tanpa potong stok'}</small></td><td>{r.actor_name || '–'}</td>
          <td>{r.voided ? <Tag tone="bad">batal</Tag> : perm.stok.write && <button className="btn sm" onClick={() => setVoid(r)} aria-label={`Batalkan pemakaian ${r.name}`}><Undo2 size={13} /> Batal</button>}</td></tr>)}</tbody></table></div>}
    {add && <AddModal onClose={() => setAdd(false)} onDone={() => { setAdd(false); load(); }} />}
    {void_ && <VoidModal row={void_} onClose={() => setVoid(null)} onDone={() => { setVoid(null); load(); }} />}
  </div>;
}
function AddModal({ onClose, onDone }) {
  const { boot } = useInvCtx();
  const [f, setF] = useState({ location_id: '', item: null, qty: '', unit_name: '', day: today(), note: '' });
  const [post, busy] = usePost();
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const go = async () => { const r = await post('usage_record', { location_id: f.location_id, item_id: f.item.item_id, qty: f.qty, unit_name: f.unit_name, day: f.day, note: f.note }, r2 => (r2.stock_taken ? 'Pemakaian tercatat dan stok dipotong.' : 'Pemakaian tercatat.')); if (r) onDone(); };
  const ok = f.location_id && f.item && Number(f.qty) > 0 && f.unit_name.trim();
  return <Modal title="Catat pemakaian" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !ok} onClick={go}>Simpan</button></>}>
    <div className="sf-form"><Field label="Diambil dari lokasi *"><LocSelect value={f.location_id} onChange={v => set('location_id', v)} /></Field>
      {f.item ? <div className="sf-picked"><b>{f.item.name}</b><small className="muted"> {f.item.code} · {f.item.unit}</small> <button className="btn sm" onClick={() => set('item', null)}>Ganti</button></div> : <Field label="Item *"><ItemPicker onPick={it => set('item', it)} autoFocus /></Field>}
      <div className="sf-form-l"><Field label={`Jumlah${f.item?.unit ? ` (${f.item.unit})` : ''} *`}><input inputMode="decimal" value={f.qty} onChange={e => set('qty', e.target.value)} /></Field>
        <Field label="Tanggal pemakaian"><input type="date" max={today()} value={f.day} onChange={e => set('day', e.target.value)} /></Field></div>
      <Field label="Unit / ruangan pemakai *"><input value={f.unit_name} maxLength={80} onChange={e => set('unit_name', e.target.value)} placeholder="mis. IBS kamar 3, ICU, Bangsal Melati" /></Field>
      <Field label="Catatan"><input value={f.note} maxLength={300} onChange={e => set('note', e.target.value)} /></Field>
      {boot?.settings?.mode === 'strict' && <small className="muted">Mode ketat: pencatatan ditolak bila stok layak pakai di lokasi tidak cukup.</small>}</div></Modal>;
}
function VoidModal({ row, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [post, busy] = usePost();
  const go = async () => { const r = await post('usage_void', { id: row.id, reason }, 'Pemakaian dibatalkan.'); if (r) onDone(); };
  return <Modal title="Batalkan pemakaian" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Kembali</button><button className="btn danger" disabled={busy || reason.trim().length < 5} onClick={go}>Batalkan</button></>}>
    <p><b>{row.name}</b> · {nf(row.qty)} {row.unit} · {row.unit_name}</p>{row.stock_taken && <p className="muted">Stok batch yang dipotong akan dikembalikan ke lokasi semula.</p>}
    <Field label="Alasan pembatalan *"><textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} /></Field></Modal>;
}
