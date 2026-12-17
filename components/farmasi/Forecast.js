'use client';
import { useState } from 'react';
import { Activity, AlertTriangle, Info, TrendingDown, TrendingUp } from 'lucide-react';
import { Empty, Seg, Skel, Tag, dmy, nf, useInv, useInvCtx, usePost } from './Common';

/* Peramalan epidemiologi → kebutuhan obat (v0.107.0): kasus mingguan per klaster ICD-10 (diagnosis utama), ramalan 80 %, sinyal lonjakan, dan perkiraan
   kebutuhan obat vs stok. Alat bantu perencanaan — bukan pengganti surveilans Dinas Kesehatan; klaster & ambang ditinjau KFT/Komite PPI. */
const SIG = { alert: ['Siaga lonjakan', 'bad'], watch: ['Waspada', 'warn'], normal: ['Normal', 'ok'], na: ['Data kurang', ''] };
const METHOD = { MEAN: 'rata-rata', SES: 'level (SES)', HOLT: 'tren (Holt)', HW: 'musiman (Holt-Winters)' };

function Spark({ series, forecast }) {
  const W = 300, H = 70, P = 4;
  const all = [...series.map(s => s.n), ...forecast.flatMap(f => [f.hi, f.mid])];
  const max = Math.max(1, ...all), n = series.length + forecast.length;
  const x = i => P + (i / Math.max(1, n - 1)) * (W - 2 * P), y = v => H - P - (v / max) * (H - 2 * P);
  const hist = series.map((s, i) => `${x(i).toFixed(1)},${y(s.n).toFixed(1)}`).join(' ');
  const base = series.length - 1;
  const fc = [[base, series[base]?.n ?? 0], ...forecast.map((f, i) => [base + 1 + i, f.mid])].map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const band = [...forecast.map((f, i) => `${x(base + 1 + i).toFixed(1)},${y(f.hi).toFixed(1)}`), ...forecast.map((f, i) => `${x(base + forecast.length - i).toFixed(1)},${y(forecast[forecast.length - 1 - i].lo).toFixed(1)}`)].join(' ');
  return <svg className="fc-spark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Kasus per minggu dan ramalan" preserveAspectRatio="none">
    <polygon points={band} className="fc-band" /><polyline points={hist} className="fc-hist" fill="none" /><polyline points={fc} className="fc-fc" fill="none" /></svg>;
}

export default function Forecast() {
  const { perm } = useInvCtx();
  const [hz, setHz] = useState('4');
  const { d, loading } = useInv('epi_forecast', { horizon: hz });
  const [post, busy] = usePost();
  if (loading && !d) return <div className="sf-pane"><Skel n={3} /></div>;
  if (!d) return <div className="sf-pane"><Empty I={Activity} title="Peramalan tidak dapat dimuat">Memerlukan hak akses Pengadaan, Mutu, atau Persediaan.</Empty></div>;
  const toPr = async c => {
    const lines = c.drugs.filter(x => x.short > 0).map(x => ({ item_id: x.item_id, qty: x.short, calc: { source: 'epi', cluster: c.key, need: x.need, on_hand: x.on_hand } }));
    if (lines.length) await post('pr_create', { source: 'MANUAL', note: `Dari peramalan epidemiologi: ${c.label} (${hz} minggu)`, lines }, 'PR draf dibuat — buka tab Pengadaan.');
  };
  return <div className="sf-pane">
    <div className="sf-tools"><Seg value={hz} onChange={setHz} label="Horizon ramalan" items={[['2', '2 minggu'], ['4', '4 minggu'], ['8', '8 minggu']]} /><small className="muted">Data sampai minggu {dmy(d.as_of)} · {d.history_weeks} minggu riwayat</small></div>
    <p className="sf-co nc-callout info"><Info size={15} /> Kasus = episode dengan <b>diagnosis utama</b> dalam klaster ICD-10; kebutuhan obat = ramalan kasus × <b>obat per kasus</b> {d.ratio_weeks} minggu terakhir. Riwayat pendek memakai metode sederhana (tanpa musiman); keakuratan membaik setelah ≥ 2 tahun data. Gunakan bersama surveilans Dinas Kesehatan.</p>
    {d.clusters.length === 0 ? <Empty I={Activity} title="Belum ada data diagnosis utama">Peramalan muncul setelah dokter mengisi diagnosis utama (ICD-10) pada episode.</Empty> :
      <div className="fc-grid">{d.clusters.map(c => { const [sl, st] = SIG[c.signal.level] || SIG.na; const short = c.drugs.filter(x => x.short > 0);
        return <section key={c.key} className={`sf-card fc-card${c.signal.level === 'alert' ? ' alert' : ''}`} aria-label={c.label}>
          <div className="sf-tools"><h4>{c.label}</h4><Tag tone={st}>{sl}</Tag>
            {c.trend_pct != null && <Tag tone={c.trend_pct > 25 ? 'warn' : ''}>{c.trend_pct >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />} {c.trend_pct > 0 ? '+' : ''}{c.trend_pct}% / 4 mgg</Tag>}</div>
          <Spark series={c.series} forecast={c.forecast} />
          <p className="muted small">{nf(c.last4, 0)} kasus 4 minggu terakhir{c.signal.baseline != null ? ` · 2 minggu terakhir ${nf(c.signal.recent, 1)}/mgg vs dasar ${nf(c.signal.baseline, 1)}/mgg (z ${nf(c.signal.z, 1)})` : ''} · ramalan {nf(c.forecast.reduce((a, f) => a + f.mid, 0), 0)} kasus ({METHOD[c.method]}, ±{nf(c.sigma, 1)}/mgg)</p>
          {c.drugs.length > 0 && <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Obat</th><th>Per kasus</th><th>Kebutuhan {hz} mgg</th><th>Stok</th><th>Cukup</th></tr></thead><tbody>
            {c.drugs.map(x => <tr key={x.item_id}><td><b>{x.name}</b><br /><small className="muted">{x.code}</small></td><td>{nf(x.per_case)} {x.unit}</td><td>{nf(x.need, 0)}</td><td>{nf(x.on_hand, 0)}</td>
              <td>{x.weeks_cover == null ? '–' : <Tag tone={x.short > 0 ? 'bad' : x.weeks_cover < Number(hz) * 1.5 ? 'warn' : 'ok'}>{nf(x.weeks_cover, 1)} mgg</Tag>}</td></tr>)}</tbody></table></div>}
          {short.length > 0 && <div className="sf-co nc-callout warn"><AlertTriangle size={15} /> Perkiraan kurang untuk {short.length} obat ({short.map(x => `${x.name} ${nf(x.short, 0)}`).join(', ')}).
            {perm.pengadaan.write && <> <button className="btn sm" disabled={busy} onClick={() => toPr(c)}>Buat PR draf</button></>}</div>}
        </section>; })}</div>}
  </div>;
}
