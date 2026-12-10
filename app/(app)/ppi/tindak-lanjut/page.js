import { requirePage } from '@/lib/guard';
import Actions from '@/components/ppi/Actions';

export const metadata = { title: 'Tindak Lanjut PPI - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.ppi.action'); return <Actions />; }
