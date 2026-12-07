import { requirePage } from '@/lib/guard';
import BloodBank from '@/components/bg/BloodBank';

export const metadata = { title: 'Bank Darah - RME NOTOPURO' };
export default async function Page() {
  await requirePage('svc.penunjang_medis.darah');
  return <BloodBank />;
}
