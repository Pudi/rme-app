import { requirePage } from '@/lib/guard';
import RecoveryView from '@/components/RecoveryView';

export const metadata = { title: 'Pemulihan Akun - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.iam.recovery');
  return <RecoveryView />;
}
