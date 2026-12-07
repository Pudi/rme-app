import { requirePage } from '@/lib/guard';
import { EpisodeConsent } from '@/components/dcms/ConsentDashboard';

export const metadata = { title: 'Persetujuan Episode - RME NOTOPURO' };
export default async function Page({ params }) {
  await requirePage('svc.consent.dashboard');
  const { encounterId } = await params;
  return <EpisodeConsent encounterId={encounterId} />;
}
