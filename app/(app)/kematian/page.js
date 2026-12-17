import { requirePage } from '@/lib/guard';
import { KematianPage } from '@/components/ucod/UcodPages';

export const metadata = { title: 'Sertifikat Kematian - RME NOTOPURO' };
export default async function Page({ searchParams }) {
  await requirePage('svc.kematian.daftar');
  const sp = (await searchParams) || {};
  return <KematianPage tab={['daftar', 'koder', 'simulator', 'aturan'].includes(sp.tab) ? sp.tab : 'daftar'} />;
}
