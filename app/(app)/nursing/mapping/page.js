import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import MappingView from '@/components/nursing/MappingView';

export const metadata = { title: 'Clinical Mapping - RME NOTOPURO' };
export default async function Page() { await requirePage('master.nursing.mapping'); return <Suspense><MappingView /></Suspense>; }
