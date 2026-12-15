import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import { GROUPS } from '@/lib/report-const';
import ReportHub from '@/components/rpt/ReportHub';

export const metadata = { title: 'Laporan & Statistik - RME NOTOPURO' };

// Satu halaman untuk semua kelompok laporan (tab); boleh dibuka bila punya hak baca salah satu kelompok
export default async function Page() {
  const { access } = await requirePage();
  if (!Object.values(GROUPS).some(g => can(access, g.menu, 'read'))) redirect('/dashboard?denied=svc.laporan');
  return <Suspense><ReportHub /></Suspense>;
}
