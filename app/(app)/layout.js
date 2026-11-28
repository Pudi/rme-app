import { redirect } from 'next/navigation';
import { currentUser, userView } from '@/lib/auth';
import Shell from '@/components/Shell';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }) {
  const user = await currentUser();
  if (!user) redirect('/login');
  return <Shell me={userView(user)}>{children}</Shell>;
}
