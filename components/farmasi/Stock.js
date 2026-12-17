'use client';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Boxes, ClipboardList, Clock, PackageX, Search, ShieldAlert, Snowflake, Wrench } from 'lucide-react';
import { Modal, useToast } from '../ui';
import { api } from '@/lib/client';
import { STOCK_STATUS, tallManParts } from '@/lib/inv-calc';
import { Empty, EdBadge, Field, ItemFlags, Kpi, LocSelect, Seg, Skel, Tag, dmy, dmyHm, edTxt, nf, rp, today, useInv, useInvCtx, usePost } from './Common';

/* Persediaan: saldo per item (semua lokasi/satu lokasi), detail batch & ED bertingkat, kartu stok (ledger append-only),
   koreksi/pemusnahan/retur PBF (wajib alasan), opname, par level, atribut farmasi (VEN, LASA, Tall Man, rantai dingin). */
const FILTERS = [['stok', 'Ada stok'], ['all', 'Semua item'], ['near', 'Hampir ED'], ['expired', 'Kedaluwarsa'], ['karantina', 'Karantina/ditahan'], ['v', 'Vital kosong'], ['low', 'Di bawah par'], ['kosong', 'Stok kosong']];

export default function Stock() {
  const { boot, perm } = useInvCtx();
  const [loc, setLoc] = useState('');
  const [term, setTerm] = useState('');
  const [qd, setQd] = useState('');
  const [filter, setFilter] = useState('stok');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(null);
  const [opn, setOpn] = useState(false);
  useEffect(() => { const t = setTimeout(() => { setQd(term); setPage(0); }, 300); return () => clearTimeout(t); }, [term]);
  const { d, load, loading } = useInv('stock', { loc, q: qd, filter, kind, limit: 40, offset: page * 40 });
  const s = d?.summary;
  const tiers = boot?.settings?.ed_tiers || [12, 6, 3];
  const pages = d ? Math.max(1, Math.ceil(d.total / 40)) : 1;
  return <div className="sf-pane">
    {d?.mode === 'off' && <p className="sf-co nc-callout info"><AlertTriangle size={15} /> Mode stok <b>belum dipakai</b>: penyerahan resep belum memotong stok. Catat penerimaan & opname awal dahulu, lalu aktifkan mode <i>Pantau (paralel)</i> di Mutu › Pengaturan.</p>}
    <section className="um-kpi sf-kpi" aria-label="Ringkasan persediaan">
      <Kpi i={0} I={Boxes} tone="all" value={s ? nf(s.items, 0) : '…'} label="Item bersaldo" sub={loc ? 'di lokasi terpilih' : 'semua gudang & depo'} on={filter === 'stok'} onClick={() => setFilter('stok')} />
      <Kpi i={1} I={Clock} tone="warn" value={s ? nf(s.near_items, 0) : '…'} label={`Hampir ED ≤ ${tiers[1]} bln`} sub="prioritas distribusi/relokasi" on={filter === 'near'} onClick={() => setFilter('near')} />
      <Kpi i={2} I={PackageX} tone="bad" value={s ? nf(s.expired_items, 0) : '…'} label="Kedaluwarsa" sub="segera musnahkan" on={filter === 'expired'} onClick={() => setFilter('expired')} />
      <Kpi i={3} I={ShieldAlert} tone="gray" value={s ? nf(s.held_items, 0) : '…'} label="Karantina / ditahan" sub="tidak dapat diserahkan" on={filter === 'karantina'} onClick={() => setFilter('karantina')} />
      <Kpi i={4} I={AlertTriangle} tone="bad" value={s ? nf(s.v_zero, 0) : '…'} label="Obat vital kosong" sub="indikator mutu stock-out" on={filter === 'v'} onClick={() => setFilter('v')} />
    </section>
    <div className="sf-tools">
      <div className="field kp-search"><Search size={16} aria-hidden="true" /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari nama atau kode obat/BMHP…" aria-label="Cari item" /></div>
      <LocSelect all value={loc} onChange={v => { setLoc(v); setPage(0); }} label="Lokasi stok" />
      <Seg value={kind} onChange={v => { setKind(v); setPage(0); }} label="Jenis" items={[['', 'Semua'], ['OBAT', 'Obat'], ['BMHP', 'BMHP']]} />
      {perm.stok.write && <button className="btn" onClick={() => setOpn(true)}><ClipboardList size={15} /> Opname</button>}
    </div>
    <div className="sf-chips" role="group" aria-label="Filter">{FILTERS.map(([k, l]) => <button key={k} className={`fx-chip btnish ${filter === k ? 'on2' : ''}`} onClick={() => { setFilter(k); setPage(0); }} aria-pressed={filter === k}>{l}</button>)}</div>
    {loading && !d ? <Skel n={5} /> : !d?.rows.length ? <Empty I={Boxes} title="Tidak ada item untuk filter ini">{filter === 'stok' ? 'Belum ada stok tercatat — mulai dari Penerimaan atau Opname.' : 'Coba filter lain.'}</Empty> :
      <div className="sf-list">{d.rows.map(r => <button key={r.item_id} className="sf-row" onClick={() => setOpen(r)}>
        <span className="sf-rn"><b>{r.name}</b><small>{[r.code, r.form, r.strength].filter(Boolean).join(' · ')}</small><span className="sf-fl"><ItemFlags r={r} />{!r.has_price && <Tag tone="warn" title="Belum ada harga jual di Master Tarif › Harga Obat & BMHP">tanpa harga</Tag>}</span></span>
        <span className="sf-rq"><b className={r.low || (r.ven === 'V' && !r.ok) ? 'bad-txt' : ''}>{nf(r.ok)}</b><small>{r.unit}{r.par_min != null && ` · par ${nf(r.par_min, 0)}–${nf(r.par_max, 0)}`}</small></span>
        <span className="sf-re"><EdBadge ed={r.ed} /><small>{r.next_exp ? `ED ${edTxt(r.next_exp)}` : 'tanpa ED'}</small></span>
        <span className="sf-rs">{r.quarantine > 0 && <Tag tone="warn">karantina {nf(r.quarantine, 0)}</Tag>}{r.held > 0 && <Tag tone="bad">ditahan {nf(r.held, 0)}</Tag>}{r.expired > 0 && <Tag tone="bad">kedaluwarsa {nf(r.expired, 0)}</Tag>}<small className="muted">{r.batches} batch</small></span>
      </button>)}</div>}
    {d && d.total > 40 && <div className="kp-pager sf-pager"><button className="btn sm" disabled={page === 0} onClick={() => setPage(p => p - 1)}>‹ Sebelumnya</button><span>Hal. {page + 1} / {pages} · {nf(d.total, 0)} item</span><button className="btn sm" disabled={page + 1 >= pages} onClick={() => setPage(p => p + 1)}>Berikutnya ›</button></div>}
    {open && <ItemModal row={open} loc={loc} onClose={() => setOpen(null)} onChanged={load} />}
    {opn && <OpnameModal loc={loc} onClose={() => setOpn(false)} onDone={() => { setOpn(false); load(); }} />}
  </div>;
}

const ST_TONE = { RELEASED: '', QUARANTINE: 'warn', REJECTED: 'bad', RECALL: 'bad' };
function ItemModal({ row, loc, onClose, onChanged }) {
  const { perm } = useInvCtx();
  const { d, load } = useInv('item', { id: row.item_id });
  const [tab, setTab] = useState('batch');
  const [adj, setAdj] = useState(null);
  const it = d?.item;
  const refresh = () => { load(true); onChanged(); };
  return <Modal wide title={<span className="sf-mt">{row.name}<small>{[row.code, row.form, row.strength].filter(Boolean).join(' · ')}</small></span>} onClose={onClose}>
    {!d ? <Skel n={3} /> : <>
      <div className="sf-fl sf-fl-top"><ItemFlags r={{ ...it, ...row }} />{it.storage && <Tag>{it.storage}</Tag>}{it.restriction && <Tag tone="warn" title="Restriksi formularium">restriksi: {it.restriction}</Tag>}
        {d.price ? <Tag tone="ok">harga jual {rp(d.price.price)} / {it.unit}</Tag> : <Tag tone="warn">belum ada harga jual — isi di Master Tarif › Harga Obat &amp; BMHP</Tag>}</div>
      {it.tall_man && <p className="sf-tm" aria-label={`Tall Man: ${it.tall_man}`}>Tall Man: {tallManParts(it.tall_man).map((p, i) => <span key={i} className={p.up ? 'up' : ''}>{p.t}</span>)}</p>}
      <Seg value={tab} onChange={setTab} label="Detail item" items={[['batch', 'Batch & ED'], ['kartu', 'Kartu stok'], ['par', 'Par level'], ['attr', 'Atribut']]} />
      {tab === 'batch' && (d.batches.length ? <div className="sf-list sf-list-sm">{d.batches.filter(b => !loc || b.location_id === loc).map(b => <div key={`${b.batch_id}${b.location_id}${b.status}`} className="sf-brow">
        <span className="sf-rn"><b>{b.batch_no}</b><small>{b.loc_code} · {b.loc_name}{b.bin ? ` · rak ${b.bin}` : ''}{b.supplier ? ` · ${b.supplier}` : ''}</small></span>
        <span className="sf-rq"><b>{nf(b.qty)}</b><small>{it.unit}</small></span><span className="sf-re"><EdBadge ed={b.ed} /><small>ED {dmy(b.expiry)}</small></span>
        <span className="sf-rs">{b.status !== 'RELEASED' && <Tag tone={ST_TONE[b.status]}>{STOCK_STATUS[b.status][0]}</Tag>}{b.hold_reason && <small className="muted">{b.hold_reason}</small>}
          {perm.stok.write && b.loc_kind !== 'TRANSIT' && <button className="btn sm" onClick={() => setAdj({ b })}><Wrench size={13} /> Ubah</button>}</span></div>)}</div>
        : <Empty I={Boxes} title="Belum ada stok untuk item ini" />)}
      {tab === 'kartu' && <Kartu id={row.item_id} unit={it.unit} defaultLoc={loc} />}
      {tab === 'par' && <Par item={it} par={d.par} onSaved={refresh} />}
      {tab === 'attr' && <Attr item={it} onSaved={refresh} />}
    </>}
    {adj && <AdjustModal b={adj.b} unit={it.unit} onClose={() => setAdj(null)} onDone={() => { setAdj(null); refresh(); }} />}
  </Modal>;
}

function Kartu({ id, unit, defaultLoc }) {
  const [loc, setLoc] = useState(defaultLoc || '');
  const [kind, setKind] = useState('');
  const { d, loading } = useInv('ledger', { id, loc, kind });
  const KINDS = { RECEIPT: 'Terima', DISPENSE: 'Serah resep', USE: 'Pemakaian ruangan', USE_VOID: 'Batal pemakaian', XFER_OUT: 'Keluar gudang', XFER_TRANSIT: 'Transit', XFER_IN: 'Masuk depo', XFER_RETURN: 'Kembali asal', STATUS: 'Ubah status', ADJUST: 'Koreksi', DISPOSE: 'Musnah', RETURN_SUP: 'Retur PBF', LOSS: 'Hilang/rusak', OPNAME: 'Opname' };
  return <div className="sf-kartu"><div className="sf-tools"><LocSelect all value={loc} onChange={setLoc} /><select value={kind} aria-label="Jenis mutasi" onChange={e => setKind(e.target.value)}><option value="">Semua mutasi</option>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
    {loading ? <Skel n={3} /> : !d?.rows.length ? <Empty I={ClipboardList} title="Belum ada mutasi">Kartu stok hanya bertambah — tidak dapat diubah atau dihapus.</Empty> :
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Waktu</th><th>Mutasi</th><th>Lokasi</th><th>Batch</th><th className="r">Jumlah</th><th className="r">Saldo batch</th><th>Oleh / ref</th></tr></thead>
        <tbody>{d.rows.map(r => <tr key={r.id}><td>{dmyHm(r.at)}</td><td>{KINDS[r.kind] || r.kind}{r.status !== 'RELEASED' && <small className="muted"> ({STOCK_STATUS[r.status]?.[0]})</small>}</td><td>{r.loc_code}</td><td>{r.batch_no}<small className="muted"> ED {edTxt(r.expiry)}</small></td>
          <td className={`r ${r.delta < 0 ? 'bad-txt' : 'ok-txt'}`}>{r.delta > 0 ? '+' : ''}{nf(r.delta)} {unit}</td><td className="r">{nf(r.balance_after)}</td><td>{r.actor || '–'}<small className="muted"> {r.ref_id}{r.note ? ` · ${r.note}` : ''}</small></td></tr>)}</tbody></table></div>}</div>;
}

function Par({ item, par, onSaved }) {
  const { perm } = useInvCtx();
  const [loc, setLoc] = useState('');
  const cur = par.find(p => p.location_id === loc);
  const [lo, setLo] = useState(''); const [hi, setHi] = useState('');
  useEffect(() => { setLo(cur ? String(cur.min_qty) : ''); setHi(cur ? String(cur.max_qty) : ''); }, [loc, cur?.min_qty, cur?.max_qty]); // eslint-disable-line react-hooks/exhaustive-deps
  const [post, busy] = usePost();
  return <div className="sf-par"><p className="muted">Par level menentukan permintaan otomatis dari gudang ke depo: bila saldo ≤ minimum, sistem meminta sampai maksimum.</p>
    {par.length > 0 && <div className="sf-chips">{par.map(p => <button key={p.location_id} className={`fx-chip btnish ${loc === p.location_id ? 'on2' : ''}`} onClick={() => setLoc(p.location_id)}>{p.loc_code}: {nf(p.min_qty, 0)}–{nf(p.max_qty, 0)}</button>)}</div>}
    {perm.stok.write && <div className="sf-form"><Field label="Depo"><LocSelect kinds={['DEPO']} value={loc} onChange={setLoc} /></Field>
      <Field label={`Minimum (${item.unit})`}><input inputMode="decimal" value={lo} onChange={e => setLo(e.target.value)} /></Field><Field label={`Maksimum (${item.unit})`}><input inputMode="decimal" value={hi} onChange={e => setHi(e.target.value)} /></Field>
      <button className="btn primary" disabled={busy || !loc || lo === '' || hi === ''} onClick={async () => { if (await post('par_save', { location_id: loc, item_id: item.item_id, min_qty: lo, max_qty: hi }, 'Par level disimpan.')) onSaved(); }}>Simpan par</button></div>}</div>;
}

function Attr({ item, onSaved }) {
  const { perm } = useInvCtx();
  const w = perm.stok.write || perm.kft.write;
  const [f, setF] = useState({ ven: item.ven, lasa: item.lasa, tall_man: item.tall_man, cold_chain: item.cold_chain, psychotropic: item.psychotropic, storage: item.storage, ekatalog_code: item.ekatalog_code, restriction: item.restriction, shelf_min_months: item.shelf_min_months ?? '', pack_size: item.pack_size });
  const [post, busy] = usePost();
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  return <div className="sf-form sf-attr"><Field label="Kategori VEN"><select disabled={!w} value={f.ven} onChange={e => set('ven', e.target.value)}><option value="V">V — Vital</option><option value="E">E — Esensial</option><option value="N">N — Non-esensial</option></select></Field>
    <Field label="Isi kemasan (pembulatan pesanan)"><input disabled={!w} inputMode="decimal" value={f.pack_size} onChange={e => set('pack_size', e.target.value)} /></Field>
    <Field label="Sisa ED minimal saat diterima (bulan)" hint="Kosong = ikut pengaturan umum"><input disabled={!w} inputMode="numeric" value={f.shelf_min_months} onChange={e => set('shelf_min_months', e.target.value)} /></Field>
    <Field label="Penyimpanan"><input disabled={!w} value={f.storage} placeholder="mis. suhu kamar < 25 °C, lemari es 2–8 °C" onChange={e => set('storage', e.target.value)} /></Field>
    <Field label="Tall Man lettering" hint="mis. hydrOXYzine — huruf kapital membedakan obat mirip nama"><input disabled={!w} value={f.tall_man} onChange={e => set('tall_man', e.target.value)} /></Field>
    <Field label="Kode e-Katalog"><input disabled={!w} value={f.ekatalog_code} onChange={e => set('ekatalog_code', e.target.value)} /></Field>
    <Field label="Restriksi Fornas / protokol"><input disabled={!w} value={f.restriction} onChange={e => set('restriction', e.target.value)} /></Field>
    <div className="sf-checks">{[['lasa', 'LASA (look-alike sound-alike)'], ['cold_chain', 'Rantai dingin (2–8 °C)'], ['psychotropic', 'Narkotika / psikotropika (pencatatan khusus)']].map(([k, l]) => <label key={k} className="fx-ck"><input type="checkbox" disabled={!w} checked={!!f[k]} onChange={e => set(k, e.target.checked)} /><span><b>{l}</b></span></label>)}</div>
    {w && <button className="btn primary" disabled={busy} onClick={async () => { if (await post('attr_save', { item_id: item.item_id, ...f }, 'Atribut disimpan.')) onSaved(); }}>Simpan atribut</button>}</div>;
}

const ADJ = { koreksi: ['Koreksi saldo (+/−)', 'Selisih hasil pengecekan atau salah catat'], musnah: ['Pemusnahan', 'Kedaluwarsa/rusak — butuh nomor berita acara'], retur_pbf: ['Retur ke PBF', 'Barang ditolak/ditarik — butuh nomor nota retur'], hilang: ['Hilang / rusak', 'Kehilangan atau kerusakan yang tidak dapat dipulihkan'], bin: ['Ubah lokasi rak', 'Tidak mengubah jumlah'] };
function AdjustModal({ b, unit, onClose, onDone }) {
  const [type, setType] = useState('koreksi');
  const [v, setV] = useState({ delta: '', qty: '', reason: '', ref_no: '', bin: b.bin || '' });
  const [post, busy] = usePost();
  const need = type === 'koreksi' ? v.delta !== '' : type === 'bin' ? true : v.qty !== '';
  const go = async () => { if (await post('adjust', { type, location_id: b.location_id, batch_id: b.batch_id, status: b.status, ...v }, 'Penyesuaian tercatat di kartu stok & audit.')) onDone(); };
  return <Modal title={`Ubah stok · ${b.batch_no} (${b.loc_code})`} onClose={onClose} footer={<button className="btn primary" disabled={busy || !need || v.reason.trim().length < 5} onClick={go}>Simpan penyesuaian</button>}>
    <p className="muted">Saldo sekarang <b>{nf(b.qty)} {unit}</b> · ED {dmy(b.expiry)}. Setiap perubahan tercatat permanen di kartu stok dan log audit berantai.</p>
    <div className="sf-chips">{Object.entries(ADJ).map(([k, [l]]) => <button key={k} className={`fx-chip btnish ${type === k ? 'on2' : ''}`} onClick={() => setType(k)}>{l}</button>)}</div>
    <p className="muted small">{ADJ[type][1]}</p>
    <div className="sf-form">{type === 'koreksi' && <Field label={`Selisih (${unit}), negatif = mengurangi`}><input inputMode="decimal" value={v.delta} placeholder="-5 atau 12" onChange={e => setV(x => ({ ...x, delta: e.target.value }))} /></Field>}
      {['musnah', 'retur_pbf', 'hilang'].includes(type) && <Field label={`Jumlah (${unit})`}><input inputMode="decimal" value={v.qty} onChange={e => setV(x => ({ ...x, qty: e.target.value }))} /></Field>}
      {['musnah', 'retur_pbf'].includes(type) && <Field label={type === 'musnah' ? 'No. berita acara pemusnahan *' : 'No. nota retur PBF *'}><input value={v.ref_no} onChange={e => setV(x => ({ ...x, ref_no: e.target.value }))} /></Field>}
      {type === 'bin' && <Field label="Kode rak / bin"><input value={v.bin} placeholder="mis. A-03-2" onChange={e => setV(x => ({ ...x, bin: e.target.value }))} /></Field>}
      <Field label="Alasan * (min. 5 karakter)"><textarea rows={2} value={v.reason} onChange={e => setV(x => ({ ...x, reason: e.target.value }))} /></Field></div></Modal>;
}

function OpnameModal({ loc: loc0, onClose, onDone }) {
  const toast = useToast();
  const [loc, setLoc] = useState(loc0 || '');
  const [rows, setRows] = useState(null);
  const [cnt, setCnt] = useState({});
  const [note, setNote] = useState('');
  const [post, busy] = usePost();
  useEffect(() => { setRows(null); setCnt({}); if (loc) api(`/api/inv?view=opname&loc=${loc}`).then(r => setRows(r.rows)).catch(e => toast('Gagal', e.message, 'danger')); }, [loc, toast]);
  const diff = useMemo(() => (rows || []).filter(r => cnt[`${r.batch_id}${r.status}`] != null && cnt[`${r.batch_id}${r.status}`] !== '' && Number(cnt[`${r.batch_id}${r.status}`]) !== r.system_qty), [rows, cnt]);
  const lines = (rows || []).filter(r => cnt[`${r.batch_id}${r.status}`] != null && cnt[`${r.batch_id}${r.status}`] !== '');
  const missing = diff.some(r => (cnt[`n${r.batch_id}${r.status}`] || '').trim().length < 3);
  const submit = async () => {
    const body = { location_id: loc, note, lines: lines.map(r => ({ batch_id: r.batch_id, status: r.status, counted: cnt[`${r.batch_id}${r.status}`], note: cnt[`n${r.batch_id}${r.status}`] || '' })) };
    const r = await post('opname', body, x => `Opname tercatat: ${x.lines} baris, ${x.diff_lines} selisih.`);
    if (r) onDone();
  };
  return <Modal wide title="Opname (penghitungan fisik)" onClose={onClose} footer={<button className="btn primary" disabled={busy || !lines.length || missing} onClick={submit}>Simpan hasil ({lines.length} baris · {diff.length} selisih)</button>}>
    <div className="sf-form"><Field label="Lokasi yang dihitung"><LocSelect value={loc} onChange={setLoc} /></Field></div>
    {!loc ? <p className="muted">Pilih lokasi. Isi hanya baris yang sudah dihitung; selisih wajib diberi penyebab dan otomatis dikoreksi di kartu stok.</p> : !rows ? <Skel n={3} /> : !rows.length ? <Empty I={ClipboardList} title="Lokasi ini belum memiliki stok" /> :
      <div className="sf-list sf-list-sm">{rows.map(r => { const k = `${r.batch_id}${r.status}`; const c = cnt[k]; const dd = c != null && c !== '' ? Number(c) - r.system_qty : 0; return <div key={k} className={`sf-brow ${dd ? 'diff' : ''}`}>
        <span className="sf-rn"><b>{r.name}</b><small>{r.batch_no} · ED {edTxt(r.expiry)}{r.bin ? ` · rak ${r.bin}` : ''}{r.status !== 'RELEASED' ? ` · ${STOCK_STATUS[r.status][0]}` : ''}</small></span>
        <span className="sf-rq"><small>sistem</small><b>{nf(r.system_qty)}</b></span>
        <label className="sf-rc"><small>hitung ({r.unit})</small><input inputMode="decimal" value={c ?? ''} onChange={e => setCnt(x => ({ ...x, [k]: e.target.value }))} aria-label={`Hasil hitung ${r.name} batch ${r.batch_no}`} /></label>
        {dd !== 0 && <label className="sf-rn2"><small className={dd < 0 ? 'bad-txt' : 'ok-txt'}>selisih {dd > 0 ? '+' : ''}{nf(dd)} — penyebab *</small><input value={cnt[`n${k}`] || ''} onChange={e => setCnt(x => ({ ...x, [`n${k}`]: e.target.value }))} /></label>}</div>; })}</div>}
    <Field label="Catatan opname"><input value={note} placeholder={`Opname ${today()}`} onChange={e => setNote(e.target.value)} /></Field></Modal>;
}
