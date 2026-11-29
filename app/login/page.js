import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import LoginForm from '@/components/LoginForm';

export const metadata = { title: 'Masuk - RME NOTOPURO' };

export default async function LoginPage() {
  if (await currentUser({ touch: false })) redirect('/dashboard');
  return <Suspense><LoginForm /></Suspense>;
}
