import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import MappingView from '@/components/rme/MappingView';

export const metadata = { title: 'Mapping Unit Pengguna - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.rekam_medis.mapping'); return <Suspense><MappingView /></Suspense>; }
