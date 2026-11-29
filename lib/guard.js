import 'server-only';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { currentUser } from './auth';

// Ke halaman login; bila cookie sesi masih ada berarti sesi berakhir (timeout/dicabut) → tampilkan AUTH-005
export async function toLogin() {
  const hadSession = !!(await cookies()).get('rme_session');
  redirect(hadSession ? '/login?reason=idle' : '/login');
}

// Dipakai di halaman server: wajib login & (opsional) punya hak akses tertentu
export async function requirePage(perm) {
  const user = await currentUser();
  if (!user) await toLogin();
  if (perm && !user.permissions.includes(perm)) redirect('/dashboard');
  return user;
}
