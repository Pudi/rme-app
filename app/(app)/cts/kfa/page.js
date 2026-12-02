import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import KfaHub from '@/components/cts/KfaHub';

export const metadata = { title: 'KFA - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.pharmacy.kfa');
  return <Suspense><KfaHub /></Suspense>;
}
