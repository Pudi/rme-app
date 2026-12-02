'use client';
import { Library, Search, Upload } from 'lucide-react';
import { useSystems } from './common';
import TabHub from './TabHub';
import SearchView from './SearchView';
import SystemsView from './SystemsView';
import ImportsView from './ImportsView';

// Terminologi: Pencarian · Sistem & Versi · Import & Rilis (hak akses per tab tetap terpisah)
const TABS = [
  { key: 'cari', label: 'Pencarian', hint: 'Kode, istilah & sinonim', Icon: Search, code: 'master.cts.search', tone: 'a', render: () => <SearchView embedded /> },
  { key: 'sistem', label: 'Sistem & Versi', hint: 'URI kanonis, lisensi, rilis', Icon: Library, code: 'master.cts.search.systems', tone: 'b', render: () => <SystemsView embedded /> },
  { key: 'import', label: 'Import & Rilis', hint: 'Muat rilis resmi & berkas', Icon: Upload, code: 'master.cts.search.imports', tone: 'c', render: () => <ImportsView embedded /> },
];
export default function TerminologyHub() {
  const systems = useSystems();
  const total = systems.reduce((a, s) => a + (s.concepts || 0), 0);
  const counts = systems.length ? { cari: `${total.toLocaleString('id-ID')} konsep`, sistem: `${systems.filter(s => s.concepts).length}/${systems.length} sistem terisi` } : {};
  return <TabHub title="Terminologi" tabs={TABS} counts={counts} />;
}
