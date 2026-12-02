'use client';
import { useEffect } from 'react';

/* Bar cetak (tidak ikut tercetak). Bila router cetak memakai dialog browser, tampilkan printer tujuan + warna gelang
   agar petugas memilih printer yang benar (gelang biru untuk laki-laki, pink untuk perempuan). */
export default function PrintNow({ printer, band }) {
  useEffect(() => { const t = setTimeout(() => window.print(), 400); return () => clearTimeout(t); }, []);
  return (
    <div className={`print-bar no-print${band ? ` pb-${band}` : ''}`}>
      {(printer || band) && <span className="pb-target">{band && <i aria-hidden="true" />}{band ? `Gelang ${band.toUpperCase()}` : 'Printer'}{printer ? ` → pilih printer "${printer}"` : ''}</span>}
      <button className="btn primary" onClick={() => window.print()}>Cetak</button><button className="btn" onClick={() => window.close()}>Tutup</button>
    </div>
  );
}
