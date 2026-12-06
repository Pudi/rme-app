import { requirePage } from '@/lib/guard';
import MppDashboard from '@/components/mpp/Dashboard';

export const metadata = { title: 'Dashboard MPP - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.mpp.dashboard'); return <MppDashboard />; }
