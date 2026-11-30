import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import KioskView from '@/components/reg/KioskView';

export const metadata = { title: 'Pendaftaran Mandiri - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.pendaftaran.mandiri'); return <Suspense><KioskView /></Suspense>; }
