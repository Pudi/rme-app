'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { MonitorSmartphone, Ticket } from 'lucide-react';
import { useCan } from '../Shell';
import KioskView from './KioskView';
import QueueView from './QueueView';

/* Menu Kiosk: tab Pendaftaran Mandiri & Antrean. Tab Antrean hanya muncul bila punya hak "Antrean (tab di Kiosk)". */
export default function KioskHub() {
  const router = useRouter();
  const params = useSearchParams();
  const { read: canQueue } = useCan('svc.pendaftaran.mandiri.antrean');
  const tab = canQueue && params.get('tab') === 'antrean' ? 'antrean' : 'mandiri';
  const go = t => router.replace(t === 'antrean' ? '/pendaftaran/mandiri?tab=antrean' : '/pendaftaran/mandiri', { scroll: false });
  return (
    <>
      {canQueue && (
        <div className="seg kiosk-tabs" role="tablist" aria-label="Kiosk">
          <button role="tab" aria-selected={tab === 'mandiri'} className={tab === 'mandiri' ? 'on' : ''} onClick={() => go('mandiri')}><MonitorSmartphone size={16} aria-hidden="true" /> Pendaftaran Mandiri</button>
          <button role="tab" aria-selected={tab === 'antrean'} className={tab === 'antrean' ? 'on' : ''} onClick={() => go('antrean')}><Ticket size={16} aria-hidden="true" /> Antrean</button>
        </div>)}
      {tab === 'antrean' ? <QueueView /> : <KioskView />}
    </>
  );
}
