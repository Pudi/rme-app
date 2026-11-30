'use client';
import { useEffect } from 'react';

export default function PrintNow() {
  useEffect(() => { const t = setTimeout(() => window.print(), 400); return () => clearTimeout(t); }, []);
  return <div className="print-bar no-print"><button className="btn primary" onClick={() => window.print()}>Cetak</button><button className="btn" onClick={() => window.close()}>Tutup</button></div>;
}
