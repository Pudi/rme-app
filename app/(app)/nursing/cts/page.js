import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import CtsBuilderView from '@/components/nursing/CtsBuilderView';

export const metadata = { title: 'CTS Builder - RME NOTOPURO' };
export default async function Page() { await requirePage('master.nursing.cts'); return <Suspense><CtsBuilderView /></Suspense>; }
