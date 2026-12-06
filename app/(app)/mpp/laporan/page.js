import { requirePage } from '@/lib/guard';
import Reports from '@/components/mpp/Reports';

export const metadata = { title: 'Laporan MPP - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.mpp.report'); return <Reports />; }
