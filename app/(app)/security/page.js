import { requirePage } from '@/lib/guard';
import SecurityView from '@/components/SecurityView';

export const metadata = { title: 'Keamanan Saya - RME' };

export default async function SecurityPage() {
  await requirePage();
  return <SecurityView />;
}
