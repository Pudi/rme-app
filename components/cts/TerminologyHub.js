'use client';
import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Library, Search, Upload } from 'lucide-react';
import { useCan, ReadOnlyBadge } from '../Shell';
import { useSystems } from './common';
import SearchView from './SearchView';
import SystemsView from './SystemsView';
import ImportsView from './ImportsView';

/* Satu halaman Terminologi: Pencarian · Sistem & Versi · Import & Rilis.
   Tiap tab tetap memakai hak aksesnya sendiri (master.cts.search / .systems / .imports). */
const TABS = [
  { key: 'cari', label: 'Pencarian', hint: 'Kode, istilah & sinonim', Icon: Search, code: 'master.cts.search', View: SearchView, tone: 'a' },
  { key: 'sistem', label: 'Sistem & Versi', hint: 'URI kanonis, lisensi, rilis', Icon: Library, code: 'master.cts.search.systems', View: SystemsView, tone: 'b' },
  { key: 'import', label: 'Import & Rilis', hint: 'Muat rilis resmi & berkas', Icon: Upload, code: 'master.cts.search.imports', View: ImportsView, tone: 'c' },
];

export default function TerminologyHub() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const perms = { cari: useCan(TABS[0].code).read, sistem: useCan(TABS[1].code).read, import: useCan(TABS[2].code).read };
  const tabs = TABS.filter(t => perms[t.key]);
  const want = params.get('tab');
  const tab = tabs.find(t => t.key === want) || tabs[0];
  const systems = useSystems();
  const [stats, setStats] = useState(null);
  useEffect(() => {
    if (!systems.length) return;
    setStats({ systems: systems.length, loaded: systems.filter(s => s.concepts).length, concepts: systems.reduce((a, s) => a + (s.concepts || 0), 0) });
  }, [systems]);
  const go = key => router.replace(`${pathname}?tab=${key}`, { scroll: false });
  if (!tab) return <p className="muted">Anda tidak memiliki akses ke fitur Terminologi.</p>;
  const counts = { cari: stats ? `${stats.concepts.toLocaleString('id-ID')} konsep` : null, sistem: stats ? `${stats.loaded}/${stats.systems} sistem terisi` : null, import: null };
  return (
    <div className="term-hub">
      <div className="top"><h2 style={{ margin: 0 }}>Terminologi</h2><ReadOnlyBadge code={tab.code} /></div>
      <div className="th-tabs" role="tablist" aria-label="Fitur terminologi">
        {tabs.map(({ key, label, hint, Icon, tone }) => (
          <button key={key} role="tab" type="button" aria-selected={tab.key === key} className={`th-tab tone-${tone} ${tab.key === key ? 'on' : ''}`} onClick={() => go(key)}>
            <span className="th-ic" aria-hidden="true"><Icon size={20} /></span>
            <span className="th-txt"><b>{label}</b><small>{counts[key] || hint}</small></span>
          </button>
        ))}
      </div>
      <div className="th-panel" key={tab.key} role="tabpanel" aria-label={tab.label}>
        <tab.View embedded />
      </div>
    </div>
  );
}
