import { requirePage } from '@/lib/guard';
import CostBoard from '@/components/mpp/CostBoard';

export const metadata = { title: 'Biaya Riil Pasien - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.mpp.cost'); return <CostBoard />; }
