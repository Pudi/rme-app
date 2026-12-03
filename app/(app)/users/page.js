import { requirePage } from '@/lib/guard';
import UsersView from '@/components/UsersView';

export const metadata = { title: 'Master User - RME' };

export default async function UsersPage({ searchParams }) {
  await requirePage('master.iam.users');
  const sp = (await searchParams) || {};
  return <UsersView initialGroup={/^\d+$/.test(sp.group || '') ? sp.group : ''} />;
}
