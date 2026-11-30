import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import RequestView from '@/components/bed/RequestView';

export const metadata = { title: 'Permintaan Bed - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.bed.request'); return <Suspense><RequestView /></Suspense>; }
