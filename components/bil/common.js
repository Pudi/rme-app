'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { CATS, CAT_KEYS, rupiah, rupiahShort } from '@/lib/bil-calc';

export { CATS, CAT_KEYS, rupiah, rupiahShort };

/* Dasar tarif yang dipakai menghitung total: resmi (daftar tarif berlaku) / estimasi (simulasi, belum SK) / kosong */
export const BASIS = {
  RESMI: ['Tarif resmi', 'bl-b-ok', 'Dihitung dari daftar tarif yang berlaku di Master Tarif.'],
  ESTIMASI: ['Estimasi', 'bl-b-warn', 'Memakai daftar tarif simulasi (belum SK resmi). Angka bersifat perkiraan sampai tarif resmi diberlakukan di Master Tarif.'],
  KOSONG: ['Belum ada tarif', 'bl-b-none', 'Belum ada baris yang bertarif. Lengkapi Master Tarif / pemetaan penunjang.'],
};
export const BasisBadge = ({ basis, small }) => {
  const [l, c, t] = BASIS[basis] || BASIS.KOSONG;
  return <span className={`bl-badge ${c}${small ? ' sm' : ''}`} title={t}>{l}</span>;
};

export const CAP_STATE = { OK: ['Dalam plafon', 'ok'], WARN: ['Mendekati plafon', 'warn'], OVER: ['Melebihi plafon', 'over'] };

/* Batang komposisi biaya per kategori (satu batang bertumpuk + legenda) */
export function CatBar({ by, total, legend = true }) {
  const sum = total ?? Object.values(by || {}).reduce((a, b) => a + b, 0);
  if (!sum) return <div className="bl-cat0">Belum ada biaya bertarif.</div>;
  return (
    <div className="bl-cats">
      <div className="bl-stack" role="img" aria-label={`Komposisi biaya: ${CAT_KEYS.filter(k => by[k] > 0).map(k => `${CATS[k][0]} ${Math.round((by[k] / sum) * 100)}%`).join(', ')}`}>
        {CAT_KEYS.map(k => by[k] > 0 && <span key={k} className={`bl-seg c-${CATS[k][1]}`} style={{ flexGrow: by[k] }} title={`${CATS[k][0]} ${rupiah(by[k])}`} />)}
      </div>
      {legend && <ul className="bl-legend">{CAT_KEYS.map(k => by[k] > 0 && <li key={k}><i className={`c-${CATS[k][1]}`} aria-hidden="true" /><span>{CATS[k][0]}</span><b>{rupiahShort(by[k])}</b></li>)}</ul>}
    </div>
  );
}

/* Bar plafon INA-CBG: biaya riil vs tarif paket */
export function CapBar({ cap, total }) {
  if (!cap) return null;
  const pct = Math.min(100, cap.ratio);
  const [label, tone] = CAP_STATE[cap.state] || CAP_STATE.OK;
  return (
    <div className={`bl-cap s-${tone}`}>
      <div className="bl-cap-top"><span>Plafon INA-CBG{cap.cbg_code ? ` · ${cap.cbg_code}` : ''}</span><b>{cap.ratio.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%</b></div>
      <span className="bl-cap-bar" role="img" aria-label={`Biaya ${cap.ratio}% dari plafon`}><span style={{ width: `${pct}%` }} /></span>
      <div className="bl-cap-sub"><span>{rupiah(total)} dari {rupiah(cap.cbg_tariff)}</span>
        <b>{cap.headroom >= 0 ? `Sisa ${rupiah(cap.headroom)}` : `Lebih ${rupiah(-cap.headroom)}`}</b><em>{label}</em></div>
    </div>
  );
}

/* Ringkasan biaya satu episode (untuk chip header) — null bila pengguna tidak berhak / belum dimuat */
export function useCostBrief(id, enabled, tick) {
  const [b, setB] = useState(null);
  useEffect(() => {
    if (!enabled || !id) return undefined;
    let live = true;
    api(`/api/bil/encounters/${id}?brief=1`, 'GET', null, { background: true }).then(d => live && setB(d)).catch(() => live && setB(null));
    return () => { live = false; };
  }, [enabled, id, tick]);
  return b;
}

export const fmtTgl = s => (s ? new Date(`${String(s).slice(0, 10)}T00:00:00+07:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }) : '—');
export const todayJk = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
