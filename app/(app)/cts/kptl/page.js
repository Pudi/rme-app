import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import KptlHub from '@/components/cts/KptlHub';

export const metadata = { title: 'KPTL - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.cts.kptl');
  return <Suspense><KptlHub /></Suspense>;
}
