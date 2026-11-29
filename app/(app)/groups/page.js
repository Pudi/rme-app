import { requirePage } from '@/lib/guard';
import GroupsView from '@/components/GroupsView';

export const metadata = { title: 'Golongan User - RME' };

export default async function GroupsPage() {
  await requirePage('master.iam.roles');
  return <GroupsView />;
}
