import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import MsiHub from '@/components/mdi/MsiHub';

export const metadata = { title: 'MSI & Wilayah - RME NOTOPURO' };
// Satu halaman: Fasilitas Kesehatan (MSI) & Wilayah (tab); boleh dibuka bila punya hak salah satunya
export default async function Page() {
  const { access } = await requirePage();
  if (!['master.mdi.msi', 'master.mdi.msi.wilayah'].some(c => can(access, c, 'read'))) redirect('/dashboard?denied=master.mdi.msi');
  return <Suspense><MsiHub /></Suspense>;
}
