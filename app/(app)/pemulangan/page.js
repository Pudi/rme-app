import { requirePage } from '@/lib/guard';
import Dashboard from '@/components/dps/Dashboard';

export const metadata = { title: 'Pemulangan Pasien - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.pulang.dashboard'); return <Dashboard />; }
