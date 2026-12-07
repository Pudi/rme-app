import { requirePage } from '@/lib/guard';
import Config from '@/components/ews/Config';

export const metadata = { title: 'Konfigurasi EWS - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.ews.config'); return <Config />; }
