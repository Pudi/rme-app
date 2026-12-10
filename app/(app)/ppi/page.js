import { requirePage } from '@/lib/guard';
import Dashboard from '@/components/ppi/Dashboard';

export const metadata = { title: 'Surveilans PPI - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.ppi.dashboard'); return <Dashboard />; }
