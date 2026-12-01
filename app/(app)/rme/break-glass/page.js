import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import BreakGlassReview from '@/components/rme/BreakGlassReview';

export const metadata = { title: 'Review Akses Darurat - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.rekam_medis.review'); return <Suspense><BreakGlassReview /></Suspense>; }
