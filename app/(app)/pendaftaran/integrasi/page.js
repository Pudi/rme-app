import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import IntegrationView from '@/components/reg/IntegrationView';

export const metadata = { title: 'Integrasi SATUSEHAT - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.pendaftaran.integrasi'); return <Suspense><IntegrationView /></Suspense>; }
