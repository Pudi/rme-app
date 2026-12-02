import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import SnomedHub from '@/components/cts/SnomedHub';

export const metadata = { title: 'SNOMED CT - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.cts.snomed');
  return <Suspense><SnomedHub /></Suspense>;
}
