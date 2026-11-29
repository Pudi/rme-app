import { requirePage } from '@/lib/guard';
import DashboardView from '@/components/cts/DashboardView';

export const metadata = { title: 'Dashboard CTS - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.cts.dashboard');
  return <DashboardView />;
}
