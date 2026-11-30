import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import DenahView from '@/components/bed/DenahView';

export const metadata = { title: 'Denah Bed - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.bed.denah'); return <Suspense><DenahView /></Suspense>; }
