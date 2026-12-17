'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Wallet } from 'lucide-react';
import { api } from '@/lib/client';
import { useCan } from '@/components/Shell';
import { rupiahShort } from '@/components/bil/common';

/* Ringkasan biaya riil pasien aktif di Dashboard MPP → tautan ke dashboard biaya (/mpp/biaya). Tidak tampil bila tanpa hak "Biaya Riil Pasien". */
export default function CostStrip() {
  const can = useCan('svc.mpp.cost').read;
  const [d, setD] = useState(null);
  useEffect(() => { if (can) api('/api/bil/board?status=active&limit=5', 'GET', null, { background: true }).then(setD).catch(() => {}); }, [can]);
  if (!can || !d) return null;
  const k = d.kpi;
  return (
    <Link href="/mpp/biaya" className="card sa-mppstrip bl-strip">
      <span className="sa-mppstrip-ic" aria-hidden="true"><Wallet size={20} /></span>
      <span className="sa-mppstrip-t"><b>Biaya riil pasien aktif · {rupiahShort(k.total_cost)}</b>
        <small>{k.patients} pasien · rata-rata {rupiahShort(k.avg_cost)}{k.over_cap ? ` · ${k.over_cap} melebihi plafon INA-CBG` : ''}{k.unpriced_patients ? ` · ${k.unpriced_patients} belum lengkap` : ''}</small></span>
      <span className="sa-mppstrip-v"><b>{k.jkn_capped}/{k.jkn_patients}</b><small>JKN ber-plafon</small></span>
      <ChevronRight size={18} aria-hidden="true" />
    </Link>
  );
}
