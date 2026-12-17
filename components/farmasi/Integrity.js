'use client';
import { useState } from 'react';
import { BadgeCheck, Download, Anchor, ShieldAlert } from 'lucide-react';
import { Modal } from '../ui';
import { Empty, Skel, Tag, dmy, dmyHm, nf, useInv, useInvCtx, usePost } from './Common';
import { api } from '@/lib/client';

/* Jangkar hash harian (v0.107.0) — kepala rantai audit + ringkasan buku besar stok per hari; salin hash ke arsip luar agar tak dapat diubah (WORM) */
export default function AnchorPanel() {
  const { perm } = useInvCtx();
  const { d, load, loading } = useInv('anchors', { limit: 14 });
  const [post, busy] = usePost();
  const [ver, setVer] = useState(null);
  const [cmp, setCmp] = useState(false);
  if (loading && !d) return <Skel n={1} />;
  if (!d) return null;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  const verify = async () => { try { setVer(await api('/api/inv?view=anchor_verify')); } catch { setVer({ error: true }); } };
  const now = async () => { const r = await post('anchor_now', {}, 'Jangkar dibuat.'); if (r) load(); };
  return <section className="sf-card sf-anc" aria-label="Jangkar hash harian">
    <div className="sf-tools"><h4><Anchor size={15} /> Jangkar hash harian (WORM)</h4>
      <button className="btn sm" onClick={verify}><BadgeCheck size={14} /> Verifikasi jangkar</button>
      <a className="btn sm" href="/api/inv?view=anchor_export" download><Download size={14} /> Ekspor</a>
      <button className="btn sm" onClick={() => setCmp(true)}>Cocokkan salinan luar</button>
      {perm.mutu.write && !d.rows.some(r => r.day === today) && <button className="btn sm primary" disabled={busy} onClick={now}>Jangkarkan sekarang</button>}</div>
    <p className="muted">Sekali sehari kepala rantai audit dan ringkasan buku besar stok dikunci dalam satu catatan yang tidak dapat diubah. Simpan salinan hash di arsip luar (cetak atau surel Komite Mutu) agar tidak ada yang dapat mengubah riwayat tanpa ketahuan.</p>
    {ver && (ver.error ? <p className="sf-co nc-callout warn">Verifikasi tidak dapat dijalankan.</p> : <p className={`sf-co nc-callout ${ver.ok ? 'ok' : 'danger'}`}>{ver.ok
      ? <><BadgeCheck size={15} /> {nf(ver.checked, 0)} jangkar utuh: rantai, catatan audit, dan buku besar stok sesuai saat dijangkarkan.</>
      : <><ShieldAlert size={15} /> <b>Jangkar #{ver.broken_id} tidak cocok:</b> {ver.reason}. Segera laporkan ke Komite Mutu & TI.</>}</p>)}
    {d.rows.length === 0 ? <Empty I={Anchor} title="Belum ada jangkar">Jangkar pertama dibuat otomatis pada pemakaian berikutnya.</Empty> :
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Hari</th><th>Waktu</th><th>Audit</th><th>Buku besar</th><th>Hash jangkar</th></tr></thead><tbody>
        {d.rows.map(r => <tr key={r.id}><td>{dmy(r.day)}</td><td>{dmyHm(r.at)}<br /><small className="muted">{r.source === 'AUTO' ? 'otomatis' : r.actor_name || 'manual'}</small></td>
          <td>#{nf(r.audit_id, 0)}<br /><small className="muted">{nf(r.audit_count, 0)} catatan</small></td><td>#{nf(r.ledger_id, 0)}<br /><small className="muted">{nf(r.ledger_count, 0)} baris</small></td>
          <td><code className="sf-code" title={r.anchor_hash}>{r.anchor_hash.slice(0, 24)}…</code></td></tr>)}</tbody></table></div>}
    {d.total > d.rows.length && <small className="muted">{d.rows.length} dari {d.total} jangkar terbaru; ekspor memuat seluruhnya.</small>}
    {cmp && <CompareModal onClose={() => setCmp(false)} />}
  </section>;
}
function CompareModal({ onClose }) {
  const [text, setText] = useState('');
  const [res, setRes] = useState(null);
  const [post, busy] = usePost();
  const run = async () => { const r = await post('anchor_compare', { text }); if (r) setRes(r); };
  return <Modal title="Cocokkan salinan luar" onClose={onClose} footer={<button className="btn primary" disabled={busy || text.trim().length < 64} onClick={run}>Periksa</button>}>
    <p className="muted">Tempel isi arsip luar (baris "tanggal  hash" dari Ekspor). Setiap hash dibandingkan dengan jangkar tersimpan.</p>
    <textarea rows={6} value={text} onChange={e => { setText(e.target.value); setRes(null); }} aria-label="Salinan hash" placeholder="2026-12-17  3fa9…" />
    {res && <div role="status" className="sf-anc-res"><p className={`sf-co nc-callout ${res.mismatch ? 'danger' : 'ok'}`}>{res.checked === 0 ? 'Tidak ada hash 64 karakter yang terbaca.' : res.mismatch ? <><b>{res.mismatch} dari {res.checked} hash tidak cocok</b> dengan jangkar tersimpan — riwayat mungkin diubah.</> : <>Semua {res.checked} hash cocok.</>}</p>
      {res.rows.filter(r => !r.match).slice(0, 10).map(r => <div key={r.hash}><Tag tone="bad">{r.day || 'tanpa tanggal'}</Tag> <code>{r.hash}…</code> {r.found ? 'berbeda' : 'tidak ditemukan'}</div>)}</div>}
  </Modal>;
}
