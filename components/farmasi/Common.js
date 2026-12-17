'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Camera, Search, X } from 'lucide-react';
import QRCode from 'qrcode';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { ED_LABEL } from '@/lib/inv-calc';

/* SIM-Farmasi — komponen & hook bersama (v0.106.0). Semua panggilan lewat /api/inv. */
export const InvCtx = createContext({ boot: null, reload: () => {}, perm: {} });
export const useInvCtx = () => useContext(InvCtx);

export const nf = (v, d = 2) => (v == null || v === '' || Number.isNaN(Number(v)) ? '–' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: d }));
export const rp = v => (v == null ? '–' : `Rp${Math.round(Number(v) || 0).toLocaleString('id-ID')}`);
export const dmy = s => (s ? new Date(String(s).length <= 10 ? `${s}T00:00:00` : s).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }) : '–');
export const dmyHm = s => (s ? new Date(s).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '–');
export const edTxt = s => (s ? `${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '–');

/* GET /api/inv?view=…  → { d, load, loading }. params berubah → muat ulang. skip = tidak memuat. */
export function useInv(view, params = {}, { skip = false, poll = 0 } = {}) {
  const toast = useToast();
  const key = JSON.stringify(params);
  const [d, setD] = useState(null);
  const [loading, setLoading] = useState(!skip);
  const seq = useRef(0);
  const load = useCallback(async (silent = false) => {
    if (skip) return null;
    const n = ++seq.current;
    if (!silent) setLoading(true);
    const qs = new URLSearchParams({ view, ...Object.fromEntries(Object.entries(JSON.parse(key)).filter(([, v]) => v !== '' && v != null && v !== false)) });
    try { const r = await api(`/api/inv?${qs}`, 'GET', undefined, { background: silent }); if (n === seq.current) setD(r); return r; }
    catch (e) { if (n === seq.current) { setD(null); toast('Gagal memuat', e.message, 'danger'); } return null; }
    finally { if (n === seq.current) setLoading(false); }
  }, [view, key, skip, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!poll || skip) return undefined; const t = setInterval(() => load(true), poll); return () => clearInterval(t); }, [poll, skip, load]);
  return { d, load, loading, setD };
}
/* POST {action,…}: sukses → toast + hasil; gagal → toast galat + null (galat per baris tetap tersedia lewat onError) */
export function usePost() {
  const toast = useToast();
  const { reload } = useInvCtx();
  const [busy, setBusy] = useState(false);
  const post = useCallback(async (action, body = {}, ok, onError) => {
    setBusy(true);
    try { const r = await api('/api/inv', 'POST', { action, ...body }); if (ok) toast('Berhasil', typeof ok === 'function' ? ok(r) : ok); reload(); return r; }
    catch (e) { if (onError) onError(e); toast('Gagal', e.message, 'danger'); return null; }
    finally { setBusy(false); }
  }, [toast, reload]);
  return [post, busy];
}

export function Kpi({ I, tone = 'all', value, label, sub, on, onClick, i = 0 }) {
  return <button type="button" className={`um-k t-${tone}${on ? ' on' : ''}`} style={{ '--i': i }} onClick={onClick} aria-pressed={on ?? undefined}>
    <span className="um-k-ico">{I && <I size={18} aria-hidden="true" />}</span><b>{value}</b><span>{label}</span>{sub && <small>{sub}</small>}</button>;
}
export function Empty({ I, title, children }) {
  return <div className="sf-empty">{I && <I size={30} aria-hidden="true" />}<b>{title}</b>{children && <span className="muted">{children}</span>}</div>;
}
export function Skel({ n = 3 }) { return <div className="sf-skels">{Array.from({ length: n }, (_, i) => <div key={i} className="sf-skel" />)}</div>; }
export function Seg({ value, onChange, items, label }) {
  return <div className="seg sf-seg" role="tablist" aria-label={label}>{items.map(([k, l, n]) => <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}{n != null && n !== 0 && <em>{n}</em>}</button>)}</div>;
}
export const Tag = ({ tone = '', children, title }) => <span className={`sf-tag ${tone}`} title={title}>{children}</span>;
export function EdBadge({ ed }) {
  if (!ed) return <span className="muted">–</span>;
  const [l, tone] = ED_LABEL[ed.key] || ['', ''];
  const txt = ed.key === 'EXPIRED' ? 'Kedaluwarsa' : ed.key === 'OK' ? `${ed.months} bln` : `${ed.months} bln`;
  return <span className={`sf-ed t-${tone}`} title={l}>{txt}</span>;
}
export const ItemFlags = ({ r }) => <>
  {r.ven === 'V' && <Tag tone="bad" title="Vital">V</Tag>}{r.ven === 'N' && <Tag title="Non-esensial">N</Tag>}
  {r.high_alert && <Tag tone="warn" title="High alert">HA</Tag>}{r.narcotic && <Tag tone="bad" title="Narkotika/psikotropika">N/P</Tag>}
  {r.lasa && <Tag tone="info" title="Look-alike sound-alike">LASA</Tag>}{r.cold_chain && <Tag tone="info" title="Rantai dingin 2–8 °C">❄</Tag>}</>;

/* Pilih lokasi (hanya yang boleh dipakai pengguna) */
export function LocSelect({ value, onChange, kinds, all, allLabel = 'Semua lokasi', dispenseOnly, label, id }) {
  const { boot } = useInvCtx();
  const locs = (boot?.locations || []).filter(l => l.kind !== 'TRANSIT' && (!kinds || kinds.includes(l.kind)) && (!dispenseOnly || l.dispense) && (!boot?.mine || boot.mine.includes(l.id) || all));
  return <select id={id} value={value} aria-label={label || 'Lokasi'} onChange={e => onChange(e.target.value)}>
    {all && <option value="">{allLabel}</option>}{!all && !value && <option value="">— pilih —</option>}
    {locs.map(l => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</select>;
}
/* Cari item (obat/BMHP) dengan saran; onPick(item) */
export function ItemPicker({ onPick, kind = '', placeholder = 'Cari obat/BMHP (min. 2 huruf)…', autoFocus }) {
  const [t, setT] = useState('');
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (t.trim().length < 2) { setRows([]); return undefined; }
    const h = setTimeout(() => api(`/api/inv?view=items&q=${encodeURIComponent(t.trim())}${kind ? `&kind=${kind}` : ''}`, 'GET', undefined, { background: true }).then(r => { setRows(r.rows || []); setOpen(true); }).catch(() => {}), 250);
    return () => clearTimeout(h);
  }, [t, kind]);
  return <div className="sf-pick"><div className="field kp-search"><Search size={16} aria-hidden="true" /><input autoFocus={autoFocus} value={t} placeholder={placeholder} aria-label="Cari item" onChange={e => setT(e.target.value)} onFocus={() => rows.length && setOpen(true)} />
    {t && <button type="button" className="eye" aria-label="Bersihkan" onClick={() => { setT(''); setRows([]); }}><X size={16} /></button>}</div>
    {open && rows.length > 0 && <ul className="sf-pick-l" role="listbox">{rows.map(r => <li key={r.item_id}><button type="button" role="option" aria-selected="false" onClick={() => { onPick(r); setT(''); setRows([]); setOpen(false); }}>
      <b>{r.name}</b><small>{[r.code, r.form, r.strength, r.unit].filter(Boolean).join(' · ')}</small><span><ItemFlags r={r} /><Tag>{nf(r.on_hand, 0)} {r.unit || ''}</Tag></span></button></li>)}</ul>}</div>;
}
/* Input pindai: pemindai barcode/QR USB mengetik lalu Enter; kamera ponsel bila peramban mendukung BarcodeDetector */
export function ScanInput({ onScan, placeholder = 'Pindai atau ketik kode lalu Enter', label = 'Kode pindai' }) {
  const [v, setV] = useState('');
  const [cam, setCam] = useState(false);
  const vid = useRef(null);
  const canCam = typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
  useEffect(() => {
    if (!cam) return undefined;
    let stop = false, stream;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (vid.current) { vid.current.srcObject = stream; await vid.current.play(); }
        const det = new window.BarcodeDetector({ formats: ['qr_code', 'code_128'] });
        const tick = async () => { if (stop) return; try { const r = await det.detect(vid.current); if (r[0]?.rawValue) { setCam(false); onScan(r[0].rawValue); return; } } catch { /* frame belum siap */ } setTimeout(tick, 350); };
        tick();
      } catch { setCam(false); }
    })();
    return () => { stop = true; stream?.getTracks().forEach(t => t.stop()); };
  }, [cam, onScan]);
  const submit = () => { if (v.trim()) { onScan(v.trim()); setV(''); } };
  return <div className="sf-scan"><div className="row"><input value={v} aria-label={label} placeholder={placeholder} autoComplete="off" onChange={e => setV(e.target.value)} onKeyDown={e => e.key === 'Enter' && submit()} />
    <button type="button" className="btn" onClick={submit} disabled={!v.trim()}>OK</button>
    {canCam && <button type="button" className="btn" onClick={() => setCam(c => !c)} aria-label="Pindai dengan kamera"><Camera size={16} /></button>}</div>
    {cam && <video ref={vid} className="sf-cam" muted playsInline />}</div>;
}
export function Qr({ text, size = 168 }) {
  const [src, setSrc] = useState('');
  useEffect(() => { let on = true; QRCode.toDataURL(text, { margin: 1, width: size * 2, errorCorrectionLevel: 'M' }).then(u => on && setSrc(u)).catch(() => {}); return () => { on = false; }; }, [text, size]);
  return src ? <img src={src} width={size} height={size} alt={`Kode QR ${text}`} className="sf-qr" /> : <div className="sf-qr sf-skel" style={{ width: size, height: size }} />;
}
/* Dialog alasan/konfirmasi singkat */
export function Field({ label, children, hint, err }) { return <label className="fx-lbl">{label}{children}{hint && <small className="muted">{hint}</small>}{err && <small className="bad-txt">{err}</small>}</label>; }
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
