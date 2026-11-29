import { requirePage } from '@/lib/guard';
import MappingView from '@/components/cts/MappingView';

export const metadata = { title: 'Mapping Workbench - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.cts.mapping');
  return <MappingView />;
}
