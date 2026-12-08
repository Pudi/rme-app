import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import Capacity from '@/components/bed/Capacity';

export const metadata = { title: 'Kapasitas & SK - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.bed.capacity'); return <Suspense><Capacity /></Suspense>; }
