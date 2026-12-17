'use client';
import { AlertTriangle, CheckCircle2, Clock, Sun, Thermometer } from 'lucide-react';

/* SIM-Farmasi (v0.107.0) — Lembar kerja sitostatika di dialog Order Dispensing: hitung-ulang BSA & dosis independen (pemeriksaan kedua apoteker)
   dan usulan BUD menurut USP <797> + stabilitas komponen. Angka dihitung server (lib/inv-bud.js); di sini hanya tampilan + tombol "Pakai usulan". */
const n2 = (v, d = 2) => (v == null || v === '' ? '–' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: d }));
const STORAGE_KEY = { RT: 'kamar', FRIDGE: '2-8' };
const hoursLabel = h => (h >= 48 ? `${n2(h / 24, 1)} hari` : `${n2(h, 1)} jam`);
const localDT = dt => { const t = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000); return t.toISOString().slice(0, 16); };

export default function CytoSheet({ ws, f, setF, editable }) {
  if (!ws) return null;
  const b = ws.bsa;
  const use = k => {
    const u = ws.bud[k];
    if (!u || !u.ok) return;
    setF(x => ({ ...x, bud: localDT(new Date(Date.now() + u.hours * 3600e3)), storage: STORAGE_KEY[k], light_protect: x.light_protect || !!u.light }));
  };
  return (
    <fieldset className="cs-sheet"><legend>Lembar kerja BSA &amp; BUD</legend>
      <div className="cs-grid">
        <div className="cs-card">
          <h5>Hitung-ulang BSA {b.ok === true ? <span className="cs-ok"><CheckCircle2 size={14} /> sesuai</span> : b.ok === false ? <span className="cs-bad"><AlertTriangle size={14} /> selisih {n2(b.diff_pct)} %</span> : null}</h5>
          <div className="cs-kv">
            <span><small>BB / TB</small><b>{n2(b.weight)} kg · {n2(b.height)} cm</b></span>
            <span><small>Mosteller</small><b>{n2(b.mosteller, 3)} m²</b></span>
            <span><small>Du Bois</small><b>{n2(b.dubois, 3)} m²</b></span>
            <span><small>Dipakai di protokol</small><b>{n2(b.used, 3)} m² <em>({b.formula === 'dubois' ? 'Du Bois' : 'Mosteller'}{b.cap ? `, batas ${n2(b.cap)}` : ''})</em></b></span>
          </div>
          {b.formula_gap_pct != null && b.formula_gap_pct > 3 && <p className="cs-note">Kedua rumus berbeda {n2(b.formula_gap_pct)} % pada pasien ini — pastikan rumus yang dipakai sesuai kebijakan RS.</p>}
        </div>
        <div className="cs-card">
          <h5>Usulan BUD <small className="muted">· {ws.bud.RT.usp != null && ws.facility === 'cat2' ? 'Kategori 2' : 'Kategori 1'} (USP &lt;797&gt;)</small></h5>
          {['RT', 'FRIDGE'].map(k => { const u = ws.bud[k]; return (
            <div key={k} className={`cs-bud ${u.ok ? '' : 'blocked'}`}>
              <span className="cs-bud-h"><Thermometer size={14} /> <b>{k === 'RT' ? 'Suhu kamar' : 'Lemari es 2–8 °C'}</b></span>
              {u.ok ? <span className="cs-bud-v"><Clock size={14} /> <b>{hoursLabel(u.hours)}</b> <small className="muted">dibatasi {u.limiting}</small></span> : <span className="cs-bad"><AlertTriangle size={14} /> tidak boleh: {u.blocked.join(', ')}</span>}
              {editable && u.ok && <button type="button" className="btn sm" onClick={() => use(k)}>Pakai usulan</button>}
            </div>); })}
          {(ws.bud.RT.light || ws.bud.FRIDGE.light) && <p className="cs-note"><Sun size={13} /> Ada komponen peka cahaya — centang “Lindungi dari cahaya”.</p>}
          {ws.bud.RT.warning && ws.bud.RT.ok && <p className="cs-note warn"><AlertTriangle size={13} /> {ws.bud.RT.warning}</p>}
          {ws.bud.RT.notes.length > 0 && <ul className="cs-notes">{ws.bud.RT.notes.map(t => <li key={t}>{t}</li>)}</ul>}
          <small className="muted">Usulan bersifat bantu hitung (tabel stabilitas awal, konservatif). Apoteker tetap memverifikasi ke label produk/literatur; BUD maksimal 14 hari.</small>
        </div>
      </div>
      <div className="ok-tbl-w"><table className="ok-tbl cs-tbl"><thead><tr><th>Obat</th><th>Dasar</th><th>Dosis terhitung</th><th>Tersimpan</th><th>Final</th><th>Hasil</th></tr></thead>
        <tbody>{ws.doses.map(d => <tr key={d.id} className={d.ok ? '' : 'cs-row-bad'}>
          <td><b>{d.name}</b></td><td>{n2(d.dose, 3)} {d.basis === 'm2' ? `${d.unit}/m²` : d.basis === 'kg' ? `${d.unit}/kg` : d.basis === 'auc' ? 'AUC' : d.unit}{d.pct !== 100 ? ` × ${d.pct}%` : ''}</td>
          <td>{d.calc == null ? '–' : `${n2(d.calc)} ${d.unit}`}</td><td>{n2(d.stored)} {d.unit}</td><td><b>{n2(d.final)} {d.unit}</b></td>
          <td>{d.ok ? <span className="cs-ok"><CheckCircle2 size={14} /> sesuai</span> : <span className="cs-bad"><AlertTriangle size={14} /> {d.issues.join('; ')}</span>}</td></tr>)}</tbody></table></div>
      {ws.ok === false && <p className="nc-callout warn"><AlertTriangle size={15} /> <span>Ada selisih pada hitung-ulang. Konfirmasi ke DPJP sebelum meracik; jangan centang “Perhitungan BSA &amp; dosis sesuai” bila belum jelas.</span></p>}
    </fieldset>);
}
