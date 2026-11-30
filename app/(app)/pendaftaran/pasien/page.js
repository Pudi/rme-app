import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import PatientsView from '@/components/reg/PatientsView';

export const metadata = { title: 'Data Pasien - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.pendaftaran.pasien'); return <Suspense><PatientsView /></Suspense>; }
