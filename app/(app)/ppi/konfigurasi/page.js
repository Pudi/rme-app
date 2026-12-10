import { requirePage } from '@/lib/guard';
import Config from '@/components/ppi/Config';

export const metadata = { title: 'Konfigurasi PPI - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.ppi.config'); return <Config />; }
