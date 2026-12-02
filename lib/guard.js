import 'server-only';
import { redirect } from 'next/navigation';
import { cookies, headers } from 'next/headers';
import { currentUser, sessionEndReason } from './auth';
import { can, getAccessCached } from './access';

// Ke halaman login; bila cookie sesi masih ada berarti sesi berakhir (timeout/dicabut) → tampilkan AUTH-005
export async function toLogin() {
  const hadSession = !!(await cookies()).get('rme_session');
  const why = hadSession ? await sessionEndReason().catch(() => null) : null;
  redirect(why ? `/login?reason=replaced&device=${encodeURIComponent(why.device)}` : hadSession ? '/login?reason=idle' : '/login');
}

export async function pageCtx() {
  const h = await headers();
  return { ip: (h.get('x-forwarded-for') || '').split(',')[0].trim() };
}

/* Halaman server: wajib login dan (opsional) boleh MEMBACA menu tertentu (RBAC + ABAC).
   Mengembalikan { user, access } — access dipakai untuk menentukan boleh menulis atau tidak. */
export async function requirePage(menu) {
  const user = await currentUser();
  if (!user) await toLogin();
  const access = await getAccessCached(user.id, (await pageCtx()).ip, user);
  if (menu && !can(access, menu, 'read')) redirect('/dashboard?denied=' + encodeURIComponent(menu));
  return { user, access };
}
