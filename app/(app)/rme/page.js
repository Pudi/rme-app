import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import UnitSelect from '@/components/rme/UnitSelect';

export const metadata = { title: 'Pilih Layanan - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.rekam_medis.layanan'); return <Suspense><UnitSelect /></Suspense>; }
