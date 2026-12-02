import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import MpiHub from '@/components/reg/MpiHub';

export const metadata = { title: 'MPI Identitas Pasien - RME NOTOPURO' };
// Satu halaman: Data Pasien & Rekonsiliasi/Merge (tab); boleh dibuka bila punya hak salah satunya
export default async function Page() {
  const { access } = await requirePage();
  if (!['master.mdi.mpi', 'master.mdi.mpi.merge'].some(c => can(access, c, 'read'))) redirect('/dashboard?denied=master.mdi.mpi');
  return <Suspense><MpiHub /></Suspense>;
}
