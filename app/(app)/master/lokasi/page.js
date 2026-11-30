import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import LocationMaster from '@/components/bed/LocationMaster';

export const metadata = { title: 'Lokasi & Ruangan - RME NOTOPURO' };
export default async function Page() { await requirePage('master.mdi.location'); return <Suspense><LocationMaster /></Suspense>; }
