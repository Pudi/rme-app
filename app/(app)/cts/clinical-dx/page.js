import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import ClinicalDxView from '@/components/cts/ClinicalDxView';

export const metadata = { title: 'Diagnosa Klinis - RME NOTOPURO' };
export default async function Page() { await requirePage('master.cts.clinical_dx'); return <Suspense><ClinicalDxView /></Suspense>; }
