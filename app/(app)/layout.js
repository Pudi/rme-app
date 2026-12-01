import { currentUser, userView } from '@/lib/auth';
import { getAccessCached, permMap } from '@/lib/access';
import { pageCtx, toLogin } from '@/lib/guard';
import Shell from '@/components/Shell';
import { APP_VERSION } from '@/lib/version';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }) {
  const user = await currentUser();
  if (!user) await toLogin();
  // Menu & hak dihitung di server (RBAC + ABAC); browser hanya menerima menu yang boleh dibaca
  const access = await getAccessCached(user.id, (await pageCtx()).ip, user);
  return <Shell me={userView(user)} tree={access.tree} perms={permMap(access)} version={APP_VERSION}>{children}</Shell>;
}
