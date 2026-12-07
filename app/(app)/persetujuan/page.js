import { requirePage } from '@/lib/guard';
import ConsentDashboard from '@/components/dcms/ConsentDashboard';

export const metadata = { title: 'Persetujuan Pasien - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.consent.dashboard'); return <ConsentDashboard />; }
