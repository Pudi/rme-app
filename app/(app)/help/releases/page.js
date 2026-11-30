import { requirePage } from '@/lib/guard';
import { ReleasesView } from '@/components/help/HelpViews';

export const metadata = { title: 'Catatan Rilis - RME NOTOPURO' };
export default async function Page() { await requirePage('help.releases'); return <ReleasesView />; }
