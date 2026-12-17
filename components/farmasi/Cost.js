'use client';
import { useEffect, useState } from 'react';
import { AlertTriangle, Calculator, Info, Settings2 } from 'lucide-react';
import { Modal } from '../ui';
import { Empty, Field, Kpi, Seg, Skel, Tag, nf, rp, useInv, useInvCtx, usePost } from './Common';

/* Unit cost ABC (v0.107.0): biaya per resep = HPP batch + menit aktivitas × tarif tenaga + biaya tidak langsung; dibandingkan dengan harga jual (Master Tarif › Harga Obat & BMHP).
   Menit standar & tarif adalah asumsi awal — ubah di panel Asumsi setelah studi waktu-gerak / data keuangan RS. */
export default function Cost() {
  const { perm } = useInvCtx();
  const [days, setDays] = useState('30');
  const { d, load, loading } = useInv('unit_cost', { days });
  const [edit, setEdit] = useState(false);
  if (loading && !d) return <div className="sf-pane"><Skel n={3} /></div>;
  if (!d) return <div className="sf-pane"><Empty I={Calculator} title="Unit cost tidak dapat dimuat">Memerlukan hak akses Mutu atau Pengadaan.</Empty></div>;
  const t = d.total;
  return <div className="sf-pane">
    <div className="sf-tools"><Seg value={days} onChange={setDays} label="Periode" items={[['30', '30 hari'], ['90', '90 hari'], ['180', '180 hari']]} />
      {perm.config.write && <button className="btn sm" onClick={() => setEdit(true)}><Settings2 size={14} /> Asumsi biaya</button>}</div>
    <p className="sf-co nc-callout info"><Info size={15} /> Menit standar ({d.abc.minutes.review}/{d.abc.minutes.ready_item}/{d.abc.minutes.compound_item}/{d.abc.minutes.label_item}/{d.abc.minutes.dispense} mnt) dan tarif tenaga <b>{rp(d.abc.labor_per_min)}/menit</b> adalah <b>asumsi awal</b> — sahkan dengan Kepala Instalasi Farmasi & Keuangan sebelum dipakai untuk keputusan tarif. Resep sitostatika tidak dihitung di sini.</p>
    {!t ? <Empty I={Calculator} title="Belum ada resep diserahkan pada periode ini">Unit cost dihitung dari resep berstatus diserahkan.</Empty> : <>
      <section className="um-kpi sf-kpi" aria-label="Ringkasan unit cost">
        <Kpi I={Calculator} tone="all" value={rp(t.avg_total)} label="Biaya rata-rata / resep" sub={`${nf(d.n, 0)} resep`} />
        <Kpi I={Calculator} tone="all" value={rp(t.avg_cogs)} label="HPP obat" sub={`${t.cost_coverage ?? 0}% baris berharga pokok`} />
        <Kpi I={Calculator} tone="all" value={rp(t.avg_labor + t.avg_overhead)} label="Tenaga + tidak langsung" sub={`${t.labor_share ?? 0}% dari biaya · ${nf(t.avg_minutes, 1)} mnt/resep`} />
        <Kpi I={Calculator} tone={t.avg_margin == null ? 'all' : t.avg_margin >= 0 ? 'ok' : 'bad'} value={t.avg_margin == null ? '–' : rp(t.avg_margin)} label="Margin rata-rata / resep" sub={t.margin_pct == null ? 'harga jual belum lengkap' : `${nf(t.margin_pct, 1)}% dari pendapatan`} /></section>
      {(t.cost_coverage ?? 0) < 90 && <p className="sf-co nc-callout warn"><AlertTriangle size={15} /> HPP baru terisi untuk {t.cost_coverage ?? 0}% baris resep. Catat penerimaan batch (harga dari faktur) dan aktifkan mode stok agar HPP memakai batch yang benar-benar dipotong.</p>}
      <div className="tbl-wrap"><table className="tbl compact sf-rop"><thead><tr><th>Kelompok</th><th>Resep</th><th>HPP</th><th>Tenaga</th><th>Tidak langsung</th><th>Biaya / resep</th><th>Pendapatan</th><th>Margin</th></tr></thead><tbody>
        {d.groups.map(g => <tr key={g.group}><td><b>{g.group}</b></td><td>{nf(g.n, 0)}</td><td>{rp(g.avg_cogs)}</td><td>{rp(g.avg_labor)}</td><td>{rp(g.avg_overhead)}</td><td><b>{rp(g.avg_total)}</b></td>
          <td>{g.avg_revenue == null ? <small className="muted">–</small> : rp(g.avg_revenue)}</td><td>{g.avg_margin == null ? <small className="muted">–</small> : <Tag tone={g.avg_margin >= 0 ? 'ok' : 'bad'}>{rp(g.avg_margin)}</Tag>}</td></tr>)}</tbody></table></div>
      {d.limited && <small className="muted">Dihitung dari 5.000 resep terbaru pada periode ini.</small>}</>}
    {edit && <AbcModal abc={d.abc} acts={d.activities} onClose={() => setEdit(false)} onDone={() => { setEdit(false); load(); }} />}
  </div>;
}
function AbcModal({ abc, acts, onClose, onDone }) {
  const { reload } = useInvCtx();
  const [f, setF] = useState(JSON.parse(JSON.stringify(abc)));
  const [post, busy] = usePost();
  useEffect(() => { setF(JSON.parse(JSON.stringify(abc))); }, [abc]);
  const save = async () => { const r = await post('settings_save', { abc_cost: f, reason: 'Ubah asumsi unit cost ABC' }, 'Asumsi biaya tersimpan.'); if (r) { reload(); onDone(); } };
  return <Modal title="Asumsi unit cost (ABC)" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}>Simpan</button></>}>
    <div className="sf-form"><div className="sf-form-l"><Field label="Tarif tenaga farmasi (Rp/menit)"><input type="number" min={0} value={f.labor_per_min} onChange={e => setF({ ...f, labor_per_min: Number(e.target.value) })} /></Field>
      <Field label="Biaya tidak langsung (% dari tenaga)"><input type="number" min={0} max={300} value={f.overhead_pct} onChange={e => setF({ ...f, overhead_pct: Number(e.target.value) })} /></Field></div>
      <p className="muted small">Menit standar per aktivitas:</p>
      <div className="sf-form-l">{acts.map(([k, l]) => <Field key={k} label={l}><input type="number" min={0} step="0.5" value={f.minutes[k]} onChange={e => setF({ ...f, minutes: { ...f.minutes, [k]: Number(e.target.value) } })} /></Field>)}</div></div>
  </Modal>;
}
