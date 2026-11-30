import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import KioskHub from '@/components/reg/KioskHub';

export const metadata = { title: 'Kiosk - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.pendaftaran.mandiri'); return <Suspense><KioskHub /></Suspense>; }
