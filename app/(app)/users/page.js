import { requirePage } from '@/lib/guard';
import UsersView from '@/components/UsersView';

export const metadata = { title: 'Master User - RME' };

export default async function UsersPage() {
  await requirePage('master.iam.users');
  return <UsersView />;
}
