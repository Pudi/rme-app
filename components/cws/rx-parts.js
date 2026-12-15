'use client';
import { Package } from 'lucide-react';
import { PREP_CATS, RACIK_FORMS, fmtDose, isRacik, racikLabel } from '@/lib/rx-racik';

/* Bagian tampilan resep yang dipakai bersama: komposer (EhrRx), Farmasi (Pharmacy), Profil obat (MedTab). v0.98.0 */

/* Penanda "Racik 1 · puyer · 10 bungkus" pada baris obat; komponen menampilkan takarannya */
export function RacikTag({ i, full }) {
  if (!isRacik(i)) return null;
  const F = RACIK_FORMS[i.racik_form];
  return <span className="rc-tag" title={racikLabel(i)}>{full ? racikLabel(i) : `Racik ${i.racik_no}`}{i.racik_dose > 0 && <i>{fmtDose(i.racik_dose)} {i.unit || ''}{F ? `/${F.liquid ? 'sdt' : F.unit}` : ''}</i>}</span>;
}

/* Bagian non-obat paket operasi (instrumen, alkes/BMHP, persiapan) — hanya baca */
export function PrepSummary({ prep, open = false, className = '' }) {
  const items = prep?.items || [];
  if (!items.length) return null;
  return (
    <details className={`rc-prep-r ${className}`} open={open}>
      <summary><Package size={14} /> <b>Paket operasi{prep.name ? ` · ${prep.name}` : ''}</b><em>{items.length}</em></summary>
      {Object.entries(PREP_CATS).map(([cat, label]) => {
        const rows = items.filter(x => x.cat === cat);
        return rows.length ? <div key={cat} className="rc-prep-g"><small>{label}</small>
          <ul>{rows.map((x, k) => <li key={k}><span>{x.name}</span>{(x.qty != null || x.unit) && <small>{x.qty != null ? `${x.qty} ` : ''}{x.unit}</small>}{x.note && <small className="muted"> · {x.note}</small>}</li>)}</ul></div> : null;
      })}
    </details>
  );
}
