import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import NursingView from '@/components/nursing/NursingView';

export const metadata = { title: 'Master Keperawatan - RME NOTOPURO' };
export default async function Page() { await requirePage('master.nursing.terms'); return <Suspense><NursingView /></Suspense>; }
