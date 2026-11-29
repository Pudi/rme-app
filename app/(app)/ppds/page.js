import { requirePage } from '@/lib/guard';
import PpdsView from '@/components/PpdsView';

export const metadata = { title: 'Akses PPDS - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.iam.ppds');
  return <PpdsView />;
}
