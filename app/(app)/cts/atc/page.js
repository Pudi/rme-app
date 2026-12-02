import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import AtcHub from '@/components/cts/AtcHub';

export const metadata = { title: 'Klasifikasi ATC - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.pharmacy.atc');
  return <Suspense><AtcHub /></Suspense>;
}
