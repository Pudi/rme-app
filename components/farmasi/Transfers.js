'use client';
import { useState } from 'react';
import { ArrowRight, Check, Printer, QrCode, Send, Truck, Undo2 } from 'lucide-react';
import { Modal } from '../ui';
import { Empty, EdBadge, Field, ItemFlags, ItemPicker, LocSelect, Qr, ScanInput, Seg, Skel, Tag, dmyHm, edTxt, nf, useInv, useInvCtx, usePost } from './Common';
import { TRANSFER_STATUS } from '@/lib/inv-calc';

/* Distribusi Gudang → Depo (blueprint 3.4): permintaan manual / otomatis dari par level → picking FEFO berurut rak → kemas + manifest QR →
   pindai keluar (stok pindah ke lokasi virtual TRANSIT) → pindai terima di depo → selisih diselesaikan (kembalikan / hapus dengan alasan).
   Batch near-ED (≤ ambang terkecil) tidak ikut distribusi reguler; permintaan CITO boleh. */
const STEPS = ['REQUESTED', 'PICKING', 'PACKED', 'IN_TRANSIT', 'RECEIVED'];
const TONE = { REQUESTED: 'info', PICKING: 'warn', PACKED: 'warn', IN_TRANSIT: 'warn', RECEIVED: 'ok', CANCELLED: 'bad' };

export default function Transfers() {
  const { perm, boot } = useInvCtx();
  const [sub, setSub] = useState('open');
  const [loc, setLoc] = useState('');
  const [mk, setMk] = useState(false);
  const [open, setOpen] = useState(null);
  const { d, load, loading } = useInv('transfers', { open: sub === 'open' ? 1 : '', loc, status: sub === 'done' ? 'RECEIVED' : sub === 'cancel' ? 'CANCELLED' : '' }, { poll: 30000 });
  const write = perm.gudang.write || perm.stok.write;
  return <div className="sf-pane">
    <div className="sf-tools"><Seg value={sub} onChange={setSub} label="Status transfer" items={[['open', 'Berjalan'], ['done', 'Selesai'], ['cancel', 'Dibatalkan'], ['all', 'Semua']]} />
      <LocSelect all value={loc} onChange={setLoc} allLabel="Semua lokasi" label="Lokasi" />{write && <button className="btn primary" onClick={() => setMk(true)}><Truck size={15} /> Permintaan baru</button>}</div>
    {loading && !d ? <Skel n={4} /> : !d?.rows.length ? <Empty I={Truck} title="Tidak ada transfer">Depo meminta stok dari gudang di sini — manual atau otomatis dari par level.</Empty> :
      <div className="sf-list">{d.rows.map(t => <button key={t.id} className={`sf-row sf-row-t ${t.cito ? 'cito' : ''}`} onClick={() => setOpen(t.id)}>
        <span className="sf-rn"><b>{t.number} {t.cito && <Tag tone="bad">CITO</Tag>}</b><small>{t.from_code} <ArrowRight size={11} /> {t.to_code} · {t.lines} item · diminta {t.requested_by_name} {dmyHm(t.requested_at)}</small>{t.note && <small className="muted">{t.note}</small>}</span>
        <span className="sf-rq"><Tag tone={TONE[t.status]}>{TRANSFER_STATUS[t.status]}</Tag></span>
        <span className="sf-re">{t.source === 'PAR' && <Tag title="Dibuat otomatis dari par level">par</Tag>}{t.discrepancy && <Tag tone="warn">selisih</Tag>}{t.unresolved > 0 && <Tag tone="bad">{t.unresolved} belum selesai</Tag>}</span>
        <span className="sf-rs"><small className="muted">{t.received_at ? `diterima ${dmyHm(t.received_at)}` : t.shipped_at ? `dikirim ${dmyHm(t.shipped_at)}` : ''}</small></span></button>)}</div>}
    {mk && <NewTransfer boot={boot} onClose={() => setMk(false)} onDone={id => { setMk(false); load(true); if (id) setOpen(id); }} />}
    {open && <TransferModal id={open} onClose={() => setOpen(null)} onChanged={() => load(true)} />}
  </div>;
}

function NewTransfer({ boot, onClose, onDone }) {
  const gud = (boot.locations || []).find(l => l.kind === 'GUDANG');
  const mine = (boot.locations || []).find(l => l.kind === 'DEPO' && boot.mine?.includes(l.id));
  const [from, setFrom] = useState(gud?.id || '');
  const [to, setTo] = useState(mine?.id || '');
  const [cito, setCito] = useState(false);
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([]);
  const [post, busy] = usePost();
  const add = it => setLines(ls => (ls.some(l => l.item.item_id === it.item_id) ? ls : [...ls, { item: it, qty: '' }]));
  const ok = from && to && from !== to && lines.length && lines.every(l => Number(l.qty) > 0);
  return <Modal wide title="Permintaan stok ke gudang / antar depo" onClose={onClose} footer={<>
    <button className="btn" disabled={busy || !from || !to || from === to} onClick={async () => { const r = await post('transfer_par', { from_loc: from, to_loc: to }, 'Permintaan dibuat dari par level.'); if (r) onDone(r.id); }}>Isi otomatis dari par level</button>
    <button className="btn primary" disabled={busy || !ok} onClick={async () => { const r = await post('transfer_create', { from_loc: from, to_loc: to, cito, note, lines: lines.map(l => ({ item_id: l.item.item_id, qty: l.qty })) }, x => `Permintaan ${x.number} dibuat.`); if (r) onDone(r.id); }}>Kirim permintaan</button></>}>
    <div className="sf-form"><Field label="Dari (gudang/depo asal) *"><LocSelect all kinds={['GUDANG', 'DEPO']} value={from} onChange={setFrom} allLabel="— pilih —" /></Field>
      <Field label="Ke (depo peminta) *"><LocSelect kinds={['GUDANG', 'DEPO']} value={to} onChange={setTo} /></Field>
      <label className="fx-ck"><input type="checkbox" checked={cito} onChange={e => setCito(e.target.checked)} /><span><b>CITO</b><small>Prioritas — boleh memakai batch hampir kedaluwarsa</small></span></label>
      <Field label="Catatan"><input value={note} onChange={e => setNote(e.target.value)} /></Field></div>
    <ItemPicker onPick={add} placeholder="Tambah item yang diminta…" />
    {lines.length > 0 && <div className="sf-list sf-list-sm">{lines.map((l, i) => <div key={l.item.item_id} className="sf-brow"><span className="sf-rn"><b>{l.item.name}</b><small>{l.item.code} · tersedia {nf(l.item.on_hand, 0)} {l.item.unit}</small></span>
      <label className="sf-rc"><small>jumlah ({l.item.unit})</small><input inputMode="decimal" value={l.qty} onChange={e => setLines(ls => ls.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} /></label>
      <button className="btn sm" onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}>Hapus</button></div>)}</div>}
    <p className="muted small">Par level diatur per depo di Persediaan › detail item › Par level. “Isi otomatis” meminta sampai maksimum untuk item yang saldonya ≤ minimum.</p></Modal>;
}

function Stepper({ status }) {
  const idx = STEPS.indexOf(status);
  return <ol className="sf-steps" aria-label="Tahap transfer">{STEPS.map((s, i) => <li key={s} className={i < idx ? 'done' : i === idx ? 'now' : ''} aria-current={i === idx ? 'step' : undefined}><i>{i < idx ? <Check size={11} /> : i + 1}</i><span>{TRANSFER_STATUS[s]}</span></li>)}</ol>;
}

function TransferModal({ id, onClose, onChanged }) {
  const { perm } = useInvCtx();
  const { d, load } = useInv('transfer', { id });
  const [post, busy] = usePost();
  const [recv, setRecv] = useState({});
  const [cancel, setCancel] = useState(null);
  const [res, setRes] = useState(null);
  const [scanned, setScanned] = useState('');
  if (!d) return <Modal title="Transfer" onClose={onClose}><Skel n={3} /></Modal>;
  const { transfer: t, lines, picks } = d;
  const act = async (action, body = {}, ok) => { const r = await post(action, { id, ...body }, ok); if (r) { load(true); onChanged(); } return r; };
  const gw = perm.gudang.write, sw = perm.stok.write;
  const byLine = Object.fromEntries(lines.map(l => [l.id, picks.filter(p => p.line_id === l.id)]));
  const shortLines = lines.filter(l => l.qty_ok != null && l.qty_ok < l.qty_req);
  return <Modal wide title={<span className="sf-mt">{t.number} {t.cito && <Tag tone="bad">CITO</Tag>}<small>{t.from_code} → {t.to_code} · diminta {t.requested_by_name} {dmyHm(t.requested_at)}</small></span>} onClose={onClose}
    footer={<>{['REQUESTED', 'PICKING', 'PACKED'].includes(t.status) && (gw || sw) && <button className="btn danger" onClick={() => setCancel('')}>Batalkan</button>}
      {t.status === 'REQUESTED' && gw && <button className="btn primary" disabled={busy} onClick={() => act('transfer_pick', {}, 'Picking FEFO dibuat.')}>Mulai picking (FEFO)</button>}
      {t.status === 'PICKING' && gw && <><button className="btn" disabled={busy} onClick={() => act('transfer_pick', {}, 'Picking diulang dari stok terbaru.')}>Ulangi picking</button><button className="btn primary" disabled={busy || !picks.length} onClick={() => act('transfer_pack', {}, 'Dikemas — kode QR siap.')}><QrCode size={15} /> Kemas &amp; buat QR</button></>}</>}>
    <Stepper status={t.status === 'CANCELLED' ? 'REQUESTED' : t.status} />
    {t.status === 'CANCELLED' && <p className="sf-co nc-callout danger">Dibatalkan: {t.cancel_reason}</p>}
    {shortLines.length > 0 && ['PICKING', 'PACKED'].includes(t.status) && <p className="sf-co nc-callout warn">Stok layak distribusi kurang untuk {shortLines.length} item: {shortLines.map(l => `${l.name} (${nf(l.qty_ok)}/${nf(l.qty_req)})`).join(', ')}. Batch hampir kedaluwarsa tidak ikut distribusi reguler.</p>}

    {t.status === 'REQUESTED' && <div className="sf-list sf-list-sm">{lines.map(l => <div key={l.id} className="sf-brow"><span className="sf-rn"><b>{l.name}</b><small>{l.code} · {l.form} {l.strength}</small></span><span className="sf-rq"><b>{nf(l.qty_req)}</b><small>{l.unit}</small></span><span className="sf-rs"><ItemFlags r={l} />{l.note && <small className="muted">{l.note}</small>}</span></div>)}</div>}

    {['PICKING', 'PACKED', 'IN_TRANSIT', 'RECEIVED'].includes(t.status) && <>
      <h4 className="sf-h">Daftar picking <small className="muted">urut rak (bin) — ambil ED terdekat dahulu</small></h4>
      <div className="sf-list sf-list-sm">{picks.map(p => { const k = recv[p.id]; return <div key={p.id} className={`sf-brow ${p.short > 0 ? 'diff' : ''}`}>
        <span className="sf-rn"><b>{p.name}</b><small>batch {p.batch_no} · ED {edTxt(p.expiry)} · rak {p.bin || '–'}</small></span>
        <span className="sf-rq"><b>{nf(p.qty)}</b><small>{p.unit} dikirim</small></span><span className="sf-re"><EdBadge ed={p.ed} /></span>
        <span className="sf-rs">{t.status === 'IN_TRANSIT' && <label className="sf-rc"><small>diterima</small><input inputMode="decimal" value={k?.qty ?? String(p.qty)} onChange={e => setRecv(x => ({ ...x, [p.id]: { ...(x[p.id] || {}), qty: e.target.value } }))} aria-label={`Diterima ${p.name}`} /></label>}
          {t.status === 'IN_TRANSIT' && Number(k?.qty ?? p.qty) < p.qty && <input className="sf-why-in" placeholder="penyebab selisih *" value={k?.note || ''} onChange={e => setRecv(x => ({ ...x, [p.id]: { ...(x[p.id] || {}), note: e.target.value } }))} />}
          {t.status === 'RECEIVED' && <><small>diterima <b>{nf(p.qty_received)}</b></small>{p.short > 0 && !p.resolution && <small className="bad-txt">selisih {nf(p.short)}: {p.recv_note}</small>}{p.resolution && <Tag>{p.resolution === 'RETURN' ? 'dikembalikan ke asal' : 'dihapus'}</Tag>}
            {p.short > 0 && !p.resolution && gw && <button className="btn sm" onClick={() => setRes({ p })}>Selesaikan</button>}</>}</span></div>; })}</div>
    </>}

    {t.status === 'PACKED' && <div className="sf-qrbox"><Qr text={t.qr_token} /><div><b>Manifest QR</b><code className="sf-code">{t.qr_token}</code><p className="muted small">Tempel/cetak manifest pada kemasan. Kirim hanya setelah pindai kode ini (mencegah salah kemasan).</p>
      <a className="btn" href={`/cetak/manifest/${t.id}`} target="_blank" rel="noopener noreferrer"><Printer size={15} /> Cetak manifest</a>
      {gw && <><h5>Pindai untuk mengirim (scan keluar)</h5><ScanInput onScan={code => act('transfer_ship', { token: code }, 'Dikirim — stok kini “dalam perjalanan”.')} /></>}</div></div>}

    {t.status === 'IN_TRANSIT' && <div className="sf-qrbox"><div><b><Send size={14} /> Dalam perjalanan</b><p className="muted small">Dikirim {t.shipped_by_name} {dmyHm(t.shipped_at)}. Di depo tujuan: periksa fisik, isi jumlah diterima per baris, lalu pindai kode manifest untuk menerima.</p>
      {(sw || gw) && <><ScanInput onScan={code => { const recvList = picks.map(p => ({ pick_id: p.id, qty: recv[p.id]?.qty ?? p.qty, note: recv[p.id]?.note || '' })); setScanned(code); act('transfer_receive', { token: code, recv: recvList }, 'Transfer diterima — stok masuk depo.'); }} label="Kode manifest" />{scanned && <small className="muted">dipindai: {scanned}</small>}</>}</div></div>}

    {t.status === 'RECEIVED' && <p className="sf-co nc-callout ok"><Check size={15} /> Diterima {t.received_by_name} {dmyHm(t.received_at)}{t.discrepancy ? ' — ada selisih (lihat baris di atas).' : ' — jumlah sesuai.'}</p>}
    {cancel != null && <Modal title="Batalkan transfer" onClose={() => setCancel(null)} footer={<button className="btn danger" disabled={busy || cancel.trim().length < 5} onClick={async () => { if (await act('transfer_cancel', { reason: cancel }, 'Transfer dibatalkan.')) { setCancel(null); } }}>Batalkan transfer</button>}>
      <Field label="Alasan * (min. 5 karakter)"><textarea rows={2} value={cancel} onChange={e => setCancel(e.target.value)} /></Field></Modal>}
    {res && <ResolveModal p={res.p} onClose={() => setRes(null)} busy={busy} onGo={async (resolution, note) => { if (await act('transfer_resolve', { pick_id: res.p.id, resolution, note }, 'Selisih diselesaikan.')) setRes(null); }} />}
  </Modal>;
}
function ResolveModal({ p, onClose, onGo, busy }) {
  const [note, setNote] = useState('');
  return <Modal title={`Selisih ${p.name} (${nf(p.short)})`} onClose={onClose} footer={<><button className="btn" disabled={busy || note.trim().length < 5} onClick={() => onGo('WRITEOFF', note)}>Hapus (hilang/rusak)</button><button className="btn primary" disabled={busy || note.trim().length < 5} onClick={() => onGo('RETURN', note)}><Undo2 size={15} /> Kembalikan ke gudang asal</button></>}>
    <p className="muted">Selisih tertahan di lokasi “dalam perjalanan” sampai diselesaikan — stok tidak hilang dari catatan.</p><Field label="Catatan *"><textarea rows={2} value={note} onChange={e => setNote(e.target.value)} /></Field></Modal>;
}
