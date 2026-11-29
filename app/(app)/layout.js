import { currentUser, userView } from '@/lib/auth';
import { toLogin } from '@/lib/guard';
import Shell from '@/components/Shell';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }) {
  const user = await currentUser();
  if (!user) await toLogin();
  return <Shell me={userView(user)}>{children}</Shell>;
}
