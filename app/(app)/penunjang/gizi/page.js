import { requirePage } from '@/lib/guard';
import NutritionDesk from '@/components/bg/NutritionDesk';

export const metadata = { title: 'Instalasi Gizi - RME NOTOPURO' };
export default async function Page() {
  await requirePage('svc.penunjang_medis.gizi');
  return <NutritionDesk />;
}
