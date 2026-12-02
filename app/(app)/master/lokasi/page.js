import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import LocationHub from '@/components/bed/LocationHub';

export const metadata = { title: 'Lokasi & Ruangan - RME NOTOPURO' };
export default async function Page() { await requirePage('master.mdi.location'); return <Suspense><LocationHub /></Suspense>; }
