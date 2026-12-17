import { requirePage } from '@/lib/guard';
import Kasir from '@/components/bil/Kasir';

export const metadata = { title: 'Biaya Pasien - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.kasir.biaya'); return <Kasir />; }
