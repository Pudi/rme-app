import { notFound, redirect } from 'next/navigation';
import { requirePage } from '@/lib/guard';
import { getSystem } from '@/lib/cts';
import BrowserView from '@/components/cts/BrowserView';

// Penjelajah per sistem terminologi; hak akses mengikuti menu sistem (mis. master.cts.icd10)
export default async function Page({ params }) {
  const sys = (await params).system;
  // ICD-10 & ICD-9-CM kini tab di halaman ICD & Diagnosa Klinis
  if (sys === 'KPTL') redirect('/cts/kptl');
  if (sys === 'LOINC') redirect('/cts/loinc');
  if (sys === 'UCUM') redirect('/cts/ucum');
  if (sys === 'KFA') redirect('/cts/kfa');
  if (sys === 'ATC') redirect('/cts/atc');
  if (sys === 'SNOMED') redirect('/cts/snomed');
  if (sys === 'ICD10' || sys === 'ICD9CM') redirect(`/cts/icd?tab=${sys === 'ICD10' ? 'icd10' : 'icd9'}`);
  const s = await getSystem((await params).system);
  if (!s) notFound();
  await requirePage(s.menu_code);
  return <BrowserView system={s.code} />;
}

export async function generateMetadata({ params }) {
  return { title: `${(await params).system} - CTS RME NOTOPURO` };
}
