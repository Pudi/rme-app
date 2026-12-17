'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowUpRight, BookOpen, Boxes, Cable, CheckCircle2, Copy, FileUp, KeyRound, Plus, RefreshCw, Search, Send, Upload, X } from 'lucide-react';
import { Modal, useToast } from '../ui';
import { Empty, Field, Kpi, LocSelect, Seg, Skel, Tag, dmyHm, nf, rp, useInv, useInvCtx, usePost } from './Common';

/* Farmasi › Integrasi (v0.107.0): mesin ATDPS/UDD, SATUSEHAT (obat) dan harga acuan e-Katalog LKPP.
   Semuanya adaptor generik yang BELUM diuji dengan perangkat/layanan nyata (container pengembangan tidak dapat menjangkaunya) — status & galat ditampilkan apa adanya. */
const J_TONE = { QUEUED: 'info', SENT: 'warn', DONE: 'ok', PARTIAL: 'warn', FAILED: 'bad', CANCELLED: '' };

export default function Integration({ sub = '' }) {
  const { perm } = useInvCtx();
  const adm = perm.config.read || perm.mutu.read;
  const items = [adm || perm.serah.write ? ['mesin', 'Mesin ATDPS / UDD'] : null, adm ? ['satusehat', 'SATUSEHAT (obat)'] : null, adm || perm.pengadaan.read ? ['ekatalog', 'e-Katalog LKPP'] : null].filter(Boolean);
  const [v0, setV] = useState(sub);
  const v = items.some(i => i[0] === v0) ? v0 : items[0]?.[0];
  if (!v) return <Empty I={Cable} title="Tidak ada integrasi yang dapat Anda buka">Hubungi admin Farmasi bila memerlukan akses.</Empty>;
  return <div className="sf-pane">
    {items.length > 1 && <Seg value={v} onChange={setV} label="Integrasi" items={items} />}
    {v === 'mesin' && <Machines />}
    {v === 'satusehat' && <SatuSehat />}
    {v === 'ekatalog' && <Ekat />}
  </div>;
}

/* ---------- Mesin ---------- */
function Machines() {
  const { perm } = useInvCtx();
  const { d, load, loading } = useInv('machines');
  const [mid, setMid] = useState('');
  const jobs = useInv('machine_jobs', { machine: mid }, { poll: 20000 });
  const [edit, setEdit] = useState(null);
  const [cells, setCells] = useState(null);
  const [key, setKey] = useState(null);
  const [send, setSend] = useState(false);
  const [post, busy] = usePost();
  const cancel = async j => { if (await post('machine_job_cancel', { id: j.id }, 'Pekerjaan dibatalkan.')) jobs.load(true); };
  return <>
    <p className="sf-co nc-callout info"><Cable size={15} /> RME menyediakan <b>gerbang</b> bagi mesin pengemas dosis unit (ATDPS) atau lemari dispensing (UDD): mesin/middleware vendor menarik pekerjaan lewat <code>GET /api/inv/machine?machine=KODE</code> dan melapor hasil lewat <code>POST</code>,
      keduanya dengan kunci API per mesin (<code>Authorization: Bearer …</code>). Stok tetap dipotong saat resep diserahkan; laporan mesin dipakai untuk rekonsiliasi. Racikan tidak dikirim ke mesin.</p>
    <div className="sf-tools">{perm.config.write && <button className="btn primary" onClick={() => setEdit({})}><Plus size={14} /> Mesin baru</button>}
      {perm.serah.write && d?.rows.some(m => m.is_active) && <button className="btn" onClick={() => setSend(true)}><Send size={14} /> Kirim resep ke mesin</button>}</div>
    {loading && !d ? <Skel n={2} /> : !d?.rows.length ? <Empty I={Cable} title="Belum ada mesin terdaftar">{perm.config.write ? 'Klik "Mesin baru" untuk mendaftarkan ATDPS/UDD dan mendapatkan kunci API.' : 'Admin Farmasi mendaftarkan mesin di sini.'}</Empty> :
      d.rows.map(m => <div key={m.id} className={`sf-row ${m.is_active ? '' : 'dr-row off'}`}>
        <span className="sf-rn"><b>{m.code} · {m.name}</b><small>{d.kinds[m.kind]} · {m.location_name ? `${m.location_code} ${m.location_name}` : 'depo belum dipilih'}{m.key_hint ? ` · kunci …${m.key_hint}` : ''}</small></span>
        <span className="sf-rc"><b>{m.cells}</b><small>sel terpetakan</small></span>
        <span className="sf-rc"><b>{m.open_jobs}</b><small>antre/diambil</small></span>
        <span className="sf-rc"><b className={m.problem_7d ? 'ok-warn' : ''}>{m.problem_7d}/{m.jobs_7d}</b><small>bermasalah / 7 hari</small></span>
        <span className="sf-rc"><small>terakhir terlihat</small><b>{m.last_seen ? dmyHm(m.last_seen) : 'belum pernah'}</b></span>
        <span className="dr-act"><button className="btn sm" onClick={() => setMid(mid === m.id ? '' : m.id)}>{mid === m.id ? 'Semua pekerjaan' : 'Pekerjaan'}</button>
          {perm.config.write && <><button className="btn sm" onClick={() => setCells(m)}>Sel obat</button><button className="btn sm" onClick={() => setEdit(m)}>Ubah</button></>}</span></div>)}
    <h4>Pekerjaan terbaru{mid && d?.rows.find(m => m.id === mid) ? ` · ${d.rows.find(m => m.id === mid).code}` : ''}</h4>
    {!jobs.d?.rows.length ? <Empty title="Belum ada pekerjaan" /> : <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Waktu</th><th>Resep</th><th>Mesin</th><th>Status</th><th>Rincian</th><th /></tr></thead><tbody>
      {jobs.d.rows.map(j => { const bad = (j.result?.lines || []).filter(l => l.done < l.planned); return <tr key={j.id}><td>{dmyHm(j.created_at)}</td><td><b>{j.number}</b><br /><small className="muted">{j.n_lines} obat{j.unmapped ? ` · ${j.unmapped} tanpa sel` : ''}</small></td><td>{j.machine_code}</td>
        <td><Tag tone={J_TONE[j.status]}>{jobs.d.status[j.status]}</Tag></td>
        <td>{bad.length ? bad.map(l => <small key={l.seq} className="ok-warn" style={{ display: 'block' }}>{l.name}: {nf(l.done, 0)}/{nf(l.planned, 0)}{l.error ? ` — ${l.error}` : ''}</small>) : j.error ? <small className="muted">{j.error}</small> : j.done_at ? <small className="muted">{dmyHm(j.done_at)}</small> : <small className="muted">–</small>}</td>
        <td>{j.status === 'QUEUED' && perm.serah.write && <button className="btn sm" disabled={busy} onClick={() => cancel(j)}>Batal</button>}</td></tr>; })}</tbody></table></div>}
    {edit && <MachineModal m={edit} onClose={() => setEdit(null)} onDone={r => { setEdit(null); load(); if (r?.key) setKey(r); }} />}
    {cells && <CellsModal m={cells} onClose={() => setCells(null)} onDone={() => load()} />}
    {key && <KeyModal r={key} onClose={() => setKey(null)} />}
    {send && <SendModal machines={d.rows.filter(m => m.is_active)} onClose={() => setSend(false)} onDone={() => { setSend(false); jobs.load(true); load(); }} />}
  </>;
}
function MachineModal({ m, onClose, onDone }) {
  const [f, setF] = useState({ id: m.id || '', code: m.code || '', name: m.name || '', kind: m.kind || 'ATDPS', location_id: m.location_id || '', notes: m.notes || '', is_active: m.is_active !== false, rotate: false });
  const [post, busy] = usePost();
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const go = async () => { const r = await post('machine_save', { ...f, code: f.code.trim().toUpperCase() }, m.id ? 'Mesin disimpan.' : 'Mesin terdaftar.'); if (r) onDone(r); };
  return <Modal title={m.id ? `Ubah mesin ${m.code}` : 'Mesin baru'} onClose={onClose} footer={<button className="btn primary" disabled={busy || !f.code.trim() || !f.name.trim()} onClick={go}>Simpan</button>}>
    <div className="sf-form"><Field label="Kode *" hint="Huruf besar, angka, - atau _ (mis. ATDPS-1)"><input value={f.code} onChange={e => set('code', e.target.value)} maxLength={20} /></Field>
      <Field label="Nama *"><input value={f.name} onChange={e => set('name', e.target.value)} maxLength={120} /></Field>
      <Field label="Jenis"><select value={f.kind} onChange={e => set('kind', e.target.value)}><option value="ATDPS">ATDPS — pengemas dosis unit otomatis</option><option value="UDD">UDD — unit dose dispensing / lemari dispensing</option></select></Field>
      <Field label="Depo pemilik"><LocSelect kinds={['DEPO']} value={f.location_id} onChange={v => set('location_id', v)} all allLabel="— belum dipilih —" /></Field>
      <Field label="Catatan"><input value={f.notes} onChange={e => set('notes', e.target.value)} maxLength={300} /></Field>
      {m.id && <><label className="fx-ck"><input type="checkbox" checked={f.is_active} onChange={e => set('is_active', e.target.checked)} /><span><b>Mesin aktif</b> (nonaktif = kunci ditolak)</span></label>
        <label className={`fx-ck ${f.rotate ? 'on' : ''}`}><input type="checkbox" checked={f.rotate} onChange={e => set('rotate', e.target.checked)} /><span><b>Buat kunci API baru</b> — kunci lama langsung tidak berlaku</span></label></>}</div></Modal>;
}
function KeyModal({ r, onClose }) {
  const toast = useToast();
  const copy = async () => { try { await navigator.clipboard.writeText(r.key); toast('Tersalin', 'Kunci API disalin.', 'ok'); } catch { toast('Gagal', 'Salin manual dari kotak.', 'warn'); } };
  return <Modal title="Kunci API mesin" onClose={onClose}>
    <p className="sf-co nc-callout warn"><AlertTriangle size={15} /> Kunci ini <b>hanya ditampilkan sekali</b>. Simpan di middleware/pengaturan mesin sekarang; RME hanya menyimpan sidik jarinya (hash) dan tidak dapat menampilkannya lagi.</p>
    <div className="sf-keybox"><KeyRound size={16} /><code>{r.key}</code><button className="btn sm" onClick={copy}><Copy size={13} /> Salin</button></div></Modal>;
}
function CellsModal({ m, onClose, onDone }) {
  const { d, load } = useInv('machine_cells', { id: m.id });
  const [text, setText] = useState('');
  const [post, busy] = usePost();
  const go = async () => { const r = await post('machine_cells_save', { machine_id: m.id, text }, x => `${x.saved} pemetaan disimpan.`); if (r) { setText(''); load(true); onDone(); } };
  const del = async row => { if (await post('machine_cells_save', { machine_id: m.id, item_id: row.item_id, cell: '' }, 'Pemetaan dihapus.')) { load(true); onDone(); } };
  return <Modal wide title={`Sel obat · ${m.code}`} onClose={onClose}>
    <Field label="Tempel pemetaan (satu baris: kode_obat;sel)" hint="Contoh: PCT500;A-01 — kode obat memakai kode di Formularium. Satu kode yang tidak dikenal membatalkan seluruh tempelan."><textarea rows={4} value={text} onChange={e => setText(e.target.value)} placeholder={'# kode_obat;sel\nPCT500;A-01\nAMOX500;B-12'} /></Field>
    <div className="sf-tools"><button className="btn primary" disabled={busy || !text.trim()} onClick={go}>Simpan pemetaan</button></div>
    {!d ? <Skel n={2} /> : !d.rows.length ? <Empty title="Belum ada pemetaan" /> : <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Sel</th><th>Obat</th><th /></tr></thead><tbody>
      {d.rows.map(r => <tr key={r.item_id}><td><b>{r.cell}</b></td><td>{r.name}<small className="muted"> {r.code}</small></td><td><button className="btn sm" aria-label={`Hapus ${r.name}`} onClick={() => del(r)}><X size={13} /></button></td></tr>)}</tbody></table></div>}</Modal>;
}
function SendModal({ machines, onClose, onDone }) {
  const [f, setF] = useState({ machine_id: machines[0]?.id || '', rx: '' });
  const [res, setRes] = useState(null);
  const [post, busy] = usePost();
  const go = async () => { const r = await post('machine_job_create', f, x => `Resep ${x.number} masuk antrean mesin (${x.lines} obat).`); if (r) { if (r.unmapped?.length) setRes(r); else onDone(); } };
  return <Modal title="Kirim resep ke mesin" onClose={res ? onDone : onClose} footer={res ? false : <button className="btn primary" disabled={busy || !f.machine_id || !f.rx.trim()} onClick={go}><Send size={14} /> Kirim</button>}>
    {res ? <p className="sf-co nc-callout warn"><AlertTriangle size={15} /> Resep {res.number} dikirim, tetapi <b>{res.unmapped.length} obat belum punya sel</b> di mesin ini ({res.unmapped.slice(0, 4).join(', ')}{res.unmapped.length > 4 ? '…' : ''}). Petakan di "Sel obat" atau siapkan manual.</p> :
      <div className="sf-form"><Field label="Mesin"><select value={f.machine_id} onChange={e => setF(x => ({ ...x, machine_id: e.target.value }))}>{machines.map(m => <option key={m.id} value={m.id}>{m.code} · {m.name}</option>)}</select></Field>
        <Field label="Nomor resep *" hint="Resep harus sudah ditelaah apoteker dan belum diserahkan."><input value={f.rx} onChange={e => setF(x => ({ ...x, rx: e.target.value }))} /></Field></div>}</Modal>;
}

/* ---------- SATUSEHAT ---------- */
const SS_TONE = { succeeded: 'ok', queued: 'info', processing: 'info', retry: 'warn', failed: 'bad', dead_letter: 'bad' };
const SS_L = { succeeded: 'Terkirim', queued: 'Antre', processing: 'Diproses', retry: 'Dicoba ulang', failed: 'Gagal', dead_letter: 'Mati (dead-letter)' };
function SatuSehat() {
  const { d, loading } = useInv('integration');
  if (loading && !d) return <Skel n={3} />;
  if (!d) return null;
  const s = d.satusehat, n = k => s.counts[k] || 0;
  return <>
    <p className="sf-co nc-callout info"><Cable size={15} /> Setiap resep yang <b>diserahkan</b> masuk antrean SATUSEHAT sebagai <b>Medication → MedicationRequest → MedicationDispense</b> (obat dikenali lewat <b>kode KFA</b> di Formularium; racikan belum dikirim).
      Pengiriman memerlukan Nomor IHS pasien &amp; dokter dan Encounter yang sudah terkirim. Antrean dikelola di <Link href="/master/satusehat">Konektor SATUSEHAT <ArrowUpRight size={12} /></Link>. <b>Belum diuji dengan sandbox SATUSEHAT</b> — penolakan layanan tampil apa adanya di bawah.</p>
    <section className="um-kpi sf-kpi">
      <Kpi I={Cable} tone={s.configured ? 'ok' : 'warn'} value={s.configured ? s.env : 'Belum'} label="Konfigurasi SATUSEHAT" sub={s.configured ? 'kredensial & ID Organisasi terisi' : 'kunci diisi pemilik di Vercel'} />
      <Kpi I={CheckCircle2} tone="ok" value={n('succeeded')} label="Resep terkirim" />
      <Kpi I={AlertTriangle} tone={n('failed') + n('dead_letter') + n('retry') ? 'warn' : 'all'} value={n('failed') + n('dead_letter') + n('retry')} label="Perlu tindakan" />
      <Kpi I={BookOpen} tone={s.kfa.with_kfa < s.kfa.total ? 'warn' : 'ok'} value={`${s.kfa.with_kfa}/${s.kfa.total}`} label="Obat aktif ber-kode KFA" /></section>
    {!s.recent.length ? <Empty I={CheckCircle2} title="Belum ada job obat">Job dibuat otomatis saat resep diserahkan ({nf(s.dispensed_30d, 0)} resep diserahkan 30 hari terakhir).</Empty> :
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Resep</th><th>Status</th><th>Percobaan</th><th>Keterangan</th></tr></thead><tbody>
        {s.recent.map(r => <tr key={r.integration_id}><td><b>{r.number || '–'}</b><br /><small className="muted">{dmyHm(r.created_at)}</small></td><td><Tag tone={SS_TONE[r.status]}>{SS_L[r.status] || r.status}</Tag></td><td>{r.attempt_count}</td>
          <td>{r.last_error_message ? <small className="ok-warn">{r.last_error_code ? `${r.last_error_code}: ` : ''}{r.last_error_message}</small> : <small className="muted">{r.processed_at ? dmyHm(r.processed_at) : 'menunggu worker'}</small>}</td></tr>)}</tbody></table></div>}
  </>;
}

/* ---------- e-Katalog ---------- */
function Ekat() {
  const { perm } = useInvCtx();
  const { d, load, loading } = useInv('ekat_status');
  const [term, setTerm] = useState('');
  const [qd, setQd] = useState('');
  useEffect(() => { const t = setTimeout(() => setQd(term.trim()), 300); return () => clearTimeout(t); }, [term]);
  const s = useInv('ekat_search', { q: qd }, { skip: !qd });
  const [imp, setImp] = useState(false);
  const [post, busy] = usePost();
  const sync = async () => { if (await post('ekat_sync', {}, r => `${r.rows} baris harga diproses dari API.`)) load(true); };
  if (loading && !d) return <Skel n={3} />;
  if (!d) return null;
  const t = d.total, c = d.coverage;
  return <>
    <p className="sf-co nc-callout info"><FileUp size={15} /> Harga acuan <b>e-Katalog LKPP</b> dipakai membandingkan harga PO (kolom pembanding di PO) dan menandai obat yang tidak tayang. Cara utama: <b>impor berkas CSV/JSON</b> hasil unduhan e-Katalog; kolom wajib kode produk &amp; harga (nama kolom dikenali otomatis).
      Kodenya dicocokkan dengan <i>kode e-Katalog</i> di atribut obat (Formularium). Sinkron API bersifat opsional dan belum diuji dengan layanan nyata.</p>
    <section className="um-kpi sf-kpi">
      <Kpi I={Boxes} tone="all" value={nf(t.rows, 0)} label="Baris harga" sub={`${nf(t.codes, 0)} kode`} />
      <Kpi I={CheckCircle2} tone="ok" value={nf(t.active, 0)} label="Masih berlaku" />
      <Kpi I={BookOpen} tone={c.with_price < c.with_code ? 'warn' : 'all'} value={`${c.with_price}/${c.with_code}`} label="Obat ber-kode punya harga acuan" />
      <Kpi I={Upload} tone="all" value={t.last_at ? dmyHm(t.last_at) : '–'} label="Impor terakhir" /></section>
    <div className="sf-tools">{perm.pengadaan.write || perm.config.write ? <button className="btn primary" onClick={() => setImp(true)}><Upload size={14} /> Impor harga</button> : null}
      {d.api.configured && (perm.pengadaan.write || perm.config.write) && <button className="btn" disabled={busy} onClick={sync}><RefreshCw size={14} /> Sinkron dari API</button>}
      <div className="field kp-search sf-grow"><Search size={16} aria-hidden="true" /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari kode, nama produk, atau penyedia…" aria-label="Cari harga e-Katalog" /></div></div>
    {qd && (s.loading && !s.d ? <Skel n={2} /> : !s.d?.rows.length ? <Empty title="Tidak ada harga cocok" /> : <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Kode</th><th>Produk</th><th>Penyedia</th><th className="r">Harga</th><th>Berlaku</th></tr></thead><tbody>
      {s.d.rows.map((r, i) => <tr key={i}><td>{r.ekatalog_code}</td><td>{r.product_name}<small className="muted"> {r.unit}</small></td><td>{r.supplier || '–'}</td><td className="r">{rp(r.price)}</td><td><small>{r.valid_from || '…'} → {r.valid_to || '…'}</small></td></tr>)}</tbody></table></div>)}
    {d.missing.length > 0 && <><h4>Obat ber-kode e-Katalog tanpa harga acuan</h4><ul className="dr-trace">{d.missing.map(m => <li key={m.code}>{m.name} <small className="muted">{m.code} · kode {m.ekatalog_code}</small></li>)}</ul></>}
    {d.imports.length > 0 && <><h4>Riwayat impor</h4><div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Waktu</th><th>Sumber</th><th>Berkas</th><th className="r">OK</th><th className="r">Ditolak</th><th>Oleh</th></tr></thead><tbody>
      {d.imports.map(i => <tr key={i.id}><td>{dmyHm(i.at)}</td><td>{i.source === 'API' ? 'API' : 'Berkas'}</td><td>{i.file_name || '–'}</td><td className="r">{i.rows_ok}</td><td className="r">{i.rows_bad}</td><td>{i.by_name || '–'}</td></tr>)}</tbody></table></div></>}
    {imp && <ImportModal onClose={() => setImp(false)} onDone={() => { setImp(false); load(true); }} />}
  </>;
}
function ImportModal({ onClose, onDone }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [pv, setPv] = useState(null);
  const [err, setErr] = useState('');
  const [post, busy] = usePost();
  const ref = useRef(null);
  const read = async e => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 5_000_000) { toast('Terlalu besar', 'Maksimal ±5 MB; pecah berkasnya.', 'warn'); return; } setName(f.name); setText(await f.text()); setPv(null); setErr(''); };
  const run = async dry => { setErr(''); const r = await post('ekat_import', { text, file_name: name, dry_run: dry }, dry ? null : x => `${x.rows} baris harga disimpan.`, e => setErr(e.message)); if (!r) return; if (dry) setPv(r); else onDone(); };
  return <Modal wide title="Impor harga e-Katalog" onClose={onClose} footer={<><button className="btn" disabled={busy || text.trim().length < 10} onClick={() => run(true)}>Pratinjau</button><button className="btn primary" disabled={busy || !pv} onClick={() => run(false)}>Simpan {pv ? `${pv.rows} baris` : ''}</button></>}>
    <div className="sf-tools"><input ref={ref} type="file" accept=".csv,.txt,.json,text/csv,application/json" onChange={read} hidden /><button className="btn" onClick={() => ref.current?.click()}><FileUp size={14} /> Pilih berkas…</button><small className="muted">{name || 'atau tempel isi berkas di bawah'}</small></div>
    <Field label="Isi berkas (CSV dipisah ; , atau tab — atau JSON)"><textarea rows={6} value={text} onChange={e => { setText(e.target.value); setPv(null); setErr(''); }} placeholder={'kode_produk;nama_produk;penyedia;harga;satuan;berlaku_mulai;berlaku_sampai\nEK-001;Paracetamol 500 mg;PBF Contoh;1.250,00;tablet;01/01/2026;31/12/2026'} /></Field>
    {err && <p className="sf-co nc-callout warn"><AlertTriangle size={15} /> {err}</p>}
    {pv && <><p className="sf-co nc-callout ok"><CheckCircle2 size={15} /> <b>{pv.rows} baris valid</b> ({pv.codes} kode){pv.bad_total ? <> · <b>{pv.bad_total} ditolak</b></> : null}. Kolom terbaca: {Object.entries(pv.columns).map(([k, v]) => `${k} ← ${v}`).join('; ')}.</p>
      {pv.bad.length > 0 && <ul className="dr-trace">{pv.bad.slice(0, 8).map(b => <li key={b.line}>Baris {b.line}: {b.reason}</li>)}</ul>}
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Kode</th><th>Produk</th><th>Penyedia</th><th className="r">Harga</th></tr></thead><tbody>{pv.sample.map((r, i) => <tr key={i}><td>{r.ekatalog_code}</td><td>{r.product_name}</td><td>{r.supplier}</td><td className="r">{rp(r.price)}</td></tr>)}</tbody></table></div></>}</Modal>;
}
