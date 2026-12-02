import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import LoincHub from '@/components/cts/LoincHub';

export const metadata = { title: 'LOINC - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.cts.loinc');
  return <Suspense><LoincHub /></Suspense>;
}
