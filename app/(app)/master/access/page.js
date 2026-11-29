import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import AccessView from '@/components/AccessView';

export const metadata = { title: 'Hak Akses Menu - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.iam.access');
  return <Suspense><AccessView /></Suspense>;
}
