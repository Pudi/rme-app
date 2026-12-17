import { requirePage } from '@/lib/guard';
import { CaseView } from '@/components/ucod/UcodPages';

export const metadata = { title: 'Sertifikat Kematian - RME NOTOPURO' };
export default async function Page({ params }) {
  await requirePage('svc.kematian.daftar');
  const { id } = await params;
  return <CaseView encounterId={id} />;
}
