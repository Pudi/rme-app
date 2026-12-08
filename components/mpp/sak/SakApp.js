'use client';
import { useCallback, useEffect, useState } from 'react';
import { LayoutDashboard, ClipboardList, ListTodo, Settings2 } from 'lucide-react';
import { MppHero } from '../common';
import SakDashboard from './Dashboard';
import Sessions from './Sessions';
import Findings from './Findings';
import Instrument from './Instrument';

/* Evaluasi SAK — satu halaman dengan tab; status navigasi disimpan di URL agar bisa dibagikan/kembali */
const TABS = [['dash', 'Dashboard', LayoutDashboard], ['sessions', 'Sesi Evaluasi', ClipboardList], ['findings', 'Temuan & RTL', ListTodo], ['instrument', 'Instrumen & Pengaturan', Settings2]];

export default function SakApp() {
  const [nav, setNav] = useState({ tab: 'dash' });
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get('tab');
    setNav({ tab: TABS.some(x => x[0] === t) ? t : 'dash', s: sp.get('s') || null, smp: sp.get('smp') || null, f: sp.get('f') || null, period: sp.get('period') || null });
    const pop = () => { const p = new URLSearchParams(window.location.search); setNav({ tab: p.get('tab') || 'dash', s: p.get('s'), smp: p.get('smp'), f: p.get('f'), period: p.get('period') }); };
    window.addEventListener('popstate', pop); return () => window.removeEventListener('popstate', pop);
  }, []);
  const go = useCallback((next, replace = false) => {
    setNav(prev => {
      const n = { ...('tab' in next && next.tab !== prev.tab ? { tab: next.tab } : prev), ...next };
      const sp = new URLSearchParams();
      Object.entries(n).forEach(([k, v]) => { if (v && !(k === 'tab' && v === 'dash')) sp.set(k, v); });
      const url = `${window.location.pathname}${sp.toString() ? `?${sp}` : ''}`;
      try { window.history[replace ? 'replaceState' : 'pushState'](null, '', url); } catch {}
      return n;
    });
    if (!replace) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  return (
    <div className="mp sa">
      <MppHero title="Evaluasi Standar Asuhan Keperawatan (SAK)" active="svc.mpp.sak"
        sub="Audit mutu dokumentasi asuhan keperawatan lintas IGD, rawat jalan, dan rawat inap: populasi & sampel diambil otomatis, bukti dibaca langsung dari RME (read-only), auditor memvalidasi, unit menindaklanjuti.">
        <div className="sa-tabs" role="tablist" aria-label="Menu Evaluasi SAK">
          {TABS.map(([k, label, I]) => (
            <button key={k} role="tab" aria-selected={nav.tab === k} className={nav.tab === k ? 'on' : ''} onClick={() => go({ tab: k, s: null, smp: null, f: null })}>
              <I size={15} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
      </MppHero>
      {nav.tab === 'dash' && <SakDashboard nav={nav} go={go} />}
      {nav.tab === 'sessions' && <Sessions nav={nav} go={go} />}
      {nav.tab === 'findings' && <Findings nav={nav} go={go} />}
      {nav.tab === 'instrument' && <Instrument />}
    </div>
  );
}
