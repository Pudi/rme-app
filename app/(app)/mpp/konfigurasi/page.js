import { requirePage } from '@/lib/guard';
import Config from '@/components/mpp/Config';

export const metadata = { title: 'Konfigurasi MPP - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.mpp.config'); return <Config />; }
