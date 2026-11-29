import { requirePage } from '@/lib/guard';
import LogView from '@/components/LogView';

export const metadata = { title: 'Log Login - RME' };

export default async function LogPage() {
  await requirePage('master.iam.audit');
  return <LogView />;
}
