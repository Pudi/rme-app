import { requirePage } from '@/lib/guard';
import { IcuMonitor } from '@/components/icu/IcuPages';

export const metadata = { title: 'Monitor Pasien Intensif - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.icu.monitor'); return <IcuMonitor />; }
