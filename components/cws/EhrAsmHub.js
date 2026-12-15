'use client';
import { useEffect, useMemo, useState } from 'react';
import { Biohazard, ClipboardCheck, ShieldPlus } from 'lucide-react';
import { Assessments } from './EhrAssessment';
import EhrPpi from '../ppi/EhrPpi';
import ChemoTab from '../onko/ChemoTab';

/* Pengkajian (v0.96.0) — satu menu untuk semua jenis pengkajian di EHR: Alergi & Pengkajian umum, Pengkajian PPI, dan Kemoterapi.
   Sebelumnya PPI dan Kemoterapi menjadi menu tersendiri di "Lainnya". Tautan lama (#ppi, #kemo) diarahkan ke sini oleh Ehr.js. */
export default function AsmHub({ sub, ppiRead, ...ctx }) {
  const drafts = (ctx.d.assessments || []).filter(a => a.status === 'draft').length;
  const secs = useMemo(() => [['umum', 'Alergi & pengkajian', ClipboardCheck, drafts || null], ...(ppiRead ? [['ppi', 'Pengkajian PPI', ShieldPlus, null]] : []), ['kemo', 'Kemoterapi', Biohazard, null]], [drafts, ppiRead]);
  const [sec, setSec] = useState(() => (secs.some(s => s[0] === sub?.k) ? sub.k : 'umum'));
  // go('ppi') / go('kemo') dari tempat lain saat tab ini sudah terbuka
  useEffect(() => { if (sub && secs.some(s => s[0] === sub.k)) setSec(sub.k); }, [sub, secs]);
  const cur = secs.some(s => s[0] === sec) ? sec : 'umum';
  return (
    <div className="ehr-stack ah">
      <div className="seg ah-seg" role="tablist" aria-label="Jenis pengkajian">{secs.map(([k, l, I, n]) =>
        <button key={k} type="button" role="tab" aria-selected={cur === k} className={cur === k ? 'on' : ''} onClick={() => setSec(k)}><I size={14} aria-hidden="true" /> {l}{n && <em>{n}</em>}</button>)}</div>
      {cur === 'umum' && <Assessments {...ctx} />}
      {cur === 'ppi' && <EhrPpi id={ctx.id} toast={ctx.toast} />}
      {cur === 'kemo' && <ChemoTab {...ctx} />}
    </div>
  );
}
