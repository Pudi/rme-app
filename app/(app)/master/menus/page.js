import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import MenusView from '@/components/MenusView';

export const metadata = { title: 'Manajemen Menu - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.iam.menus');
  return <Suspense><MenusView /></Suspense>;
}
