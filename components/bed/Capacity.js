'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BadgeCheck, BedDouble, CheckCircle2, ClipboardCheck, FileSpreadsheet, FileText, Info, Layers, Link2, Pencil, Plus, RefreshCw, Scale, Search, ShieldCheck, Upload } from 'lucide-react';
import { api } from '@/lib/client';
import { readXlsx } from '@/lib/room-register';
import { hashOf, parseSimkarSheet, sheetDate, summarize } from '@/lib/simkar-parse';
import { useCan } from '../Shell';
import { InfoTip, Modal, useToast } from '../ui';
import { DarkHero, STATUS } from './common';

/* SIMKAR v2 — Kapasitas & SK: baseline TT SK vs real per rincian, registri SK, staging workbook, tinjauan selisih, verifikasi fisik bed */
const nf = n => (n == null ? '–' : Number(n).toLocaleString('id-ID'));
const fd = s => (s ? new Date(String(s).length === 10 ? `${s}T00:00:00` : s).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '–');
const KIND_TONE = { regular: '', extra: 'warn', transit: 'info', temporary: 'warn', renovation: 'gray' };
const CLASS_TONE = { STANDARD: '', EXTRA: 'warn', TRANSIT: 'info', TEMPORARY: 'warn' };
const FLAG = { ok: ['Tanggal valid', 'ok'], masa_depan: ['Tanggal di masa depan', 'warn'], tidak_valid: ['Tanggal tidak valid', 'bad'], tanpa_tanggal: ['Tanpa tanggal', 'gray'], format_lain: ['Format berbeda', 'bad'] };
const VR = { valid: 'Valid & layak pakai', tidak_layak: 'Ada, tidak layak pakai', tidak_ditemukan: 'Tidak ditemukan' };
const CHECKS = [['ada', 'Bed ada secara fisik'], ['layak', 'Layak pakai (rangka, kasur, rem, pagar)'], ['label', 'Label/QR terpasang & sesuai kode'], ['lokasi', 'Lokasi sesuai kamar di sistem']];

export default function Capacity() {
  const toast = useToast();
  const cCap = useCan('svc.bed.capacity'), cMaster = useCan('master.mdi.location'), cVer = useCan('svc.bed.capacity.verify');
  const admin = cCap.write || cMaster.write, verifier = cVer.write || admin;
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('rincian');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/api/bed/capacity', 'GET', null, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { try { const t = sessionStorage.getItem('kc-tab'); if (t) setTab(t); } catch {} }, []);
  const go = t => { setTab(t); try { sessionStorage.setItem('kc-tab', t); } catch {} };

  const s = d?.summary; const open = d ? d.issues.filter(i => !i.review || i.review.status === 'ditinjau').length : 0;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const KPI = s ? [
    [Scale, 'TT sesuai SK', s.lines.sk_open, s.lines.renovation ? `+${nf(s.lines.renovation)} renovasi` : 'rincian aktif', 'all'],
    [FileSpreadsheet, 'TT real (workbook)', s.lines.real, `${s.lines.real - s.lines.sk >= 0 ? '+' : ''}${nf(s.lines.real - s.lines.sk)} vs SK`, 'gray'],
    [BedDouble, 'Bed di sistem', s.system.beds, `${nf(s.system.operational)} operasional`, 'ok'],
    [BadgeCheck, 'Terverifikasi fisik', s.system.verified, `${pct(s.system.verified, s.system.beds)}% bed sistem`, s.system.verified < s.system.beds ? 'warn' : 'ok'],
    [Layers, 'Bed non-standar', s.system.extra + s.system.transit + s.system.temporary, `tambahan ${nf(s.system.extra)} · transit ${nf(s.system.transit)}`, 'gray'],
    [AlertTriangle, 'Temuan terbuka', open, `dari ${nf(d.issues.length)} temuan`, open ? 'bad' : 'ok'],
  ] : [];
  const TABS = [['rincian', 'Rincian kapasitas', Scale], ['temuan', `Temuan selisih (${open})`, AlertTriangle], ['sk', 'Dokumen SK', FileText], ['impor', 'Impor workbook', Upload], ['verif', 'Verifikasi bed', ClipboardCheck]];

  return (
    <div className="kc">
      <DarkHero title="Kapasitas & SK" sub="SIMKAR v2 · TT SK, fisik terverifikasi, dan operasional dihitung terpisah — selisih ditinjau, tidak diputus otomatis"
        right={<button className="btn bm-hero-btn" onClick={() => { setBusy(true); load().finally(() => setBusy(false)); }} disabled={busy}><RefreshCw size={16} /> Muat ulang</button>} />
      <section className="um-kpi kc-kpi" aria-label="Ringkasan kapasitas">
        {!s && [0, 1, 2, 3, 4, 5].map(i => <div key={i} className="um-k kc-skel" />)}
        {KPI.map(([I, l, v, sub, tone], i) => (
          <button key={l} type="button" className={`um-k t-${tone}`} style={{ '--i': i }} onClick={() => go(i === 5 ? 'temuan' : i === 3 ? 'verif' : i === 1 ? 'impor' : 'rincian')}>
            <span className="um-k-ico"><I size={18} aria-hidden="true" /></span><b>{nf(v)}</b><span>{l}</span><small>{sub}</small></button>))}
      </section>
      {s && <p className="kc-note"><Info size={14} aria-hidden="true" /> BOR resmi dihitung dari sensus harian per pasien. Angka &quot;terisi&quot; pada workbook adalah snapshot agregat billing dan tidak dipakai sebagai BOR resmi.</p>}
      <nav className="kc-tabs" role="tablist" aria-label="Bagian kapasitas">
        {TABS.map(([k, l, I]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => go(k)}><I size={15} aria-hidden="true" /> {l}</button>)}
      </nav>
      {!d ? <div className="card kc-empty">Memuat data kapasitas…</div> : <>
        {tab === 'rincian' && <Lines d={d} admin={admin} reload={load} />}
        {tab === 'temuan' && <Issues d={d} admin={admin} reload={load} />}
        {tab === 'sk' && <SkList d={d} admin={admin} reload={load} />}
        {tab === 'impor' && <Imports admin={admin} reload={load} />}
        {tab === 'verif' && <Verify d={d} admin={admin} verifier={verifier} reload={load} />}
      </>}
    </div>
  );
}

/* ---------- Rincian kapasitas per unit ---------- */
function Lines({ d, admin, reload }) {
  const toast = useToast();
  const [ed, setEd] = useState(null); const [qq, setQ] = useState('');
  const wardStat = useMemo(() => new Map(d.wards.map(w => [w.ward_id, w])), [d.wards]);
  const groups = useMemo(() => {
    const m = new Map(); const k = qq.trim().toLowerCase();
    for (const l of d.lines) {
      if (k && !`${l.unit_name} ${l.line_name} ${l.ward_name || ''}`.toLowerCase().includes(k)) continue;
      m.set(l.unit_name, [...(m.get(l.unit_name) || []), l]);
    }
    return [...m.entries()];
  }, [d.lines, qq]);
  const map = async (l, ward) => { try { await api('/api/bed/capacity', 'POST', { action: 'line_map', line_id: l.line_id, ward_id: ward || null }); toast('Tautan ruangan disimpan', `${l.line_name} → ${d.wards.find(w => w.ward_id === ward)?.name || 'tanpa ruangan'}`); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return (
    <section className="kc-sec">
      <div className="kc-tools">
        <div className="field kp-search"><Search size={18} aria-hidden="true" /><input placeholder="Cari unit, rincian, atau ruangan…" value={qq} onChange={e => setQ(e.target.value)} aria-label="Cari rincian" /></div>
        {admin && <button className="btn primary" onClick={() => setEd({ kind: 'regular' })}><Plus size={16} /> Tambah rincian</button>}
      </div>
      {!groups.length && <div className="card kc-empty">Tidak ada rincian yang cocok.</div>}
      {groups.map(([unit, ls]) => {
        const sk = ls.reduce((n, l) => n + (l.sk_count || 0), 0), real = ls.reduce((n, l) => n + (l.real_count || 0), 0);
        return (
          <article key={unit} className="card kc-unit">
            <header><h3>{unit}</h3><span className="kc-sum"><b>{nf(sk)}</b> SK <i>·</i> <b>{nf(real)}</b> real{real !== sk && <em className={real > sk ? 'up' : 'down'}>{real > sk ? '+' : ''}{real - sk}</em>}</span></header>
            {ls.map(l => {
              const w = l.ward_id && wardStat.get(l.ward_id); const diff = l.sk_count != null && l.real_count != null ? l.real_count - l.sk_count : null;
              return (
                <div key={l.line_id} className={`kc-line${l.kind === 'renovation' ? ' off' : ''}`}>
                  <div className="kc-name"><b>{l.line_name}</b>
                    <small>{l.kind !== 'regular' && <span className={`kc-pill t-${KIND_TONE[l.kind]}`}>{d.kinds[l.kind]}</span>}{l.note && <span className="muted">{l.note}</span>}{l.updated_by_nama && <span className="muted">diubah {l.updated_by_nama}</span>}</small></div>
                  <div className="kc-nums" aria-label="Jumlah tempat tidur">
                    <span><small>SK</small><b className={l.sk_count == null ? 'nil' : ''}>{l.sk_count == null ? 'kosong' : l.sk_count}</b></span>
                    <span><small>Real</small><b>{nf(l.real_count)}</b></span>
                    <span><small>Δ</small><b className={diff ? (diff > 0 ? 'up' : 'down') : ''}>{diff == null ? '–' : `${diff > 0 ? '+' : ''}${diff}`}</b></span>
                  </div>
                  <div className="kc-map">
                    {admin && l.kind !== 'renovation' ? <label className="kc-sel"><Link2 size={14} aria-hidden="true" />
                      <select value={l.ward_id || ''} onChange={e => map(l, e.target.value)} aria-label={`Ruangan untuk ${l.line_name}`}>
                        <option value="">Belum ditautkan</option>{d.wards.map(x => <option key={x.ward_id} value={x.ward_id}>{x.name} · {x.building_name}</option>)}</select></label>
                      : <span className="muted small">{l.ward_name || (l.kind === 'renovation' ? 'Ditutup' : 'Belum ditautkan')}</span>}
                    {w && <small className="kc-sys"><BedDouble size={12} /> {nf(w.beds)} bed sistem · <BadgeCheck size={12} /> {nf(w.verified)} terverifikasi</small>}
                  </div>
                  {admin && <button className="icon-btn" onClick={() => setEd(l)} aria-label={`Ubah ${l.line_name}`} title="Ubah rincian"><Pencil size={16} /></button>}
                </div>);
            })}
          </article>);
      })}
      {ed && <LineForm d={d} init={ed} onClose={() => setEd(null)} onDone={() => { setEd(null); reload(); }} />}
    </section>
  );
}

function LineForm({ d, init, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ unit_name: '', line_name: '', sk_count: '', real_count: '', kind: 'regular', note: '', ward_id: '', sk_id: '', ...init, sk_count: init.sk_count ?? '', real_count: init.real_count ?? '', ward_id: init.ward_id || '', sk_id: init.sk_id || '' });
  const [busy, setBusy] = useState(false); const [why, setWhy] = useState('');
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const units = [...new Set(d.lines.map(l => l.unit_name))];
  async function save() {
    setBusy(true);
    try { await api('/api/bed/capacity', 'POST', { action: 'line', ...f }); toast('Rincian disimpan', `${f.unit_name} › ${f.line_name}`); onDone(); } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
    setBusy(false);
  }
  async function off() {
    setBusy(true);
    try { await api('/api/bed/capacity', 'POST', { action: 'line_off', line_id: f.line_id, reason: why }); toast('Rincian dinonaktifkan', f.line_name); onDone(); } catch (e) { toast('Gagal', e.message, 'danger'); }
    setBusy(false);
  }
  return (
    <Modal title={f.line_id ? 'Ubah rincian kapasitas' : 'Tambah rincian kapasitas'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={busy}>Simpan</button></>}>
      <div className="kc-form">
        <label>Unit<input list="kc-units" value={f.unit_name} onChange={e => set('unit_name', e.target.value)} placeholder="mis. MAWAR MERAH PUTIH" /><datalist id="kc-units">{units.map(u => <option key={u} value={u} />)}</datalist></label>
        <label>Nama rincian<input value={f.line_name} onChange={e => set('line_name', e.target.value)} placeholder="mis. Lt 2 · HCU" /></label>
        <div className="kc-2">
          <label>TT sesuai SK<input type="number" min="0" inputMode="numeric" value={f.sk_count} onChange={e => set('sk_count', e.target.value)} placeholder="kosong" /></label>
          <label>TT real (hasil hitung)<input type="number" min="0" inputMode="numeric" value={f.real_count} onChange={e => set('real_count', e.target.value)} placeholder="kosong" /></label>
        </div>
        <p className="muted small">Biarkan kosong bila memang tidak ada angka di sumber — kosong tidak sama dengan nol.</p>
        <label>Jenis<select value={f.kind} onChange={e => set('kind', e.target.value)}>{Object.entries(d.kinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Ruangan di Master Lokasi<select value={f.ward_id} onChange={e => set('ward_id', e.target.value)}><option value="">Belum ditautkan</option>{d.wards.map(w => <option key={w.ward_id} value={w.ward_id}>{w.name} · {w.building_name}</option>)}</select></label>
        <label>Dasar SK<select value={f.sk_id} onChange={e => set('sk_id', e.target.value)}><option value="">Belum dikaitkan</option>{d.sks.map(s => <option key={s.sk_id} value={s.sk_id}>{s.document_no}</option>)}</select></label>
        <label>Catatan<textarea rows={2} value={f.note} onChange={e => set('note', e.target.value)} /></label>
        {f.line_id && <details className="kc-danger"><summary>Nonaktifkan rincian</summary>
          <input value={why} onChange={e => setWhy(e.target.value)} placeholder="Alasan (mis. digabung ke rincian lain)" aria-label="Alasan penonaktifan" />
          <button className="btn danger" onClick={off} disabled={busy}>Nonaktifkan</button></details>}
      </div>
    </Modal>
  );
}

/* ---------- Temuan selisih ---------- */
function Issues({ d, admin, reload }) {
  const [f, setF] = useState('open'); const [rv, setRv] = useState(null);
  const list = d.issues.filter(i => (f === 'open' ? !i.review || i.review.status === 'ditinjau' : f === 'done' ? i.review && i.review.status !== 'ditinjau' : true));
  const ICON = { warn: AlertTriangle, info: Info };
  return (
    <section className="kc-sec">
      <div className="kc-tools">
        <div className="seg" role="tablist" aria-label="Status temuan">{[['open', 'Perlu tindak lanjut'], ['done', 'Sudah diputuskan'], ['all', 'Semua']].map(([k, l]) => <button key={k} role="tab" aria-selected={f === k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{l}</button>)}</div>
        <InfoTip label="Tentang temuan">Temuan dihitung ulang dari data terkini. Bila angka berubah, temuan lama otomatis diganti temuan baru dan perlu ditinjau lagi. Tidak ada temuan yang ditutup otomatis.</InfoTip>
      </div>
      {!list.length && <div className="card kc-empty"><CheckCircle2 size={28} /> Tidak ada temuan pada filter ini.</div>}
      <div className="kc-issues">
        {list.map(i => { const I = ICON[i.level] || Info; return (
          <article key={i.key} className={`card kc-issue l-${i.level}`}>
            <span className="kc-ic"><I size={18} aria-hidden="true" /></span>
            <div className="kc-it"><small className="muted">{i.unit ? `${i.unit} › ${i.line}` : i.ward || 'Seluruh rumah sakit'}</small><b>{i.title}</b><p>{i.detail}</p>
              {i.review && <p className={`kc-rv r-${i.review.status}`}><ShieldCheck size={13} /> {d.review_status[i.review.status]}{i.review.actor_nama && ` · ${i.review.actor_nama}`} · {fd(i.review.updated_at)}{i.review.note && <> — {i.review.note}</>}</p>}</div>
            {admin && <button className="btn" onClick={() => setRv(i)}>{i.review ? 'Ubah' : 'Tinjau'}</button>}
          </article>); })}
      </div>
      {rv && <ReviewForm d={d} issue={rv} onClose={() => setRv(null)} onDone={() => { setRv(null); reload(); }} />}
    </section>
  );
}
function ReviewForm({ d, issue, onClose, onDone }) {
  const toast = useToast();
  const [st, setSt] = useState(issue.review?.status || 'ditinjau'); const [note, setNote] = useState(issue.review?.note || ''); const [busy, setBusy] = useState(false);
  async function save(status = st) {
    setBusy(true);
    try { await api('/api/bed/capacity', 'POST', { action: 'review', key: issue.key, status, note }); toast('Tinjauan disimpan', issue.title); onDone(); } catch (e) { toast('Gagal', e.message, 'danger'); }
    setBusy(false);
  }
  return (
    <Modal title="Tinjau temuan" onClose={onClose} footer={<>{issue.review && <button className="btn" onClick={() => save('buka')} disabled={busy}>Buka kembali</button>}<button className="btn primary" onClick={() => save()} disabled={busy}>Simpan</button></>}>
      <div className="kc-form">
        <div className="kc-quote"><b>{issue.title}</b><span className="muted small">{issue.detail}</span></div>
        <div className="kc-choice" role="radiogroup" aria-label="Keputusan">
          {Object.entries(d.review_status).map(([k, v]) => <label key={k} className={st === k ? 'on' : ''}><input type="radio" name="kc-st" checked={st === k} onChange={() => setSt(k)} /> {v}</label>)}
        </div>
        <label>Dasar keputusan / tindak lanjut<textarea rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="mis. Hasil inventarisasi 12 Des: 2 bed tambahan disetujui Nota Dinas No. …" /></label>
        {st !== 'ditinjau' && <p className="muted small">Wajib diisi minimal 10 karakter untuk keputusan diterima/diselesaikan.</p>}
      </div>
    </Modal>
  );
}

/* ---------- Dokumen SK ---------- */
function SkList({ d, admin, reload }) {
  const [ed, setEd] = useState(null);
  const sum = d.lines.reduce((n, l) => n + (l.sk_count || 0), 0);
  return (
    <section className="kc-sec">
      <div className="kc-tools"><p className="muted small kc-grow">Registri SK Direktur tentang jumlah tempat tidur. Total rincian saat ini <b>{nf(sum)} TT</b>.</p>
        {admin && <button className="btn primary" onClick={() => setEd({ is_active: true })}><Plus size={16} /> Daftarkan SK</button>}</div>
      {!d.sks.length && <div className="card kc-empty"><FileText size={28} /> Belum ada SK kapasitas terdaftar. Daftarkan SK yang berlaku agar TT SK dapat ditelusuri ke dokumen resmi.</div>}
      <div className="kc-sks">
        {d.sks.map(s => { const now = s.is_active && String(s.effective_from).slice(0, 10) <= d.today && (!s.effective_to || String(s.effective_to).slice(0, 10) >= d.today); return (
          <article key={s.sk_id} className={`card kc-sk${now ? ' on' : ''}`}>
            <header><FileText size={18} /><div><b>{s.document_no}</b><small className="muted">{s.title || 'SK kapasitas tempat tidur'}</small></div>
              <span className={`kc-pill t-${now ? 'ok' : 'gray'}`}>{now ? 'Berlaku' : s.is_active ? 'Belum/tidak berlaku' : 'Nonaktif'}</span></header>
            <dl><div><dt>Berlaku</dt><dd>{fd(s.effective_from)} – {s.effective_to ? fd(s.effective_to) : 'sekarang'}</dd></div><div><dt>Jumlah TT</dt><dd>{nf(s.total_tt)}{s.total_tt != null && s.total_tt !== sum && <em className="down"> ≠ rincian {nf(sum)}</em>}</dd></div>
              {s.attachment_ref && <div><dt>Lampiran</dt><dd>{s.attachment_ref}</dd></div>}</dl>
            {admin && <button className="btn" onClick={() => setEd(s)}><Pencil size={14} /> Ubah</button>}
          </article>); })}
      </div>
      {ed && <SkForm init={ed} onClose={() => setEd(null)} onDone={() => { setEd(null); reload(); }} />}
    </section>
  );
}
function SkForm({ init, onClose, onDone }) {
  const toast = useToast();
  const d10 = v => (v ? String(v).slice(0, 10) : '');
  const [f, setF] = useState({ document_no: '', title: '', note: '', attachment_ref: '', ...init, sk_date: d10(init.sk_date), effective_from: d10(init.effective_from), effective_to: d10(init.effective_to), total_tt: init.total_tt ?? '' });
  const [busy, setBusy] = useState(false); const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  async function save() {
    setBusy(true);
    try { await api('/api/bed/capacity', 'POST', { action: 'sk', ...f }); toast('SK disimpan', f.document_no); onDone(); } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
    setBusy(false);
  }
  return (
    <Modal title={f.sk_id ? 'Ubah SK kapasitas' : 'Daftarkan SK kapasitas'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={busy}>Simpan</button></>}>
      <div className="kc-form">
        <label>Nomor SK<input value={f.document_no} onChange={e => set('document_no', e.target.value)} placeholder="mis. 188/xxx/438.6.6/2026" /></label>
        <label>Judul<input value={f.title} onChange={e => set('title', e.target.value)} placeholder="Penetapan jumlah tempat tidur rawat inap" /></label>
        <div className="kc-2"><label>Tanggal SK<input type="date" value={f.sk_date} onChange={e => set('sk_date', e.target.value)} /></label>
          <label>Jumlah TT<input type="number" min="0" inputMode="numeric" value={f.total_tt} onChange={e => set('total_tt', e.target.value)} /></label></div>
        <div className="kc-2"><label>Berlaku mulai<input type="date" value={f.effective_from} onChange={e => set('effective_from', e.target.value)} /></label>
          <label>Berlaku sampai<input type="date" value={f.effective_to} onChange={e => set('effective_to', e.target.value)} /></label></div>
        <label>Referensi lampiran<input value={f.attachment_ref} onChange={e => set('attachment_ref', e.target.value)} placeholder="nomor arsip / lokasi berkas" /></label>
        <label>Catatan<textarea rows={2} value={f.note} onChange={e => set('note', e.target.value)} /></label>
        <label className="kc-check"><input type="checkbox" checked={f.is_active !== false} onChange={e => set('is_active', e.target.checked)} /> Aktif</label>
      </div>
    </Modal>
  );
}

/* ---------- Impor workbook (staging) ---------- */
function parseBook(name, sheets) {
  return Object.entries(sheets).map(([sheet, rows]) => {
    const p = parseSimkarSheet(rows); const sm = summarize(p);
    let { date, flag } = sheetDate(sheet);
    if (/master/i.test(sheet)) { date = null; flag = 'tanpa_tanggal'; }
    if (p.lines && p.resume.sk == null) flag = 'format_lain';
    const lines = p.units.flatMap(u => u.lines.map(l => ({ row: l.row, unit: u.unit, label: l.label, kind: l.kind, sk: l.sk, real: l.real, note: l.note, utils: l.utils,
      occupied: l.utils.reduce((n, x) => n + Object.values(x.occ).reduce((a, v) => a + v, 0), 0) })));
    return { sheet, date, flag, hash: hashOf({ u: p.units, r: p.resume }), summary: sm, resume: p.resume, lines, n: p.lines, pick: flag === 'ok' || flag === 'tanpa_tanggal' };
  }).filter(s => s.n);
}
function Imports({ admin, reload }) {
  const toast = useToast();
  const [list, setList] = useState(null); const [book, setBook] = useState(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [det, setDet] = useState(null); const [all, setAll] = useState(false);
  const load = useCallback(() => api('/api/bed/capacity?view=snapshots', 'GET', null, { background: true }).then(setList).catch(() => setList([])), []);
  useEffect(() => { load(); }, [load]);
  async function pick(file) {
    if (!file) return; setErr('');
    try { const sheets = parseBook(file.name, readXlsx(await file.arrayBuffer())); if (!sheets.length) throw new Error('Tidak ditemukan blok SIMKAR (NAMA RUANG / RINCIAN / JUMLAH SESUAI SK) di berkas ini.'); setBook({ name: file.name, sheets }); }
    catch (e) { setBook(null); setErr(e.message || 'Berkas tidak dapat dibaca.'); }
  }
  async function send() {
    const sel = book.sheets.filter(s => s.pick); if (!sel.length) return;
    setBusy(true); let ins = 0, dup = 0;
    try {
      for (let i = 0; i < sel.length; i += 8) {
        const r = await api('/api/bed/capacity', 'POST', { action: 'import', file_name: book.name, sheets: sel.slice(i, i + 8).map(({ pick: _p, n: _n, ...x }) => x) });
        ins += r.inserted; dup += r.duplicate;
      }
      toast('Impor selesai', `${ins} sheet masuk staging${dup ? ` · ${dup} sudah pernah diimpor` : ''}`); setBook(null); load(); reload();
    } catch (e) { toast('Impor gagal', e.message, 'danger'); }
    setBusy(false);
  }
  async function baseline(s) {
    if (!window.confirm(`Jadikan sheet ${s.sheet_name} sebagai baseline rincian? Rincian yang pernah diubah admin tidak akan ditimpa.`)) return;
    try { const r = await api('/api/bed/capacity', 'POST', { action: 'baseline', snapshot_id: s.snapshot_id }); toast('Baseline diperbarui', `${r.added} rincian baru · ${r.updated} diperbarui · ${r.kept} dipertahankan (diubah admin)`); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const trend = (list || []).filter(s => s.date_flag === 'ok' && s.summary?.occupied != null).slice(0, 30).reverse();
  const max = Math.max(1, ...trend.map(s => s.summary.real || 0));
  return (
    <section className="kc-sec">
      {admin && <div className="card kc-drop">
        <FileSpreadsheet size={28} aria-hidden="true" />
        <div className="kc-grow"><b>Impor workbook SIMKAR (.xlsx)</b><p className="muted small">Setiap sheet dibaca di perangkat Anda lalu disimpan sebagai <b>staging</b> beserta nama sheet & nomor baris sumber. Data tidak langsung mengubah kapasitas; gunakan &quot;Jadikan baseline&quot; setelah ditinjau. Sheet yang sama tidak akan tergandakan.</p></div>
        <label className="btn primary kc-file"><Upload size={16} /> Pilih berkas<input type="file" accept=".xlsx" onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} /></label>
        {err && <p className="kc-err">{err}</p>}
      </div>}
      {book && <div className="card kc-book">
        <header><b>{book.name}</b><span className="muted small">{book.sheets.length} sheet terbaca · {book.sheets.filter(s => s.pick).length} dipilih</span>
          <button className="link" onClick={() => setBook(b => ({ ...b, sheets: b.sheets.map(s => ({ ...s, pick: true })) }))}>Pilih semua</button></header>
        <div className="kc-sheets">
          {book.sheets.map((s, i) => { const [fl, tn] = FLAG[s.flag]; return (
            <label key={s.sheet} className={`kc-sheet${s.pick ? ' on' : ''}`}>
              <input type="checkbox" checked={s.pick} onChange={e => setBook(b => ({ ...b, sheets: b.sheets.map((x, j) => (j === i ? { ...x, pick: e.target.checked } : x)) }))} />
              <span className="kc-grow"><b>{s.sheet}</b><small>{s.date ? fd(s.date) : '—'} · {s.n} rincian · SK {nf(s.summary.sk)} / real {nf(s.summary.real)}{s.resume.sk != null && ` · resume ${nf(s.resume.sk)}`}</small></span>
              <span className={`kc-pill t-${tn}`}>{fl}</span>
            </label>); })}
        </div>
        <footer><button className="btn" onClick={() => setBook(null)}>Batal</button><button className="btn primary" onClick={send} disabled={busy || !book.sheets.some(s => s.pick)}>{busy ? 'Mengimpor…' : 'Simpan ke staging'}</button></footer>
      </div>}
      {trend.length > 1 && <div className="card kc-trend"><header><b>Terisi per snapshot</b><small className="muted">agregat billing per sheet — bukan BOR resmi</small></header>
        <div className="kc-bars">{trend.map(s => <span key={s.snapshot_id} title={`${s.sheet_name}: terisi ${nf(s.summary.occupied)} dari real ${nf(s.summary.real)}`}><i style={{ height: `${Math.min(100, (s.summary.occupied / max) * 100)}%` }} /><small>{s.label_date?.slice(8, 10)}/{s.label_date?.slice(5, 7)}</small></span>)}</div></div>}
      <div className="card kc-hist">
        <header><b>Riwayat staging</b><small className="muted">{list ? `${list.length} sheet` : 'memuat…'}</small></header>
        {list && !list.length && <p className="muted small kc-pad">Belum ada sheet yang diimpor.</p>}
        {(list || []).slice(0, all ? undefined : 10).map(s => { const [fl, tn] = FLAG[s.date_flag] || FLAG.tanpa_tanggal; return (
          <div key={s.snapshot_id} className="kc-snap">
            <button type="button" className="kc-grow kc-snapbtn" onClick={() => setDet(s)}><b>{s.sheet_name}</b><small>{s.label_date ? fd(s.label_date) : 'tanpa tanggal'} · SK {nf(s.summary?.sk)} · real {nf(s.summary?.real)} · terisi {nf(s.summary?.occupied)} · {s.line_count} baris</small></button>
            <span className={`kc-pill t-${tn}`}>{fl}</span>
            {admin && s.date_flag === 'ok' && <button className="btn" onClick={() => baseline(s)}>Jadikan baseline</button>}
          </div>); })}
        {list && list.length > 10 && <button className="link kc-more" onClick={() => setAll(x => !x)}>{all ? 'Tampilkan 10 terbaru' : `Tampilkan semua (${list.length})`}</button>}
      </div>
      {det && <SnapDetail id={det.snapshot_id} title={det.sheet_name} onClose={() => setDet(null)} />}
    </section>
  );
}
function SnapDetail({ id, title, onClose }) {
  const [d, setD] = useState(null);
  useEffect(() => { api(`/api/bed/capacity?view=snapshot&id=${id}`).then(setD).catch(() => setD({ rows: [] })); }, [id]);
  return (
    <Modal title={`Sheet ${title}`} onClose={onClose} wide>
      {!d ? <p className="muted">Memuat…</p> : <div className="kc-rows">
        <p className="muted small">Nilai asli dari workbook beserta nomor baris sumber. Kosong ditampilkan sebagai &quot;kosong&quot;, bukan nol.</p>
        {d.rows.map(r => <div key={r.row_id} className="kc-r"><span className="mono muted">#{r.source_row}</span><span className="kc-grow"><b>{r.line_name}</b><small>{r.unit_name}{r.note && ` · ${r.note}`}</small></span>
          <span className="kc-rn">SK <b>{r.sk_count == null ? 'kosong' : nf(r.sk_count)}</b></span><span className="kc-rn">Real <b>{nf(r.real_count)}</b></span><span className="kc-rn">Terisi <b>{nf(r.occupied)}</b></span></div>)}
      </div>}
    </Modal>
  );
}

/* ---------- Verifikasi fisik & klasifikasi bed ---------- */
function Verify({ d, admin, verifier, reload }) {
  const toast = useToast();
  const [ward, setWard] = useState(''); const [beds, setBeds] = useState(null); const [sel, setSel] = useState([]); const [vf, setVf] = useState(false); const [cl, setCl] = useState(null); const [f, setF] = useState('all');
  useEffect(() => { try { const w = localStorage.getItem('kc-ward'); if (w && d.wards.some(x => x.ward_id === w)) setWard(w); } catch {} }, [d.wards]);
  const load = useCallback(() => { if (!ward) return setBeds(null); api(`/api/bed/capacity?view=beds&ward=${ward}`, 'GET', null, { background: true }).then(setBeds).catch(e => toast('Gagal memuat bed', e.message, 'danger')); }, [ward, toast]);
  useEffect(() => { setSel([]); load(); try { if (ward) localStorage.setItem('kc-ward', ward); } catch {} }, [ward, load]);
  const shown = (beds || []).filter(b => (f === 'todo' ? !b.verified_at : f === 'done' ? b.verified_at : true));
  const w = d.wards.find(x => x.ward_id === ward);
  return (
    <section className="kc-sec">
      <div className="kc-tools">
        <label className="kc-sel kc-grow"><BedDouble size={15} aria-hidden="true" /><select value={ward} onChange={e => setWard(e.target.value)} aria-label="Pilih ruangan">
          <option value="">Pilih ruangan untuk diverifikasi…</option>{d.wards.map(x => <option key={x.ward_id} value={x.ward_id}>{x.name} · {x.building_name} ({x.verified}/{x.beds})</option>)}</select></label>
        {beds && <div className="seg" role="tablist" aria-label="Filter verifikasi">{[['all', 'Semua'], ['todo', 'Belum'], ['done', 'Sudah']].map(([k, l]) => <button key={k} role="tab" aria-selected={f === k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{l}</button>)}</div>}
      </div>
      {!ward && <div className="card kc-empty"><ClipboardCheck size={28} /> Pilih ruangan. Kepala ruang/tim inventarisasi memeriksa setiap bed (ada, layak pakai, label/QR sesuai) lalu mencatat hasilnya di sini.</div>}
      {w && beds && <div className="card kc-wbar">
        <div className="kc-prog"><span style={{ width: `${w.beds ? (w.verified / w.beds) * 100 : 0}%` }} /></div>
        <small><b>{nf(beds.filter(b => b.verified_at).length)}</b> dari {nf(beds.length)} bed terverifikasi · tambahan {nf(w.extra)} · transit {nf(w.transit)} · sementara {nf(w.temporary)}</small>
        {verifier && <label className="kc-check"><input type="checkbox" checked={shown.length > 0 && shown.every(b => sel.includes(b.bed_id))} onChange={e => setSel(e.target.checked ? shown.map(b => b.bed_id) : [])} /> Pilih semua</label>}
      </div>}
      {beds && !beds.length && <div className="card kc-empty">Ruangan ini belum memiliki bed individual. Tambahkan kamar & bed di Master Lokasi.</div>}
      <div className="kc-beds">
        {shown.map(b => (
          <article key={b.bed_id} className={`card kc-bed${sel.includes(b.bed_id) ? ' sel' : ''}${b.verified_at ? ' ok' : ''}`}>
            {verifier && <input type="checkbox" checked={sel.includes(b.bed_id)} onChange={e => setSel(x => (e.target.checked ? [...x, b.bed_id] : x.filter(y => y !== b.bed_id)))} aria-label={`Pilih ${b.code}`} />}
            <div className="kc-grow"><b>{b.label || b.code}</b><small className="mono muted">{b.code}</small>
              <small className="kc-tags"><span className={`bs-text ${STATUS[b.status]?.cls}`}>{STATUS[b.status]?.label}</span>
                {b.bed_class !== 'STANDARD' && <span className={`kc-pill t-${CLASS_TONE[b.bed_class]}`}>{d.classes[b.bed_class]}{b.class_to && ` s.d. ${fd(b.class_to)}`}</span>}
                {b.verified_at ? <span className="kc-pill t-ok"><BadgeCheck size={11} /> {fd(b.verified_at)}</span> : b.last_result && b.last_result !== 'valid' ? <span className="kc-pill t-bad">{VR[b.last_result]}</span> : <span className="kc-pill t-gray">Belum diverifikasi</span>}</small></div>
            {admin && <button className="icon-btn" onClick={() => setCl(b)} aria-label={`Klasifikasi ${b.code}`} title="Klasifikasi bed"><Layers size={16} /></button>}
          </article>))}
      </div>
      {verifier && sel.length > 0 && <div className="ax-save kc-save"><span><b>{sel.length}</b> bed dipilih</span><button className="btn" onClick={() => setSel([])}>Batal</button><button className="btn primary" onClick={() => setVf(true)}><ClipboardCheck size={16} /> Catat verifikasi</button></div>}
      {vf && <VerifyForm ids={sel} onClose={() => setVf(false)} onDone={() => { setVf(false); setSel([]); load(); reload(); }} />}
      {cl && <ClassForm d={d} bed={cl} onClose={() => setCl(null)} onDone={() => { setCl(null); load(); reload(); toast('Klasifikasi disimpan', cl.label || cl.code); }} />}
    </section>
  );
}
function VerifyForm({ ids, onClose, onDone }) {
  const toast = useToast();
  const [res, setRes] = useState('valid'); const [ck, setCk] = useState({ ada: true, layak: true, label: true, lokasi: true }); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await api('/api/bed/capacity', 'POST', { action: 'verify', bed_ids: ids, result: res, checklist: ck, note }); toast('Verifikasi tercatat', `${ids.length} bed · ${VR[res]}`); onDone(); } catch (e) { toast('Gagal', e.message, 'danger'); }
    setBusy(false);
  }
  return (
    <Modal title={`Verifikasi fisik ${ids.length} bed`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={busy}>Simpan hasil</button></>}>
      <div className="kc-form">
        <div className="kc-choice" role="radiogroup" aria-label="Hasil verifikasi">
          {Object.entries(VR).map(([k, v]) => <label key={k} className={res === k ? 'on' : ''}><input type="radio" name="kc-vr" checked={res === k} onChange={() => setRes(k)} /> {v}</label>)}
        </div>
        <fieldset className="kc-cks"><legend>Daftar periksa</legend>
          {CHECKS.map(([k, l]) => <label key={k} className="kc-check"><input type="checkbox" checked={!!ck[k]} onChange={e => setCk(x => ({ ...x, [k]: e.target.checked }))} /> {l}</label>)}</fieldset>
        <label>Temuan / catatan<textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder={res === 'valid' ? 'opsional' : 'wajib: jelaskan kondisi bed'} /></label>
        <p className="muted small">Hanya hasil &quot;Valid & layak pakai&quot; yang dihitung sebagai kapasitas fisik terverifikasi. Status operasional bed (tersedia/ditutup) tetap diatur di Denah Bed.</p>
      </div>
    </Modal>
  );
}
function ClassForm({ d, bed, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ bed_class: bed.bed_class || 'STANDARD', class_from: '', class_to: bed.class_to || '', class_ref: '' }); const [busy, setBusy] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  async function save() {
    setBusy(true);
    try { await api(`/api/bed/beds/${bed.bed_id}`, 'POST', { action: 'classify', ...f }); onDone(); } catch (e) { toast('Gagal', e.message, 'danger'); }
    setBusy(false);
  }
  return (
    <Modal title={`Klasifikasi ${bed.label || bed.code}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={busy}>Simpan</button></>}>
      <div className="kc-form">
        <div className="kc-choice" role="radiogroup" aria-label="Klasifikasi">
          {Object.entries(d.classes).map(([k, v]) => <label key={k} className={f.bed_class === k ? 'on' : ''}><input type="radio" name="kc-cl" checked={f.bed_class === k} onChange={() => set('bed_class', k)} /> {v}</label>)}
        </div>
        {f.bed_class !== 'STANDARD' && <>
          <div className="kc-2"><label>Berlaku mulai<input type="date" value={f.class_from} onChange={e => set('class_from', e.target.value)} /></label>
            <label>Berlaku sampai{f.bed_class === 'TEMPORARY' && ' (wajib)'}<input type="date" value={f.class_to} onChange={e => set('class_to', e.target.value)} /></label></div>
          <label>Dasar aktivasi<input value={f.class_ref} onChange={e => set('class_ref', e.target.value)} placeholder="nomor persetujuan / nota dinas / SK" /></label>
        </>}
        <p className="muted small">Klasifikasi terpisah dari status bed. Renovasi dicatat dengan menutup bed (status Ditutup) di Denah Bed, bukan sebagai klasifikasi.</p>
      </div>
    </Modal>
  );
}
