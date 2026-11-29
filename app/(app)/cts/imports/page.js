import { requirePage } from '@/lib/guard';
import ImportsView from '@/components/cts/ImportsView';

export const metadata = { title: 'Import & Versi Rilis - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.cts.imports');
  return <ImportsView />;
}
