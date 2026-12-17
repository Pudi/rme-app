'use client';
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ScanBarcode, ShieldAlert, XCircle } from 'lucide-react';
import { api } from '@/lib/client';
import { ScanInput } from './Common';

/* BCMA di sisi tempat tidur (v0.107.0) — dipasang di dialog "Beri obat" (IMMS · Pemberian). Pindai gelang pasien (QR gelang) lalu etiket obat (QR etiket);
   server mencocokkan pasien, obat, batch (ED/recall). Hasil OK otomatis menandai "Benar pasien" dan "Benar obat"; dosis, rute, dan waktu tetap diperiksa perawat.
   Tidak memakai InvCtx agar aman dipasang di EHR. */
export default function BcmaPanel({ itemId, onOk, override, onOverride }) {
  const [mode, setMode] = useState(null);
  const [pt, setPt] = useState('');
  const [dr, setDr] = useState('');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const cb = useRef(onOk);
  cb.current = onOk;
  useEffect(() => { let on = true; api('/api/inv?view=bcma_mode', 'GET', undefined, { background: true }).then(r => { if (on) setMode(r.mode); }).catch(() => { if (on) setMode('na'); }); return () => { on = false; }; }, []);
  useEffect(() => {
    if (!pt || !dr) return undefined;
    let on = true;
    setBusy(true); setErr('');
    api('/api/inv', 'POST', { action: 'bcma_verify', handover_item_id: itemId, patient_code: pt, drug_code: dr })
      .then(r => { if (on) { setRes(r); cb.current?.(r); } })
      .catch(e => { if (on) { setErr(e.message); setRes(null); } })
      .finally(() => { if (on) setBusy(false); });
    return () => { on = false; };
  }, [pt, dr, itemId]);
  if (mode === 'na' || mode === null) return null;                 // tanpa hak BCMA / belum dimuat: dialog tetap seperti biasa
  const required = mode === 'required';
  const reset = () => { setPt(''); setDr(''); setRes(null); setErr(''); cb.current?.(null); };
  return <section className={`bc-panel${res ? (res.ok ? ' ok' : ' bad') : ''}`} aria-label="Pindai BCMA">
    <h4 className="bc-h"><ScanBarcode size={15} /> Pindai di sisi tempat tidur {required ? <span className="bc-req">wajib</span> : <span className="bc-opt">opsional</span>}</h4>
    <div className="bc-scans">
      <div><small className={pt ? 'bc-done' : ''}>1. Gelang pasien {pt && <CheckCircle2 size={12} />}</small><ScanInput label="Pindai gelang pasien" placeholder="Pindai QR gelang / ketik No. episode atau No. RM" onScan={v => { setPt(v); }} /></div>
      <div><small className={dr ? 'bc-done' : ''}>2. Etiket obat {dr && <CheckCircle2 size={12} />}</small><ScanInput label="Pindai etiket obat" placeholder="Pindai QR etiket obat" onScan={v => { setDr(v); }} /></div>
    </div>
    {busy && <p className="muted small">Memeriksa…</p>}
    {err && <p className="bc-msg bad"><XCircle size={14} /><span>{err}</span></p>}
    {res && <div role="status" aria-live="polite">
      <p className={`bc-msg ${res.ok ? 'ok' : 'bad'}`}>{res.ok ? <><CheckCircle2 size={15} /><span><b>Cocok:</b> pasien dan obat sesuai. “Benar pasien” dan “Benar obat” terisi otomatis; periksa dosis, rute, dan waktu.</span></> : <><ShieldAlert size={15} /><span><b>Jangan berikan obat dulu.</b></span></>}</p>
      {res.problems.map(p => <p key={p.code} className={`bc-msg ${p.level === 'block' ? 'bad' : 'info'}`}>{p.level === 'block' ? <AlertTriangle size={14} /> : null}<span>{p.msg}</span></p>)}
      {!res.ok && <button type="button" className="btn sm" onClick={reset}>Pindai ulang</button>}</div>}
    {required && !(res && res.ok) && <label className="fx-lbl">Alasan pemberian TANPA pindai (mis. pemindai rusak, gelang tidak terbaca)<input value={override || ''} maxLength={200} onChange={e => onOverride(e.target.value)} placeholder="Wajib bila tidak dapat memindai — tercatat untuk audit" /></label>}
  </section>;
}
