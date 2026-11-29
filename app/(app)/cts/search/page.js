import { requirePage } from '@/lib/guard';
import SearchView from '@/components/cts/SearchView';

export const metadata = { title: 'Terminology Search - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.cts.search');
  return <SearchView />;
}
