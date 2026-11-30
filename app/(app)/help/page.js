import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import { GuideView } from '@/components/help/HelpViews';

export const metadata = { title: 'Panduan Penggunaan - RME NOTOPURO' };
export default async function Page() { await requirePage('help.guide'); return <Suspense><GuideView /></Suspense>; }
