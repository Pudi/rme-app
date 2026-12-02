import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import IcdHub from '@/components/cts/IcdHub';

export const metadata = { title: 'ICD & Diagnosa Klinis - RME NOTOPURO' };

// Satu halaman untuk ICD-10, ICD-9-CM, dan Diagnosa Klinis (tab); boleh dibuka bila punya hak salah satunya
export default async function Page() {
  const { access } = await requirePage();
  if (!['master.cts.icd10', 'master.cts.icd10.icd9cm', 'master.cts.icd10.clinical_dx'].some(c => can(access, c, 'read'))) redirect('/dashboard?denied=master.cts.icd10');
  return <Suspense><IcdHub /></Suspense>;
}
