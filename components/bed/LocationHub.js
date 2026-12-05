'use client';
import { useState } from 'react';
import { Building2, ClipboardList } from 'lucide-react';
import TabHub from '../cts/TabHub';
import { nf } from '../cts/hubkit';
import LocationMaster from './LocationMaster';
import RoomRegister, { useRegisterSummary } from './RoomRegister';

/* Lokasi & Ruangan: Struktur (Gedung → Lantai → Ruangan → Kamar → Bed) + Register Ruangan (semua ruang fisik ber-kode RTN) */
const CODE = 'master.mdi.location';
export default function LocationHub() {
  const [s, reload] = useRegisterSummary();
  const [v, setV] = useState(0);
  const refresh = () => { reload(); setV(x => x + 1); };
  const tabs = [
    { key: 'struktur', label: 'Struktur Lokasi', hint: 'Gedung · Lantai · Ruangan · Kamar · Bed', Icon: Building2, code: CODE, tone: 'a', render: () => <LocationMaster key={v} embedded /> },
    { key: 'register', label: 'Register Ruang Fisik', hint: 'Semua ruang ber-kode RTN · unit PJ', Icon: ClipboardList, code: CODE, tone: 'b', render: () => <RoomRegister s={s} onChange={refresh} /> },
  ];
  const tags = s?.spaces ? { register: `${nf(s.spaces)} ruang`, struktur: s.mapped ? `${nf(s.mapped)} kamar tertaut` : null } : {};
  return <TabHub title="Lokasi & Ruangan" tabs={tabs} tags={tags} />;
}
