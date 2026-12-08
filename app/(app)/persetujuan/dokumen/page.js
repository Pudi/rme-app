import { requirePage } from '@/lib/guard';
import DocumentCenter from '@/components/dcms/DocumentCenter';

export const metadata = { title: 'Dokumen & Surat Pasien - RME NOTOPURO' };
export default async function Page({ searchParams }) {
  await requirePage('svc.consent.docs');
  const s = (await searchParams) || {};
  return <DocumentCenter initialEncounter={s.encounter || ''} initialDoc={s.doc || ''} />;
}
