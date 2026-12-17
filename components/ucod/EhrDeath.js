'use client';
import CertEditor from './CertEditor';

/* Tab "Sertifikat Kematian" di EHR (v0.103.0): penyusun yang sama dengan halaman /kematian, tertanam di episode pasien. */
export default function EhrDeath({ id, reload }) {
  return <div className="ehr-stack"><CertEditor encounterId={id} inEhr onChanged={() => reload?.(true)} /></div>;
}
