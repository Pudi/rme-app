import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import LoginForm from '@/components/LoginForm';

export const metadata = { title: 'Masuk - RME' };

export default async function LoginPage() {
  if (await currentUser()) redirect('/dashboard');
  return <LoginForm />;
}
