import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import PoliciesView from '@/components/PoliciesView';

export const metadata = { title: 'Kebijakan ABAC - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.iam.policies');
  return <Suspense><PoliciesView /></Suspense>;
}
