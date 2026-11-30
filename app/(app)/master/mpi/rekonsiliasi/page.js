import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import { ReconcileView } from '@/components/reg/PatientsView';

export const metadata = { title: 'Rekonsiliasi & Merge Pasien - RME NOTOPURO' };
export default async function Page() { await requirePage('master.mdi.mpi_merge'); return <Suspense><ReconcileView /></Suspense>; }
