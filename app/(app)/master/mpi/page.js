import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import PatientsView from '@/components/reg/PatientsView';

export const metadata = { title: 'MPI Identitas Pasien - RME NOTOPURO' };
export default async function Page() { await requirePage('master.mdi.mpi'); return <Suspense><PatientsView /></Suspense>; }
