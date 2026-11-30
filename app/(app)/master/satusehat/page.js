import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import IntegrationView from '@/components/reg/IntegrationView';

export const metadata = { title: 'Konektor SATUSEHAT - RME NOTOPURO' };
export default async function Page() { await requirePage('master.mdi.satusehat'); return <Suspense><IntegrationView /></Suspense>; }
