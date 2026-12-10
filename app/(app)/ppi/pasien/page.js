import { requirePage } from '@/lib/guard';
import { Suspense } from 'react';
import Patients from '@/components/ppi/Patients';

export const metadata = { title: 'Pasien Surveilans PPI - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.ppi.patients'); return <Suspense><Patients /></Suspense>; }
