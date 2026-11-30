import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import QueueView from '@/components/reg/QueueView';

export const metadata = { title: 'Antrean - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.pendaftaran.antrean'); return <Suspense><QueueView /></Suspense>; }
