import { requirePage } from '@/lib/guard';
import Audit from '@/components/ppi/Audit';

export const metadata = { title: 'Audit Program PPI - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.ppi.program'); return <Audit />; }
