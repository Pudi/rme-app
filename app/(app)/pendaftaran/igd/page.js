import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import IgdView from '@/components/reg/IgdView';

export const metadata = { title: 'IGD – Pendaftaran Cepat - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.pendaftaran.igd'); return <Suspense><IgdView /></Suspense>; }
