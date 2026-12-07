'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useContext } from 'react';
import { MeCtx, ReadOnlyBadge } from '../Shell';

/* Halaman bertab dengan kartu ikon gradasi beranimasi (dipakai Terminologi, ICD & Diagnosa Klinis).
   tabs: [{ key, label, hint, Icon, code (menu hak akses), tone: a|b|c, render: () => JSX }]. Tab tanpa hak baca disembunyikan. */
export default function TabHub({ title, tabs: all, counts = {}, tags = {}, extra = null }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const perms = useContext(MeCtx)?.perms || {};
  const tabs = all.filter(t => perms[t.code]);
  const tab = tabs.find(t => t.key === params.get('tab')) || tabs[0];
  const go = key => router.replace(`${pathname}?tab=${key}`, { scroll: false });
  if (!tab) return <p className="muted">Anda tidak memiliki akses ke fitur ini.</p>;
  return (
    <div className="term-hub">
      <div className="top"><h2 style={{ margin: 0 }}>{title}</h2><div className="row" style={{ gap: 8 }}>{extra}<ReadOnlyBadge code={tab.code} /></div></div>
      <div className={`th-tabs${tabs.length > 4 ? ' many' : ''}`} role="tablist" aria-label={title} style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map(({ key, label, hint, Icon, tone }) => (
          <button key={key} role="tab" type="button" aria-selected={tab.key === key} className={`th-tab tone-${tone} ${tab.key === key ? 'on' : ''}`} onClick={() => go(key)}>
            <span className="th-ic" aria-hidden="true"><Icon size={20} /></span>
            <span className="th-txt"><b>{label}</b><small>{counts[key] || hint}</small>{tags[key] && <em className="th-tag">{tags[key]}</em>}</span>
          </button>
        ))}
      </div>
      <div className="th-panel" key={tab.key} role="tabpanel" aria-label={tab.label}>{tab.render()}</div>
    </div>
  );
}
