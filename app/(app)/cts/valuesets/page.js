import { requirePage } from '@/lib/guard';
import ValueSetsView from '@/components/cts/ValueSetsView';

export const metadata = { title: 'ValueSet - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.cts.valueset');
  return <ValueSetsView />;
}
