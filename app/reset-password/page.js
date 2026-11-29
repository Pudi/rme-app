import { Suspense } from 'react';
import ResetPassword from '@/components/ResetPassword';

export const metadata = { title: 'Aktivasi / Pemulihan Akun - RME NOTOPURO', referrer: 'no-referrer' };

export default function Page() {
  return <Suspense><ResetPassword /></Suspense>;
}
