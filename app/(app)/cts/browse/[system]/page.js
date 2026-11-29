import { notFound } from 'next/navigation';
import { requirePage } from '@/lib/guard';
import { getSystem } from '@/lib/cts';
import BrowserView from '@/components/cts/BrowserView';

// Penjelajah per sistem terminologi; hak akses mengikuti menu sistem (mis. master.cts.icd10)
export default async function Page({ params }) {
  const s = await getSystem((await params).system);
  if (!s) notFound();
  await requirePage(s.menu_code);
  return <BrowserView system={s.code} />;
}

export async function generateMetadata({ params }) {
  return { title: `${(await params).system} - CTS RME NOTOPURO` };
}
