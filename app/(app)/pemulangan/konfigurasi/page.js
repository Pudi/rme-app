import { requirePage } from '@/lib/guard';
import Config from '@/components/dps/Config';

export const metadata = { title: 'Konfigurasi Pemulangan - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.pulang.config'); return <Config />; }
