'use client';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, PackageCheck, ShieldAlert, Snowflake, Trash2 } from 'lucide-react';
import { Modal } from '../ui';
import { api } from '@/lib/client';
import { INV_DEFAULTS, evaluateReceiptLine, threeWayMatch, lineTotal } from '@/lib/inv-calc';
import { Empty, Field, ItemPicker, Kpi, LocSelect, Seg, Skel, Tag, dmy, dmyHm, edTxt, nf, rp, today, useInv, useInvCtx, usePost } from './Common';

/* Penerimaan barang gudang: three-way matching (PO · faktur · fisik), batch & ED wajib, rantai dingin, selisih/ED pendek/kemasan rusak → KARANTINA.
   Karantina dilepas/ditolak oleh pemegang hak Mutu yang BUKAN penerima barang (pemisahan tugas). */
export default function Receiving() {
  const { boot, perm } = useInvCtx();
  const [sub, setSub] = useState(perm.gudang.write ? 'terima' : 'riwayat');
  const n = boot?.counts?.quarantine || 0;
  return <div className="sf-pane">
    <Seg value={sub} onChange={setSub} label="Penerimaan" items={[['terima', 'Terima barang'], ['riwayat', 'Riwayat penerimaan'], ['karantina', 'Karantina', n]]} />
    {sub === 'terima' && (perm.gudang.write ? <ReceiveForm onDone={() => setSub('riwayat')} /> : <Empty I={PackageCheck} title="Hanya baca">Hak penerimaan barang diberikan admin lewat Hak Akses (Gudang & Distribusi).</Empty>)}
    {sub === 'riwayat' && <History />}
    {sub === 'karantina' && <Quarantine />}
  </div>;
}

const blank = () => ({ item: null, po_line_id: null, batch_no: '', expiry: '', qty: '', qty_invoice: '', unit_price: '', discount_pct: '0', temp_c: '', pack_ok: true, bin: '' });
function ReceiveForm({ onDone }) {
  const { boot } = useInvCtx();
  const cfg = useMemo(() => ({ ...INV_DEFAULTS, ...(boot?.settings || {}) }), [boot]);
  const gud = (boot?.locations || []).find(l => l.kind === 'GUDANG');
  const [h, setH] = useState({ location_id: gud?.id || '', supplier_id: '', po_id: '', invoice_no: '', invoice_date: today(), delivery_note: '', invoice_subtotal: '', tax_invoice: true, no_po_reason: '' });
  const [lines, setLines] = useState([]);
  const [errs, setErrs] = useState({});
  const [post, busy] = usePost();
  const sup = useInv('suppliers', {});
  const pos = useInv('pos', { open: 1, supplier: h.supplier_id }, { skip: !h.supplier_id });
  const po = useInv('po', { id: h.po_id }, { skip: !h.po_id });
  useEffect(() => { if (!h.location_id && gud) setH(x => ({ ...x, location_id: gud.id })); }, [gud]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // PO dipilih → baris terisi dari sisa PO (harga & diskon PO sebagai dasar pencocokan)
    if (!po.d || po.d.po.id !== h.po_id) return;
    setLines(po.d.lines.filter(l => l.qty > l.qty_received).map(l => ({ ...blank(), item: { item_id: l.item_id, name: l.name, code: l.code, unit: l.unit, cold_chain: l.cold_chain }, po_line_id: l.id, qty: String(l.qty - l.qty_received), qty_invoice: String(l.qty - l.qty_received), unit_price: String(l.unit_price), discount_pct: String(l.discount_pct), po: l })));
    setErrs({});
  }, [po.d]); // eslint-disable-line react-hooks/exhaustive-deps
  const setL = (i, k, v) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const evals = lines.map(l => {
    const line = { batch_no: l.batch_no, expiry: l.expiry || null, qty: Number(l.qty), qty_invoice: l.qty_invoice === '' ? Number(l.qty) : Number(l.qty_invoice), unit_price: Number(l.unit_price || 0), discount_pct: Number(l.discount_pct || 0), temp_c: l.temp_c === '' ? null : Number(l.temp_c), pack_ok: l.pack_ok };
    const match = threeWayMatch(line, l.po ? { qty: l.po.qty, qty_received: l.po.qty_received, unit_price: l.po.unit_price, discount_pct: l.po.discount_pct } : null, cfg);
    return { line, ev: evaluateReceiptLine({ ...line, match }, { cold_chain: l.item?.cold_chain }, cfg), match };
  });
  const calc = lines.reduce((n, l, i) => n + (Number(l.qty) > 0 ? lineTotal({ ...evals[i].line }) : 0), 0);
  const q = evals.filter(e => e.ev.disposition === 'QUARANTINE').length;
  const submit = async () => {
    setErrs({});
    const r = await post('receive', { ...h, po_id: h.po_id || null, lines: lines.map(l => ({ item_id: l.item.item_id, po_line_id: l.po_line_id, batch_no: l.batch_no, expiry: l.expiry, qty: l.qty, qty_invoice: l.qty_invoice, unit_price: l.unit_price, discount_pct: l.discount_pct, temp_c: l.temp_c, pack_ok: l.pack_ok, bin: l.bin })) },
      x => `Penerimaan ${x.number}: ${x.released} layak pakai, ${x.quarantined} masuk karantina.`,
      e => { const m = {}; for (const p of e.data?.lines || []) m[p.index] = p.errors.map(z => z.msg).join(' '); setErrs(m); });
    if (r) { setLines([]); setH(x => ({ ...x, po_id: '', invoice_no: '', delivery_note: '', invoice_subtotal: '', no_po_reason: '' })); onDone(); }
  };
  return <div className="sf-recv">
    <section className="sf-card"><h4>1 · Dokumen penerimaan</h4>
      <div className="sf-form">
        <Field label="Lokasi penerimaan *"><LocSelect kinds={['GUDANG', 'DEPO']} value={h.location_id} onChange={v => setH(x => ({ ...x, location_id: v }))} /></Field>
        <Field label="Pemasok (PBF) *"><select value={h.supplier_id} onChange={e => { setH(x => ({ ...x, supplier_id: e.target.value, po_id: '' })); setLines([]); }}><option value="">— pilih —</option>{sup.d?.rows.map(s => <option key={s.id} value={s.id}>{s.name}{!s.license_valid || !s.cdob_valid ? ' ⚠ izin/CDOB' : ''}</option>)}</select></Field>
        <Field label="Berdasarkan PO" hint="Tanpa PO wajib alasan (mis. pembelian cito)"><select value={h.po_id} disabled={!h.supplier_id} onChange={e => { setH(x => ({ ...x, po_id: e.target.value })); if (!e.target.value) setLines([]); }}><option value="">Tanpa PO</option>{pos.d?.rows.map(p => <option key={p.id} value={p.id}>{p.number} · {Math.round(p.received_pct * 100)}% diterima</option>)}</select></Field>
        {!h.po_id && <Field label="Alasan tanpa PO *"><input value={h.no_po_reason} onChange={e => setH(x => ({ ...x, no_po_reason: e.target.value }))} /></Field>}
        <Field label="No. faktur *"><input value={h.invoice_no} onChange={e => setH(x => ({ ...x, invoice_no: e.target.value }))} /></Field>
        <Field label="Tanggal faktur"><input type="date" value={h.invoice_date} onChange={e => setH(x => ({ ...x, invoice_date: e.target.value }))} /></Field>
        <Field label="No. surat jalan"><input value={h.delivery_note} onChange={e => setH(x => ({ ...x, delivery_note: e.target.value }))} /></Field>
        <Field label="Subtotal faktur (Rp)" hint={calc ? `Hitung baris: ${rp(calc)}` : ''}><input inputMode="decimal" value={h.invoice_subtotal} onChange={e => setH(x => ({ ...x, invoice_subtotal: e.target.value }))} /></Field>
        <label className="fx-ck"><input type="checkbox" checked={h.tax_invoice} onChange={e => setH(x => ({ ...x, tax_invoice: e.target.checked }))} /><span><b>Faktur pajak diterima</b></span></label></div></section>
    <section className="sf-card"><h4>2 · Barang diterima <small className="muted">batch & ED wajib; baris bermasalah otomatis ke karantina</small></h4>
      {!h.po_id && <ItemPicker onPick={it => setLines(ls => [...ls, { ...blank(), item: it }])} placeholder="Tambah item: cari nama/kode obat atau BMHP…" />}
      {!lines.length ? <Empty I={PackageCheck} title="Belum ada barang">{h.po_id ? 'Semua baris PO ini sudah diterima.' : 'Cari item di atas, atau pilih pemasok & PO.'}</Empty> :
        <div className="sf-lines">{lines.map((l, i) => { const e = evals[i]; const reasons = [...e.ev.reasons, ...e.ev.errors.map(z => z.msg)]; return <div key={i} className={`sf-line ${e.ev.disposition === 'QUARANTINE' ? 'q' : ''} ${errs[i] || e.ev.errors.length && (l.batch_no || l.expiry) ? 'err' : ''}`}>
          <div className="sf-line-h"><b>{l.item.name}</b><small className="muted">{l.item.code} · {l.item.unit}</small>{l.item.cold_chain && <Tag tone="info"><Snowflake size={11} /> rantai dingin</Tag>}
            {!l.po_line_id && <button className="btn sm" aria-label="Hapus baris" onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}><Trash2 size={13} /></button>}</div>
          <div className="sf-form sf-form-l">
            <Field label="No. batch *"><input value={l.batch_no} onChange={ev => setL(i, 'batch_no', ev.target.value)} /></Field>
            <Field label="ED *"><input type="date" value={l.expiry} onChange={ev => setL(i, 'expiry', ev.target.value)} /></Field>
            <Field label="Fisik *"><input inputMode="decimal" value={l.qty} onChange={ev => setL(i, 'qty', ev.target.value)} /></Field>
            <Field label="Per faktur"><input inputMode="decimal" value={l.qty_invoice} onChange={ev => setL(i, 'qty_invoice', ev.target.value)} /></Field>
            <Field label="Harga/sat. (Rp)"><input inputMode="decimal" value={l.unit_price} onChange={ev => setL(i, 'unit_price', ev.target.value)} /></Field>
            <Field label="Diskon %"><input inputMode="decimal" value={l.discount_pct} onChange={ev => setL(i, 'discount_pct', ev.target.value)} /></Field>
            {l.item.cold_chain && <Field label="Suhu logger °C *"><input inputMode="decimal" value={l.temp_c} onChange={ev => setL(i, 'temp_c', ev.target.value)} /></Field>}
            <Field label="Rak / bin"><input value={l.bin} onChange={ev => setL(i, 'bin', ev.target.value)} /></Field>
            <label className="fx-ck sf-ckl"><input type="checkbox" checked={l.pack_ok} onChange={ev => setL(i, 'pack_ok', ev.target.checked)} /><span><b>Kemasan & segel utuh</b></span></label></div>
          {(reasons.length > 0 || errs[i]) && <p className={`sf-note ${e.ev.errors.length || errs[i] ? 'bad' : 'warn'}`}>{e.ev.errors.length || errs[i] ? <AlertTriangle size={13} /> : <ShieldAlert size={13} />} {errs[i] || reasons.join(' · ')}{!e.ev.errors.length && !errs[i] && ' → masuk karantina'}</p>}
          {reasons.length === 0 && l.batch_no && l.expiry && <p className="sf-note ok"><CheckCircle2 size={13} /> Cocok — layak pakai</p>}</div>; })}</div>}</section>
    <div className="sf-sticky"><span>{lines.length} baris · {q} ke karantina · hitung {rp(calc)}</span>
      <button className="btn primary" disabled={busy || !lines.length || !h.supplier_id || !h.location_id || !h.invoice_no.trim() || (!h.po_id && h.no_po_reason.trim().length < 5)} onClick={submit}><PackageCheck size={15} /> Simpan penerimaan</button></div>
  </div>;
}

function History() {
  const { d, loading } = useInv('receipts', {});
  const [open, setOpen] = useState(null);
  if (loading && !d) return <Skel n={4} />;
  if (!d?.rows.length) return <Empty I={PackageCheck} title="Belum ada penerimaan">Penerimaan yang disimpan muncul di sini.</Empty>;
  return <><div className="sf-list">{d.rows.map(r => <button key={r.id} className="sf-row sf-row-r" onClick={() => setOpen(r.id)}>
    <span className="sf-rn"><b>{r.number}</b><small>{r.supplier_name} · faktur {r.invoice_no}{r.po_number ? ` · ${r.po_number}` : ' · tanpa PO'}</small></span>
    <span className="sf-rq"><b>{r.lines}</b><small>baris</small></span><span className="sf-re"><small>{dmyHm(r.received_at)}</small><small className="muted">{r.loc_code} · {r.received_by_name}</small></span>
    <span className="sf-rs">{r.match_status === 'MATCH' ? <Tag tone="ok">cocok</Tag> : <Tag tone="warn">selisih</Tag>}{r.quarantined > 0 && <Tag tone="warn">{r.quarantined} karantina</Tag>}{r.on_time === false && <Tag tone="bad">terlambat</Tag>}</span></button>)}</div>
    {open && <ReceiptModal id={open} onClose={() => setOpen(null)} />}</>;
}
function ReceiptModal({ id, onClose }) {
  const { d } = useInv('receipt', { id });
  return <Modal wide title={d ? `Penerimaan ${d.receipt.number}` : 'Penerimaan'} onClose={onClose}>{!d ? <Skel n={3} /> : <>
    <p className="muted">{d.receipt.supplier_name} · faktur {d.receipt.invoice_no} {d.receipt.invoice_date ? `(${dmy(d.receipt.invoice_date)})` : ''} · {d.receipt.po_number ? `PO ${d.receipt.po_number}` : `tanpa PO: ${d.receipt.no_po_reason}`} · {d.receipt.loc_code}</p>
    {d.receipt.variance_note && <p className="sf-co nc-callout warn"><AlertTriangle size={15} /> {d.receipt.variance_note}</p>}
    <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Item</th><th>Batch</th><th>ED</th><th className="r">Fisik</th><th className="r">Faktur</th><th className="r">Harga</th><th>Status</th></tr></thead>
      <tbody>{d.lines.map(l => <tr key={l.id}><td>{l.name}</td><td>{l.batch_no}</td><td>{edTxt(l.expiry)}</td><td className="r">{nf(l.qty)} {l.unit}</td><td className="r">{nf(l.qty_invoice)}</td><td className="r">{rp(l.unit_price)}{l.discount_pct > 0 && <small className="muted"> −{l.discount_pct}%</small>}</td>
        <td>{l.disposition === 'RELEASED' ? <Tag tone="ok">layak</Tag> : <Tag tone="warn" title={l.reason}>karantina</Tag>}{l.reason && <small className="muted"> {l.reason}</small>}</td></tr>)}</tbody></table></div></>}</Modal>;
}

function Quarantine() {
  const { perm } = useInvCtx();
  const { d, load, loading } = useInv('quarantine', {});
  const [m, setM] = useState(null);
  const [note, setNote] = useState('');
  const [post, busy] = usePost();
  if (loading && !d) return <Skel n={3} />;
  if (!d?.rows.length) return <Empty I={ShieldAlert} title="Tidak ada stok karantina">Barang dengan selisih, ED pendek, kemasan rusak, atau suhu di luar rentang akan muncul di sini.</Empty>;
  const go = async decision => { const r = await post('quarantine_decide', { location_id: m.location_id, batch_id: m.batch_id, qty: m.qty, decision, note }, decision === 'RELEASE' ? 'Stok dilepas — layak pakai.' : 'Stok ditolak — siapkan retur ke PBF.'); if (r) { setM(null); setNote(''); load(true); } };
  return <><div className="sf-list">{d.rows.map(r => <div key={`${r.location_id}${r.batch_id}`} className="sf-row sf-row-q">
    <span className="sf-rn"><b>{r.name}</b><small>batch {r.batch_no} · ED {edTxt(r.expiry)} · {r.loc_code}{r.receipt_no ? ` · ${r.receipt_no}` : ''}{r.supplier ? ` · ${r.supplier}` : ''}</small><small className="sf-why"><AlertTriangle size={12} /> {r.hold_reason || 'tanpa keterangan'}</small></span>
    <span className="sf-rq"><b>{nf(r.qty)}</b><small>{r.unit}</small></span><span className="sf-re"><small>sejak {dmyHm(r.updated_at)}</small></span>
    <span className="sf-rs">{perm.mutu.write ? <button className="btn sm primary" onClick={() => { setM(r); setNote(''); }}>Putuskan</button> : <small className="muted">hak Mutu diperlukan</small>}</span></div>)}</div>
    {m && <Modal title={`Karantina · ${m.name} (${m.batch_no})`} onClose={() => setM(null)} footer={<><button className="btn danger" disabled={busy || note.trim().length < 5} onClick={() => go('REJECT')}>Tolak (retur PBF)</button><button className="btn primary" disabled={busy || note.trim().length < 5} onClick={() => go('RELEASE')}>Lepas — layak pakai</button></>}>
      <p className="muted">Alasan karantina: {m.hold_reason || '–'}. Pemisahan tugas: keputusan tidak boleh dilakukan oleh petugas penerima barang.</p>
      <Field label="Catatan keputusan * (hasil pemeriksaan, konfirmasi PBF, dsb.)"><textarea rows={3} value={note} onChange={e => setNote(e.target.value)} /></Field></Modal>}</>;
}
