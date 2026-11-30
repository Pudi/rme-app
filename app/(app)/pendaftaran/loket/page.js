import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import LoketView from '@/components/reg/LoketView';

export const metadata = { title: 'Loket Admisi - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.pendaftaran.loket'); return <Suspense><LoketView /></Suspense>; }
