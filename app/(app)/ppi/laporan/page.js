import { requirePage } from '@/lib/guard';
import Report from '@/components/ppi/Report';

export const metadata = { title: 'Laporan PPI - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.ppi.report'); return <Report />; }
