import { requirePage } from '@/lib/guard';
import Monitor from '@/components/ews/Monitor';

export const metadata = { title: 'Monitor EWS - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.ews.monitor'); return <Monitor />; }
