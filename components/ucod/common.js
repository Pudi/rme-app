'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, BadgeCheck, CircleDashed, Info, Plus, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { api } from '@/lib/client';
import { INTERVAL_UNITS, normCode, isIcd10 } from '@/lib/ucod-codes';
import { chapterOf } from '@/lib/icd-chapters';

/* Pembantu UI Sertifikat Kematian & UCoD (prefix CSS kt-) */
export const UNITS = Object.keys(INTERVAL_UNITS);
export const LINE_LABEL = ['a', 'b', 'c', 'd'];
export const RULE_NAME = { GP: 'Prinsip Umum', R1: 'Aturan 1', R2: 'Aturan 2', R3: 'Aturan 3', A: 'Aturan A', B: 'Aturan B', C: 'Aturan C', D: 'Aturan D', E: 'Aturan E', F: 'Aturan F', EXT: 'Penyebab eksternal' };
export const STATUS = {
  auto: ['ok', 'Otomatis', ShieldCheck], review: ['warn', 'Perlu tinjauan koder', ShieldAlert], incomplete: ['gray', 'Belum lengkap', CircleDashed],
  confirmed: ['ok', 'Dikonfirmasi koder', BadgeCheck], overridden: ['warn', 'Diubah koder', BadgeCheck],
};
export const CERT_STATUS = { draft: ['gray', 'Draf'], issued: ['ok', 'Diterbitkan'], void: ['bad', 'Dibatalkan'] };
export const emptyCond = () => ({ code: '', text: '', interval_value: '', interval_unit: 'hari', late_effect: false });
export const emptyContent = () => ({ part1: [{ conditions: [] }, { conditions: [] }, { conditions: [] }, { conditions: [] }], part2: [], external: { code: '', text: '', manner: 'natural', place: '' }, pregnancy: null, surgery: { done: null, date: '', reason: '' }, autopsy: null, remarks: '' });
export const ageText = days => { if (days == null) return ''; if (days < 1) return '< 1 hari'; if (days < 28) return `${Math.round(days)} hari`; if (days < 365) return `${Math.floor(days / 30.4)} bulan`; return `${Math.floor(days / 365.25)} th`; };

export function StatusChip({ s, className = '' }) {
  const [tone, label, Icon] = STATUS[s] || ['gray', '—', CircleDashed];
  return <span className={`badge ${tone} kt-st ${className}`}><Icon size={12} aria-hidden="true" /> {label}</span>;
}

/* Cari & pilih kode ICD-10 (master CTS + diagnosa klinis RS). Bila master belum dimuat, kode yang diketik bisa dipakai apa adanya. */
export function IcdPick({ onPick, placeholder = 'Cari ICD-10 atau nama diagnosis…', label = 'Cari kode ICD-10', autoFocus = false, disabled = false }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const seq = useRef(0);
  const box = useRef(null);
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) { setRows([]); return; }
    const my = ++seq.current;
    const h = setTimeout(() => api(`/api/ucod/icd?q=${encodeURIComponent(t)}`, 'GET', undefined, { background: true }).then(r => { if (my === seq.current) { setRows(r.rows || []); setHi(0); } }).catch(() => { if (my === seq.current) setRows([]); }), 220);
    return () => clearTimeout(h);
  }, [q]);
  useEffect(() => { const f = e => { if (box.current && !box.current.contains(e.target)) setOpen(false); }; document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f); }, []);
  const typed = normCode(q);
  const list = useMemo(() => (isIcd10(typed) && !rows.some(r => r.code === typed) ? [...rows, { code: typed, display: 'Pakai kode yang diketik (tidak ada di master)', raw: true }] : rows), [rows, typed]);
  const pick = r => { onPick({ code: r.code, display: r.raw ? '' : r.display }); setQ(''); setRows([]); setOpen(false); };
  return (
    <div className="kt-pick" ref={box}>
      <Search size={15} aria-hidden="true" />
      <input type="search" value={q} disabled={disabled} autoFocus={autoFocus} placeholder={placeholder} aria-label={label} autoComplete="off" role="combobox" aria-expanded={open && list.length > 0}
        onChange={e => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(h + 1, list.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter' && open && list[hi]) { e.preventDefault(); pick(list[hi]); }
          else if (e.key === 'Escape') setOpen(false);
        }} />
      {open && list.length > 0 && (
        <ul className="kt-pick-list" role="listbox">
          {list.map((r, i) => <li key={r.code} role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''} onMouseEnter={() => setHi(i)} onMouseDown={e => { e.preventDefault(); pick(r); }}>
            <b>{r.code}</b><span>{r.display}</span>{r.src === 'klinis' && <i>RS</i>}</li>)}
        </ul>
      )}
    </div>
  );
}

/* Daftar kondisi satu baris (Bagian I) atau Bagian II. withInterval = selang waktu awitan → kematian. */
export function CondList({ value = [], onChange, max = 4, withInterval = false, names = {}, disabled = false, placeholder, empty }) {
  const set = (i, patch) => onChange(value.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <div className="kt-conds">
      {value.map((c, i) => (
        <div key={i} className={`kt-cond${isIcd10(c.code) ? '' : ' bad'}`}>
          <div className="kt-cond-main">
            <span className="kt-code" title={names[c.code] || ''}>{c.code || '?'}</span>
            <input value={c.text} disabled={disabled} maxLength={200} onChange={e => set(i, { text: e.target.value })} placeholder={names[c.code] || 'Tulis diagnosis sesuai pernyataan dokter'} aria-label={`Teks kondisi ${c.code}`} />
            {!disabled && <button type="button" className="kt-x" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Hapus ${c.code}`}><X size={15} aria-hidden="true" /></button>}
          </div>
          {!isIcd10(c.code) && <small className="kt-bad">Kode ICD-10 tidak sah — hapus lalu pilih kembali.</small>}
          {names[c.code] && c.text && c.text.toLowerCase() !== names[c.code].toLowerCase() && <small className="kt-dim">ICD-10: {names[c.code]}</small>}
          {(withInterval || true) && (
            <div className="kt-cond-sub">
              {withInterval && <span className="kt-iv"><label>Selang waktu</label>
                <input inputMode="decimal" value={c.interval_value} disabled={disabled} onChange={e => set(i, { interval_value: e.target.value.replace(/[^0-9.,]/g, '').slice(0, 6) })} placeholder="mis. 3" aria-label="Lama" />
                <select value={c.interval_unit} disabled={disabled} onChange={e => set(i, { interval_unit: e.target.value })} aria-label="Satuan">{UNITS.map(u => <option key={u}>{u}</option>)}</select></span>}
              <label className="kt-chk"><input type="checkbox" checked={!!c.late_effect} disabled={disabled} onChange={e => set(i, { late_effect: e.target.checked })} /> Sisa penyakit lama (sekuele)</label>
            </div>
          )}
        </div>
      ))}
      {!value.length && disabled && <p className="kt-dim">{empty || '—'}</p>}
      {!disabled && value.length < max && <IcdPick placeholder={placeholder} onPick={r => onChange([...value, { ...emptyCond(), code: r.code, text: r.display }])} />}
    </div>
  );
}

const FLAG_ICON = { review: ShieldAlert, warn: AlertTriangle, info: Info };
const FLAG_TONE = { review: 'warn', warn: 'warn', info: 'info' };

/* Hasil engine: UCoD, urutan penyebab, temuan, dan jejak keputusan */
export function EnginePanel({ result, names = {}, rules, status, source, busy, title = 'Penyebab dasar kematian (UCoD)' }) {
  if (!result) return <section className="card kt-eng"><h3>{title}</h3><p className="kt-dim">{busy ? 'Menghitung…' : 'Isi Bagian I untuk melihat hasil engine.'}</p></section>;
  const u = result.ucod;
  const st = status || result.status;
  const ch = u ? chapterOf(u.code) : null;
  return (
    <section className={`card kt-eng st-${st}`} aria-busy={!!busy}>
      <div className="kt-eng-h"><h3>{title}</h3><StatusChip s={st} /></div>
      {u ? (
        <div className="kt-ucod">
          <b className="kt-ucode">{u.code}</b>
          <div><span>{names[u.code] || 'Kode ICD-10'}</span>
            <small>{RULE_NAME[u.rule] || u.rule}{u.derived?.length ? ` → ${u.derived.map(d => RULE_NAME[d.rule] || d.rule).join(' → ')}` : ''}{ch ? ` · Bab ${ch.code} ${ch.name}` : ''}{source === 'coder' ? ' · keputusan koder' : ''}</small></div>
        </div>
      ) : <p className="kt-dim">Penyebab dasar belum dapat ditentukan.</p>}
      {result.sequence?.length > 1 && (
        <div className="kt-seq" aria-label="Urutan penyebab">
          {result.sequence.map((s, i) => <span key={s.entryId} className="kt-seq-i">{i > 0 && <ArrowRight size={13} aria-hidden="true" />}<b title={names[s.code] || ''}>{s.code}</b></span>)}
        </div>
      )}
      {result.flags?.length > 0 && (
        <ul className="kt-flags">{result.flags.map((f, i) => { const I = FLAG_ICON[f.level] || Info; return <li key={i} className={FLAG_TONE[f.level]}><I size={15} aria-hidden="true" /><span>{f.message}</span></li>; })}</ul>
      )}
      {result.queryCertifier && <p className="kt-query"><AlertTriangle size={14} aria-hidden="true" /> Perlu klarifikasi kepada dokter penanda tangan sebelum dikodekan final.</p>}
      {result.trace?.length > 0 && (
        <details className="kt-trace"><summary>Bagaimana engine memutuskan ({result.trace.length} langkah)</summary>
          <ol>{result.trace.map((t, i) => <li key={i}><span className="kt-step">{RULE_NAME[t.id] || t.id}</span><span>{t.detail}</span></li>)}</ol></details>
      )}
      <p className="kt-foot">Engine v{result.engineVersion}{rules ? ` · tabel aturan ${rules.hash?.slice(0, 8)} (${rules.count} aturan aktif)` : ''}. Hasil membantu koder dan belum menggantikan verifikasi koder bersertifikat.</p>
    </section>
  );
}

export const Plus1 = Plus;
