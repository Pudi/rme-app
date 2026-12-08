import { requirePage } from '@/lib/guard';
import SakApp from '@/components/mpp/sak/SakApp';

export const metadata = { title: 'Evaluasi SAK - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.mpp.sak'); return <SakApp />; }
