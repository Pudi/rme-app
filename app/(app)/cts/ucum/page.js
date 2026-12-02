import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import UcumHub from '@/components/cts/UcumHub';

export const metadata = { title: 'UCUM (Satuan) - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.cts.ucum');
  return <Suspense><UcumHub /></Suspense>;
}
