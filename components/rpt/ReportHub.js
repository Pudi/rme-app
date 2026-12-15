'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChartColumn, RefreshCw, Download, Printer, Lock, LockOpen, ArrowLeft, Info, ShieldCheck, TriangleAlert, ExternalLink, Search, PencilLine, ChevronRight } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '@/components/ui';
import Icon from '@/components/Icon';
import { CHANNELS, AGE_BANDS } from '@/lib/report-const';

/* Laporan & Statistik (v0.92.0) — hub laporan modular per kelompok pengguna (RM, PPA, Manajemen). */
const DAY = 864e5;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const addD = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const monthEnd = ym => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
function preset(p) {
  const t = today();
  if (p === 'month') return [`${t.slice(0, 8)}01`, t];
  if (p === 'last') { const [y, m] = t.split('-').map(Number); const ym = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; return [`${ym}-01`, monthEnd(ym)]; }
  if (p === 'week') { const d = new Date(`${t}T00:00:00Z`); const dow = (d.getUTCDay() + 6) % 7; const mon = addD(t, -dow - 7); return [mon, addD(mon, 6)]; }
  if (p === 'year') return [`${t.slice(0, 4)}-01-01`, t];
  return [`${t.slice(0, 8)}01`, t];
}
const PRESETS = [['month', 'Bulan ini'], ['last', 'Bulan lalu'], ['week', 'Minggu lalu'], ['year', 'Tahun ini']];
const fmt = (v, c = {}) => {
  if (v == null || v === '') return '—';
  if (typeof v === 'number') return c.money ? v.toLocaleString('id-ID', { maximumFractionDigits: 0 }) : v.toLocaleString('id-ID', { maximumFractionDigits: 1 });
  return String(v);
};
const fmtDate = d => new Date(`${d}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

export default function ReportHub() {
  const toast = useToast();
  const router = useRouter();
  const sp = useSearchParams();
  const [cat, setCat] = useState(null);
  const [qtext, setQtext] = useState('');
  const g = sp.get('g'), code = sp.get('r');
  const group = cat?.groups.find(x => x.key === g) || cat?.groups[0];
  const list = useMemo(() => (cat?.reports || []).filter(r => r.group === group?.key && (!qtext || r.title.toLowerCase().includes(qtext.toLowerCase()))), [cat, group, qtext]);
  const def = code && cat?.reports.find(r => r.code === code && r.group === group?.key);

  useEffect(() => { api('/api/laporan').then(setCat).catch(e => toast('Gagal memuat katalog laporan', e.message, 'danger')); }, [toast]);
  const go = useCallback((gk, rc) => router.replace(`/laporan?g=${gk}${rc ? `&r=${rc}` : ''}`, { scroll: false }), [router]);

  if (!cat) return <div className="rp"><div className="card rp-skel" aria-busy="true">Memuat katalog laporan…</div></div>;
  if (!group) return <div className="rp"><div className="card">Anda belum memiliki hak akses ke laporan mana pun.</div></div>;

  return (
    <div className="rp">
      <header className="rp-head">
        <div className="rp-head-t">
          <span className="rp-ico" aria-hidden="true"><ChartColumn size={22} /></span>
          <div><h1>Laporan & Statistik</h1><p className="muted small">{group.desc}</p></div>
        </div>
        <nav className="rp-groups" aria-label="Kelompok laporan">
          {cat.groups.map(x => (
            <button key={x.key} type="button" className={x.key === group.key ? 'on' : ''} aria-pressed={x.key === group.key} onClick={() => go(x.key)}>
              <Icon name={x.icon} size={16} /> <span>{x.short}</span>
            </button>))}
        </nav>
      </header>

      <div className={`rp-layout${def ? ' has-sel' : ''}`}>
        <aside className="rp-cat" aria-label="Daftar laporan">
          <label className="rp-search"><Search size={15} aria-hidden="true" /><input className="field" placeholder="Cari laporan…" value={qtext} onChange={e => setQtext(e.target.value)} aria-label="Cari laporan" /></label>
          <ul>
            {list.map(r => (
              <li key={r.code}>
                {r.link ? (
                  <Link className="rp-item" href={r.link}><RItem r={r} /><ExternalLink size={15} className="rp-chev" aria-hidden="true" /></Link>
                ) : (
                  <button type="button" className={`rp-item${def?.code === r.code ? ' on' : ''}`} onClick={() => go(group.key, r.code)} aria-current={def?.code === r.code ? 'true' : undefined}>
                    <RItem r={r} /><ChevronRight size={16} className="rp-chev" aria-hidden="true" />
                  </button>)}
              </li>))}
            {!list.length && <li className="muted small rp-empty">Tidak ada laporan yang cocok.</li>}
          </ul>
        </aside>
        <section className="rp-view" aria-live="polite">
          {def ? <Viewer key={def.code} def={def} group={group} canLock={cat.canLock} onBack={() => go(group.key)} />
            : <Overview group={group} list={list} onPick={rc => go(group.key, rc)} />}
        </section>
      </div>
    </div>
  );
}

function RItem({ r }) {
  return (
    <span className="rp-item-b">
      <b>{r.title}</b>
      <span className="rp-tags">
        <span className={`rp-st ${r.status}`}>{r.status === 'verified' ? 'Sesuai acuan' : 'Asumsi format'}</span>
        <span className="rp-freq">{r.freq}</span>
        {r.channels.slice(0, 2).map(c => <span key={c} className="rp-ch">{CHANNELS[c].replace(/ \(.*\)$/, '')}</span>)}
      </span>
    </span>
  );
}

function Overview({ group, list, onPick }) {
  const by = {};
  for (const r of list) for (const c of r.channels) (by[c] ||= []).push(r);
  return (
    <div className="card rp-ov">
      <h2>{group.label}</h2>
      <p className="muted">Pilih laporan di daftar. Angka dihitung langsung dari data RME (tanpa rekap manual). Laporan bertanda <span className="rp-st assumption">Asumsi format</span> belum dicocokkan dengan template resmi — periksa sebelum dikirim.</p>
      <div className="rp-ov-g">
        {Object.entries(by).map(([c, rs]) => (
          <div key={c} className="rp-ov-c">
            <h3>{CHANNELS[c]}</h3>
            <ul>{rs.map(r => <li key={r.code}>{r.link ? <Link href={r.link}>{r.title}</Link> : <button type="button" className="rp-link" onClick={() => onPick(r.code)}>{r.title}</button>}</li>)}</ul>
          </div>))}
      </div>
    </div>
  );
}

function Viewer({ def, group, canLock, onBack }) {
  const toast = useToast();
  const [p, setP] = useState(def.week ? 'week' : 'month');
  const [[from, to], setRange] = useState(() => preset(def.week ? 'week' : 'month'));
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ages, setAges] = useState('band');
  const [modal, setModal] = useState(null);
  const load = useCallback(async () => {
    setBusy(true);
    try { setD(await api(`/api/laporan/${def.code}?from=${from}&to=${to}`)); } catch (e) { toast('Gagal memuat laporan', e.message, 'danger'); } finally { setBusy(false); }
  }, [def.code, from, to, toast]);
  useEffect(() => { load(); }, [load]);
  const pick = k => { setP(k); setRange(preset(k)); };
  const month = from.slice(0, 7);
  const isMonth = from === `${month}-01` && to === monthEnd(month);
  const canExport = !def.pii || group.write;

  async function lock(action, extra = {}) {
    try {
      const r = await api('/api/laporan/lock', 'POST', { code: def.code, action, from, to, period: d?.lock?.period || month, ...extra });
      toast(action === 'reopen' ? 'Kunci dibuka' : 'Periode dikunci', action === 'reopen' ? 'Laporan kembali dihitung dari data terkini.' : `SHA-256 ${r.sha256.slice(0, 12)}…`, 'ok');
      setModal(null); load();
    } catch (e) { toast('Gagal', e.message, 'danger'); }
  }

  return (
    <div className="card rp-v">
      <div className="rp-v-head">
        <button type="button" className="btn sm rp-back" onClick={onBack}><ArrowLeft size={15} /> Daftar laporan</button>
        <div className="rp-v-t">
          <h2>{def.title}</h2>
          <div className="rp-tags">
            <span className={`rp-st ${def.status}`}>{def.status === 'verified' ? <><ShieldCheck size={13} /> Sesuai acuan</> : <><TriangleAlert size={13} /> Asumsi format</>}</span>
            <span className="rp-freq">{def.freq}</span>
            {def.channels.map(c => <span key={c} className="rp-ch">{CHANNELS[c]}</span>)}
          </div>
          <p className="muted small rp-basis">Acuan: {def.basis}</p>
        </div>
        <div className="rp-act rp-noprint">
          <button type="button" className="btn sm" onClick={load} disabled={busy} aria-label="Muat ulang"><RefreshCw size={15} className={busy ? 'spin' : ''} /></button>
          {canExport && <a className="btn sm" href={`/api/laporan/${def.code}?from=${from}&to=${to}&format=csv`}><Download size={15} /> CSV</a>}
          <button type="button" className="btn sm" onClick={() => window.print()}><Printer size={15} /> <span className="hide-sm">Cetak</span></button>
          {def.lockable && canLock && (d?.lock
            ? <button type="button" className="btn sm" onClick={() => setModal({ kind: 'reopen' })}><LockOpen size={15} /> Buka kunci</button>
            : <button type="button" className="btn sm primary" disabled={!isMonth || !d} title={isMonth ? '' : 'Pilih periode satu bulan penuh'} onClick={() => setModal({ kind: 'lock' })}><Lock size={15} /> Kunci periode</button>)}
        </div>
      </div>

      {!def.now && (
        <div className="rp-period rp-noprint">
          <div className="seg" role="group" aria-label="Periode cepat">
            {PRESETS.filter(([k]) => k !== 'week' || def.week || def.code === 'ews' || def.code === 'triase').map(([k, l]) => <button key={k} type="button" className={p === k ? 'on' : ''} onClick={() => pick(k)}>{l}</button>)}
          </div>
          <input type="month" className="field" value={month} max={today().slice(0, 7)} aria-label="Pilih bulan" onChange={e => { if (!e.target.value) return; setP(''); setRange([`${e.target.value}-01`, monthEnd(e.target.value)]); }} />
          <span className="rp-range">
            <input type="date" className="field" value={from} max={to} aria-label="Dari tanggal" onChange={e => { setP(''); setRange([e.target.value, to]); }} />
            <span aria-hidden="true">–</span>
            <input type="date" className="field" value={to} min={from} aria-label="Sampai tanggal" onChange={e => { setP(''); setRange([from, e.target.value]); }} />
          </span>
        </div>)}

      {def.status === 'assumption' && <div className="rp-assume"><TriangleAlert size={16} aria-hidden="true" /><div><b>Asumsi format.</b> {def.assume}</div></div>}
      {def.status === 'verified' && def.assume && <div className="rp-note"><Info size={16} aria-hidden="true" /><div>{def.assume}</div></div>}
      {d?.lock && <div className="rp-locked"><Lock size={16} aria-hidden="true" /><div><b>Periode {d.lock.period} terkunci</b> (revisi {d.lock.revision}) oleh {d.lock.by || '—'} · {new Date(d.lock.at).toLocaleString('id-ID')}.
        Angka di bawah adalah snapshot saat dikunci. <span className="rp-hash">SHA-256 {d.lock.sha256}</span></div></div>}
      <p className="rp-print-meta">Periode {fmtDate(from)} – {fmtDate(to)} · dicetak {new Date().toLocaleString('id-ID')} · RSUD R.T. Notopuro Sidoarjo</p>

      {!d ? <div className="rp-skel" aria-busy="true">Menghitung…</div> : (<>
        {!!d.kpis?.length && <div className="rp-kpis">{d.kpis.map((k, i) => (
          <div key={i} className={`rp-k ${k.tone || ''}`}>
            <span className="rp-k-l">{k.l}</span>
            <b>{k.v == null ? '—' : k.money ? `Rp ${fmt(k.v, { money: true })}` : fmt(k.v)}{k.v != null && k.u && !k.money ? <small> {k.u}</small> : null}</b>
            {k.sub && <span className="rp-k-s">{k.sub}</span>}
          </div>))}</div>}
        {d.bars && d.rows?.length > 0 && <Bars spec={d.bars} rows={d.rows} />}
        {d.ages && <div className="seg rp-ages rp-noprint" role="group" aria-label="Tampilan kelompok umur">
          <button type="button" className={ages === 'band' ? 'on' : ''} onClick={() => setAges('band')}>Ringkas (6 kelompok)</button>
          <button type="button" className={ages === 'full' ? 'on' : ''} onClick={() => setAges('full')}>25 kelompok umur RL</button></div>}
        <Table d={d} ages={d.ages ? ages : null} onManual={def.manual && group.write && !d.lock && d.period ? row => setModal({ kind: 'manual', row }) : null} />
        {!!d.notes?.length && <ul className="rp-notes">{d.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
        <p className="muted small rp-gen">Dihitung {new Date(d.generated_at).toLocaleString('id-ID')} dari data RME.</p>
      </>)}

      {modal?.kind === 'lock' && <LockModal def={def} month={month} onClose={() => setModal(null)} onOk={note => lock('lock', { note })} />}
      {modal?.kind === 'reopen' && <ReopenModal period={d?.lock?.period} onClose={() => setModal(null)} onOk={reason => lock('reopen', { reason })} />}
      {modal?.kind === 'manual' && <ManualModal row={modal.row} period={d?.period || month} onClose={() => setModal(null)} onSaved={() => { setModal(null); load(); }} />}
    </div>
  );
}

function Bars({ spec, rows }) {
  const items = rows.filter(r => r[spec.k] != null).slice(0, 12);
  const max = spec.max || Math.max(1, ...items.map(r => Number(r[spec.k]) || 0));
  if (!items.length) return null;
  return (
    <figure className="rp-bars" aria-label={spec.title}>
      <figcaption>{spec.title}</figcaption>
      {items.map((r, i) => { const v = Number(r[spec.k]) || 0; return (
        <div key={i} className="rp-bar" title={`${r[spec.l]}: ${fmt(v, spec)}`}>
          <span className="rp-bar-l">{r[spec.l]}</span>
          <span className="rp-bar-t"><span style={{ width: `${Math.max(0.5, Math.min(100, (v / max) * 100))}%` }} /></span>
          <span className="rp-bar-v">{fmt(v, spec)}</span>
        </div>); })}
    </figure>
  );
}

function Table({ d, ages, onManual }) {
  let cols = d.columns || [];
  let rows = d.rows || [], total = d.total;
  if (ages === 'band') {
    const bandCols = AGE_BANDS.flatMap(([l], i) => [{ k: `b${i}m`, l: `${l} L`, num: true }, { k: `b${i}f`, l: `${l} P`, num: true }]);
    const conv = r => { if (!r) return r; const o = { ...r }; AGE_BANDS.forEach(([, a, b], i) => { for (const s of ['m', 'f']) { let n = 0; for (let x = a; x <= b; x++) n += Number(r[`a${x}${s}`]) || 0; o[`b${i}${s}`] = n; } }); return o; };
    const first = cols.findIndex(c => c.age != null);
    cols = [...cols.slice(0, first), ...bandCols, ...cols.filter(c => c.age == null).slice(first)];
    rows = rows.map(conv); total = conv(total);
  }
  if (!rows.length) return <div className="rp-empty-t">Belum ada data pada periode ini.</div>;
  return (
    <div className="tbl-wrap rp-tbl-wrap" tabIndex={0} aria-label="Tabel laporan">
      <table className="tbl rp-tbl">
        <thead><tr>{cols.map(c => <th key={c.k} className={c.num ? 'n' : c.wide ? 'w' : ''}>{c.l}</th>)}{onManual && <th className="rp-noprint" aria-label="Aksi" />}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {cols.map(c => <td key={c.k} className={`${c.num ? 'n' : c.wide ? 'w' : ''}${c.status ? ` rp-s-${r.status === 'Tercapai' ? 'ok' : r.status === 'Belum tercapai' ? 'bad' : 'na'}` : ''}`}>{fmt(r[c.k], c)}</td>)}
              {onManual && <td className="rp-noprint">{r.manual && <button type="button" className="btn sm" onClick={() => onManual(r)}><PencilLine size={14} /> Isi</button>}</td>}
            </tr>))}
        </tbody>
        {total && <tfoot><tr>{cols.map(c => <td key={c.k} className={c.num ? 'n' : ''}>{fmt(total[c.k], c)}</td>)}{onManual && <td className="rp-noprint" />}</tr></tfoot>}
      </table>
    </div>
  );
}

function LockModal({ def, month, onClose, onOk }) {
  const [note, setNote] = useState('');
  return (
    <Modal title={`Kunci ${def.title.split(' (')[0]} — ${month}`} onClose={onClose}
      footer={<><button type="button" className="btn" onClick={onClose}>Batal</button><button type="button" className="btn primary" onClick={() => onOk(note)}><Lock size={15} /> Kunci periode</button></>}>
      <p>Angka laporan periode ini akan disimpan sebagai snapshot bertanda tangan digital (SHA-256) dan tidak berubah walau data RME dikoreksi. Gunakan sebelum mengirim ke {def.channels.map(c => CHANNELS[c]).join(', ')}.</p>
      <label className="rp-lbl">Catatan (opsional)<textarea className="field" rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="mis. Dikirim ke SIRS Online tanggal …" /></label>
    </Modal>
  );
}
function ReopenModal({ period, onClose, onOk }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title={`Buka kunci periode ${period}`} onClose={onClose}
      footer={<><button type="button" className="btn" onClick={onClose}>Batal</button><button type="button" className="btn danger" disabled={reason.trim().length < 10} onClick={() => onOk(reason)}><LockOpen size={15} /> Buka kunci</button></>}>
      <p>Laporan akan dihitung ulang dari data terkini. Hash snapshot lama tetap tercatat di log laporan.</p>
      <label className="rp-lbl">Alasan buka kunci (wajib, min. 10 karakter)<textarea className="field" rows={3} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
    </Modal>
  );
}
function ManualModal({ row, period, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ numerator: row.num ?? '', denominator: row.den ?? '', note: row.note || '' });
  const [busy, setBusy] = useState(false);
  const ikm = row.no === 13;
  async function save() {
    setBusy(true);
    try { await api('/api/laporan/manual', 'POST', { code: row.code, period, ...f }); toast('Tersimpan', `${row.name} — ${period}`, 'ok'); onSaved(); }
    catch (e) { toast('Gagal menyimpan', e.message, 'danger'); } finally { setBusy(false); }
  }
  return (
    <Modal title={`INM ${row.no} — ${period}`} onClose={onClose}
      footer={<><button type="button" className="btn" onClick={onClose}>Batal</button><button type="button" className="btn primary" disabled={busy} onClick={save}>Simpan</button></>}>
      <p className="muted small">{row.name}. {row.def}</p>
      <div className="rp-form2">
        <label className="rp-lbl">{ikm ? 'Total nilai IKM' : 'Numerator'}<input className="field" type="number" min="0" step="any" inputMode="decimal" value={f.numerator} onChange={e => setF({ ...f, numerator: e.target.value })} /></label>
        <label className="rp-lbl">{ikm ? 'Jumlah responden' : 'Denominator'}<input className="field" type="number" min="0" step="any" inputMode="decimal" value={f.denominator} onChange={e => setF({ ...f, denominator: e.target.value })} /></label>
      </div>
      <label className="rp-lbl">Sumber data / catatan<textarea className="field" rows={2} maxLength={500} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="mis. Rekap audit Komite Mutu, lembar observasi Nov 2026" /></label>
    </Modal>
  );
}

