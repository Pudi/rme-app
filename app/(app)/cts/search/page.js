import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import { redirect } from 'next/navigation';
import TerminologyHub from '@/components/cts/TerminologyHub';

export const metadata = { title: 'Terminologi - RME NOTOPURO' };

// Satu halaman untuk Pencarian, Sistem & Versi, dan Import & Rilis (tab); boleh dibuka bila punya hak salah satunya
export default async function Page() {
  const { access } = await requirePage();
  if (!['master.cts.search', 'master.cts.search.systems', 'master.cts.search.imports'].some(c => can(access, c, 'read'))) redirect('/dashboard?denied=master.cts.search');
  return <Suspense><TerminologyHub /></Suspense>;
}
