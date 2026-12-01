import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import Worklist from '@/components/rme/Worklist';

export const metadata = { title: 'Worklist Pasien - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.rekam_medis.worklist'); return <Suspense><Worklist /></Suspense>; }
