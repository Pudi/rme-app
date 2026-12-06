import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import Census from '@/components/mpp/Census';

export const metadata = { title: 'Sensus & Kasus Rawat Inap - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.mpp.census'); return <Suspense><Census /></Suspense>; }
