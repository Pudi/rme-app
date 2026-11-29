import { requirePage } from '@/lib/guard';
import SystemsView from '@/components/cts/SystemsView';

export const metadata = { title: 'Sistem & Versi Terminologi - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.cts.systems');
  return <SystemsView />;
}
