import { requirePage } from '@/lib/guard';
import { IcuClaims } from '@/components/icu/IcuPages';

export const metadata = { title: 'Rekap Klaim ICU & Ventilator - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.icu.claim'); return <IcuClaims />; }
