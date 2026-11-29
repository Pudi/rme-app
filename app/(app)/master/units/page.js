import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import UnitsView from '@/components/UnitsView';

export const metadata = { title: 'Unit / Instalasi - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.services.units');
  return <Suspense><UnitsView /></Suspense>;
}
