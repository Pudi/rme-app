import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import CommandCenter from '@/components/bed/CommandCenter';

export const metadata = { title: 'Command Center - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.bed.dashboard'); return <Suspense><CommandCenter /></Suspense>; }
