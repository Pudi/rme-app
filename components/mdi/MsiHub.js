'use client';
import { Hospital, Map as MapIcon } from 'lucide-react';
import TabHub from '../cts/TabHub';
import { useCan } from '../Shell';
import { FacilityMaster, RegionMaster } from './MdiMasters';

// MSI & Wilayah: Fasilitas Kesehatan (MSI) · Wilayah Kemendagri (hak akses per tab tetap terpisah)
export default function MsiHub() {
  const msi = useCan('master.mdi.msi').write, wil = useCan('master.mdi.msi.wilayah').write;
  const tabs = [
    { key: 'msi', label: 'Fasilitas Kesehatan (MSI)', hint: 'Kode faskes Kemenkes, PPK BPJS', Icon: Hospital, code: 'master.mdi.msi', tone: 'a', render: () => <FacilityMaster canWrite={msi} embedded /> },
    { key: 'wilayah', label: 'Wilayah', hint: 'Provinsi s.d. desa (Kemendagri)', Icon: MapIcon, code: 'master.mdi.msi.wilayah', tone: 'c', render: () => <RegionMaster canWrite={wil} embedded /> },
  ];
  return <TabHub title="MSI & Wilayah" tabs={tabs} />;
}
