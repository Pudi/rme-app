'use client';
import { useEffect, useState } from 'react';
import { Wallet, AlertTriangle } from 'lucide-react';
import { useCan } from '@/components/Shell';
import { CostDialog } from './CostPanel';
import { rupiah, useCostBrief } from './common';

/* Chip biaya berjalan yang melekat di identitas pasien (header EHR).
   Pasien UMUM: tampil untuk petugas/dokter yang berhak membuka EHR (hak "Lihat Biaya Berjalan"), sehingga total yang akan ditanggung pasien selalu terlihat.
   Penjamin lain: hanya untuk Kasir/Billing & MPP (biaya riil untuk kendali plafon), bukan untuk petugas klinis. */
export default function CostChip({ id, payerCode, tick }) {
  const ehr = useCan('svc.rekam_medis.worklist.cost').read;
  const kasir = useCan('svc.kasir.biaya').read;
  const mpp = useCan('svc.mpp.cost').read;
  const umum = String(payerCode || '').toUpperCase() === 'UMUM';
  const enabled = kasir || mpp || (ehr && umum);
  const [open, setOpen] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => { if (!enabled) return undefined; const t = setInterval(() => setN(x => x + 1), 90000); return () => clearInterval(t); }, [enabled]);
  const b = useCostBrief(id, enabled, `${tick}|${n}`);
  if (!enabled || !b) return null;
  const warn = b.unpriced > 0 || b.cap?.state === 'OVER';
  const label = b.basis === 'KOSONG' ? 'Belum ada biaya' : `${b.basis === 'ESTIMASI' ? '≈ ' : ''}${rupiah(b.total)}`;
  const tip = `Biaya ${b.active ? 'berjalan' : 'episode'} ${b.payer || ''}: ${rupiah(b.total)}${b.basis === 'ESTIMASI' ? ' (estimasi — tarif simulasi)' : ''}${b.unpriced ? ` · ${b.unpriced} item belum bertarif` : ''}${b.cap ? ` · ${b.cap.ratio}% dari plafon INA-CBG` : ''}. Klik untuk rincian.`;
  return (
    <>
      <button type="button" className={`chip as-chip bl-chip${umum ? ' umum' : ''}${warn ? ' warn' : ''}`} onClick={() => setOpen(true)} title={tip} aria-label={tip}>
        {warn ? <AlertTriangle size={12} aria-hidden="true" /> : <Wallet size={12} aria-hidden="true" />}
        <span className="bl-chip-l">{umum ? 'Biaya ' : 'Biaya riil '}</span><b>{label}</b>{b.unpriced > 0 && <small>+{b.unpriced}</small>}
      </button>
      {open && <CostDialog id={id} onClose={() => { setOpen(false); setN(x => x + 1); }} onLoaded={() => {}} />}
    </>
  );
}
