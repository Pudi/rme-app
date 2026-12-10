'use client';
import { useCallback, useEffect, useState } from 'react';
import { Download, Lock, Printer, RefreshCw } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { PpiHero, Pill, downloadCsv, fmtDT } from './common';

const thisMonth = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7);
const fmtV = (v, u) => v == null ? '—' : `${String(v).replace('.', ',')}${u === 'rasio' ? '' : ` ${u}`}`;
/* Laporan indikator PPI bulanan (bab 10) — numerator/denominator transparan, kunci periode + revisi resmi (BR-013) */
export default function Report() {
  const toast = useToast();
  const canLock = useCan('svc.ppi.report.lock').write;
  const [period, setPeriod] = useState(() => { const d = new Date(`${thisMonth()}-15`); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); });
  const [unit, setUnit] = useState('');
  const [d, setD] = useState(null);
  const [lock, setLock] = useState(null);
  const load = useCallback(() => api(`/api/ppi/report?period=${period}&unit=${encodeURIComponent(unit)}`, 'GET', undefined, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [period, unit, toast]);
  useEffect(() => { load(); }, [load]);
  function csv() {
    downloadCsv(`indikator-ppi-${period}${unit ? `-${unit}` : ''}.csv`, [['Kode', 'Indikator', 'Numerator', 'Nilai numerator', 'Denominator', 'Nilai denominator', 'Pengali', 'Hasil', 'Satuan', 'Target', 'Status'],
      ...d.indicators.map(i => [i.code, i.name, i.numerator_label, i.num, i.denominator_label, i.den, i.multiplier, i.value ?? '', i.unit, i.target ?? '', i.ok == null ? '' : i.ok ? 'Tercapai' : 'Tidak tercapai'])]);
  }
  async function doLock() {
    try { await api('/api/ppi/report', 'POST', { period, note: lock.note, revision: !!d.lock }); toast(d.lock ? 'Revisi periode tersimpan' : 'Periode dikunci', period, 'ok'); setLock(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const diff = d?.live && d.indicators.some(i => { const l = d.live.indicators.find(x => x.code === i.code); return l && (l.num !== i.num || l.den !== i.den); });
  return (
    <div className="ppi-page ppi-print">
      <PpiHero title="Laporan Indikator PPI" active="svc.ppi.report" sub={d ? `Periode ${d.period}${d.unit ? ` · ${d.unit}` : ''} · hari rawat ${d.patient_days}` : 'Memuat…'}
        right={<><button className="btn ppi-ghost" onClick={() => window.print()} aria-label="Cetak"><Printer size={15} /></button>{d && <button className="btn ppi-ghost" onClick={csv} aria-label="Unduh CSV"><Download size={15} /> <span className="hide-sm">CSV</span></button>}<button className="btn ppi-ghost" onClick={load} aria-label="Muat ulang"><RefreshCw size={15} /></button></>}>
        <div className="ppi-filters">
          <label className="ppi-inl">Periode<input type="month" className="field" value={period} max={thisMonth()} onChange={e => e.target.value && setPeriod(e.target.value)} /></label>
          <label className="ppi-inl">Unit<select className="field" value={unit} onChange={e => setUnit(e.target.value)}><option value="">Seluruh RS</option>{(d?.units || []).map(u => <option key={u}>{u}</option>)}</select></label>
        </div>
      </PpiHero>
      {d?.lock ? <div className="card ppi-lockbar"><Lock size={16} aria-hidden="true" /> Periode terkunci {fmtDT(d.lock.locked_at)} oleh {d.lock.locked_name || '—'}{d.lock.revision ? ` · revisi ke-${d.lock.revision}` : ''}{d.lock.note ? ` · ${d.lock.note}` : ''}
        {diff && <Pill tone="warn">Data terkini berbeda dari snapshot</Pill>}{canLock && <button className="btn sm" onClick={() => setLock({ note: '' })}>Revisi resmi</button>}</div>
        : d && !d.unit && <div className="card ppi-lockbar open">Periode belum dikunci — angka masih dapat berubah selama validasi berlangsung.{canLock && period < thisMonth() && <button className="btn sm primary" onClick={() => setLock({ note: '' })}><Lock size={14} aria-hidden="true" /> Kunci periode</button>}</div>}
      <div className="card ppi-table-wrap">
        <table className="ppi-table">
          <thead><tr><th>Indikator</th><th>Numerator</th><th>Denominator</th><th>Hasil</th><th>Target</th></tr></thead>
          <tbody>{(d?.indicators || []).map(i => (
            <tr key={i.code} className={i.ok === false ? 'bad' : ''}>
              <td><b>{i.name}</b><small>{i.code} · v{i.version}{i.approval_ref ? ` · ${i.approval_ref}` : ''}</small></td>
              <td><b>{i.num}</b><small>{i.numerator_label}</small></td>
              <td><b>{i.den}</b><small>{i.denominator_label}</small></td>
              <td><b>{fmtV(i.value, i.unit)}</b>{i.multiplier > 1 && <small>× {i.multiplier}</small>}</td>
              <td>{i.target == null ? '—' : <>{i.direction === 'lower' ? '≤' : '≥'} {fmtV(i.target, i.unit)} {i.ok != null && <Pill tone={i.ok ? 'ok' : 'danger'}>{i.ok ? 'Tercapai' : 'Tidak'}</Pill>}</>}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <p className="ppi-foot">Numerator HAIs hanya kasus yang dikonfirmasi IPCN. Denominator hari pemakaian alat = jumlah hari kalender alat terpasang dalam periode; IDO = jumlah operasi dalam surveilans (follow-up {`30/90`} hari). Rasio pemakaian alat = hari alat ÷ hari rawat inap.</p>
      {lock && <Modal title={d.lock ? `Revisi resmi ${period}` : `Kunci periode ${period}`} onClose={() => setLock(null)} footer={<><button className="btn ghost" onClick={() => setLock(null)}>Batal</button><button className="btn primary" onClick={doLock}>Simpan</button></>}>
        <p className="ppi-hint">{d.lock ? 'Snapshot lama tetap tersimpan di jejak audit; snapshot baru menggantikan laporan resmi.' : 'Setelah dikunci, laporan memakai snapshot ini. Perubahan validasi kasus pada periode ini hanya melalui revisi resmi.'}</p>
        <label className="ppi-note">{d.lock ? 'Alasan revisi (wajib)' : 'Catatan (opsional)'}<textarea className="field" rows={3} value={lock.note} onChange={e => setLock({ note: e.target.value })} /></label>
      </Modal>}
    </div>
  );
}
