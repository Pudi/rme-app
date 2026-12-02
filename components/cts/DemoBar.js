'use client';
import { useState } from 'react';
import { FlaskConical, Trash2 } from 'lucide-react';
import { api } from '@/lib/client';
import { InfoTip, useToast } from '../ui';
import { useCan } from '../Shell';

/* Penanda & kendali DATA CONTOH (dummy) KFA/ATC: pil di samping judul + tombol muat/hapus di tab Import */
const MENU = { KFA: 'master.pharmacy.kfa', ATC: 'master.pharmacy.atc' };
export function DemoPill({ n }) {
  if (!n) return null;
  return <span className="demo-pill"><FlaskConical size={13} /> Data contoh · {n}
    <InfoTip>Data ini <b>dummy untuk uji coba</b>, bukan data resmi KFA/WHO. Kode, produsen, dan merek bersifat fiktif. Data contoh terhapus otomatis saat data resmi dimuat (sinkron SATUSEHAT atau import berkas).</InfoTip></span>;
}
export function DemoActions({ system, n, total, onChange }) {
  const toast = useToast();
  const { write } = useCan(MENU[system]);
  const [busy, setBusy] = useState(false);
  if (!write) return null;
  async function run(action) {
    if (action === 'clear' && !confirm('Hapus semua data contoh ' + system + '?')) return;
    setBusy(true);
    try { const r = await api('/api/cts/demo', 'POST', { system, action }); toast(action === 'load' ? 'Data contoh dimuat' : 'Data contoh dihapus', action === 'load' ? `${r.loaded} konsep ${system} contoh.` : `${r.removed} konsep dihapus.`); onChange(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
    setBusy(false);
  }
  return (
    <section className="card demo-box">
      <h3 className="row"><FlaskConical size={18} /> Data contoh untuk uji coba <InfoTip>Dipakai untuk mencoba tampilan dan alur sebelum data resmi tersedia. Terhapus otomatis begitu data resmi masuk.</InfoTip></h3>
      <div className="row" style={{ gap: 8 }}>
        {n ? <button className="btn ghost-danger" disabled={busy} onClick={() => run('clear')}><Trash2 size={16} /> Hapus data contoh ({n})</button>
          : <button className="btn" disabled={busy || total > 0} onClick={() => run('load')} title={total > 0 ? 'Sudah ada data resmi' : undefined}><FlaskConical size={16} /> Muat data contoh</button>}
      </div>
    </section>
  );
}
