import { requirePage } from '@/lib/guard';
import Analytics from '@/components/ews/Analytics';

export const metadata = { title: 'Analitik EWS - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.ews.analytics'); return <Analytics />; }
