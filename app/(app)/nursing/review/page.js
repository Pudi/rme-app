import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import ReviewView from '@/components/nursing/ReviewView';

export const metadata = { title: 'Review & Persetujuan Keperawatan - RME NOTOPURO' };
export default async function Page() { await requirePage('master.nursing.review'); return <Suspense><ReviewView /></Suspense>; }
