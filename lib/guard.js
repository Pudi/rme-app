import 'server-only';
import { redirect } from 'next/navigation';
import { currentUser } from './auth';

// Dipakai di halaman server: wajib login & (opsional) punya hak akses tertentu
export async function requirePage(perm) {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (perm && !user.permissions.includes(perm)) redirect('/dashboard');
  return user;
}
