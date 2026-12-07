import { Accessibility, HeartHandshake, Megaphone, ShieldCheck, Stethoscope } from 'lucide-react';

/* Kategori Planning (pendekatan pelayanan kesehatan paripurna) — dipakai bagian P SOAP & tampilan CPPT */
export const PLAN_TYPES = [
  { k: 'promotif', label: 'Promotif', desc: 'Edukasi & peningkatan kesehatan', icon: Megaphone },
  { k: 'preventif', label: 'Preventif', desc: 'Pencegahan penyakit/komplikasi', icon: ShieldCheck },
  { k: 'kuratif', label: 'Kuratif', desc: 'Pengobatan & tindakan', icon: Stethoscope },
  { k: 'rehabilitatif', label: 'Rehabilitatif', desc: 'Pemulihan fungsi', icon: Accessibility },
  { k: 'paliatif', label: 'Paliatif', desc: 'Kenyamanan & kualitas hidup', icon: HeartHandshake },
];
export const PLAN_LABEL = Object.fromEntries(PLAN_TYPES.map(t => [t.k, t.label]));
export const planTypeText = list => (list || []).map(k => PLAN_LABEL[k]).filter(Boolean).join(', ');
