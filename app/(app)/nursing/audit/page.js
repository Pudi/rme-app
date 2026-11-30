import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import AuditView from '@/components/nursing/AuditView';

export const metadata = { title: 'Audit Master Keperawatan - RME NOTOPURO' };
export default async function Page() { await requirePage('master.nursing.audit'); return <Suspense><AuditView /></Suspense>; }
