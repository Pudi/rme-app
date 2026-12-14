import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { can, getAccess } from '@/lib/access';
import { labelData, TRES_MENU, MENU } from '@/lib/cws';
import { labelHtml, labelCss, sizeOf } from '@/lib/etiket';
import PrintNow from '../../[kind]/[id]/PrintNow';

export const metadata = { title: 'Cetak Etiket Obat - RME NOTOPURO' };

/* Etiket obat (TRES · E) lewat dialog cetak browser — pilih printer thermal etiket & ukuran kertas sesuai pengaturan.
   Cetak langsung tanpa dialog dilakukan dari Farmasi lewat QZ Tray dengan tata letak yang sama (lib/etiket.js). */
export default async function Page({ params, searchParams }) {
  const { id } = await params;
  const sp = (await searchParams) || {};
  const user = await currentUser();
  if (!user) redirect('/login');
  const access = await getAccess(user, {});
  if (![MENU.farmasi, TRES_MENU.etiket].some(m => can(access, m, 'read'))) redirect('/dashboard');
  const d = await labelData(id);
  if (!d) notFound();
  if (!d.compounded_at && d.status !== 'dispensed') return <main className="print-page"><p>Etiket dapat dicetak setelah obat selesai diracik/disiapkan.</p></main>;
  const z = sizeOf(sp.size);
  const items = sp.items ? String(sp.items).split(',') : undefined;
  return (
    <main className="print-page et-page">
      {/* @page hanya dimuat di halaman etiket ini */}
      <style>{`@media print { @page { size: ${z.w}mm ${z.h}mm; margin: 0 } body:has(.et-page) .et-page { padding: 0 !important; gap: 0 !important } }
        body:has(.et-page) .et-wrap { display: flex; flex-direction: column; gap: 4mm } @media print { body:has(.et-page) .et-wrap { gap: 0 } }
        @media screen { body:has(.et-page) .et { outline: 1px dashed #999 } }
        ${labelCss(z.w, z.h)}`}</style>
      <PrintNow printer={sp.printer} />
      <div className="et-wrap" dangerouslySetInnerHTML={{ __html: labelHtml(d, { w: z.w, h: z.h, items }) }} />
    </main>
  );
}
