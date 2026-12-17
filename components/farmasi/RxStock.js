'use client';
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, BadgeCheck, PencilLine, Wand2 } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { etiketSigna } from '@/lib/signa-id';
import { EdBadge, Tag, dmy, nf } from './Common';

/* Sisipan SIM-Farmasi di alur TRES (v0.106.0) — tidak bergantung pada InvCtx agar aman dipasang di mana pun Pharmacy.js dipakai.
   - signaOf: terjemahan aturan pakai (mesin signa) per item resep
   - SignaPanel: apoteker menyetujui/menyunting teks etiket yang kurang yakin sebelum cetak
   - DispensePlan: pratinjau stok per depo & batch FEFO di dialog Serahkan */
export const signaOf = i => etiketSigna(i.signa, { name: i.name, form: i.drug_form, unit: i.signa_unit ?? i.unit, route: i.route, atc: i.atc_code, highAlert: i.high_alert }, i.signa_final);

export function SignaPanel({ items, finals, onFinal, canEdit }) {
  const toast = useToast();
  const [edit, setEdit] = useState({});
  const [busy, setBusy] = useState('');
  const rows = items.map(i => ({ i, ts: signaOf({ ...i, signa_final: finals[i.id] ?? i.signa_final }) }));
  const pending = rows.filter(r => r.ts.needsApproval).length;
  const save = async (i, text) => {
    setBusy(i.id);
    try { await api('/api/inv', 'POST', { action: 'signa_save', item_id: i.id, text }); onFinal(i.id, text); setEdit(e => { const n = { ...e }; delete n[i.id]; return n; }); toast('Berhasil', text ? 'Teks etiket disetujui.' : 'Kembali ke teks otomatis.'); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(''); }
  };
  return <section className="sf-sg" aria-label="Teks etiket">
    <h4 className="sf-h"><Wand2 size={14} /> Teks etiket (aturan pakai){pending > 0 && <Tag tone="bad">{pending} perlu persetujuan</Tag>}</h4>
    {pending > 0 && <p className="sf-co nc-callout warn"><AlertTriangle size={15} /> Mesin signa kurang yakin pada {pending} item. Periksa, sunting bila perlu, lalu <b>Setujui</b> — etiket tidak dapat dicetak sebelum itu.</p>}
    <ul className="sf-sg-l">{rows.map(({ i, ts }) => {
      const open = edit[i.id] !== undefined || (ts.needsApproval && canEdit);
      const val = edit[i.id] ?? (ts.final || ts.text || '');
      return <li key={i.id} className={ts.needsApproval ? 'need' : ''}>
        <div className="sf-sg-h"><b>{i.name}</b> <small className="muted">asli: <code>{i.signa || '–'}</code></small>
          {ts.final ? <Tag tone="ok"><BadgeCheck size={11} /> disetujui apoteker</Tag> : ts.needsApproval ? <Tag tone="bad">perlu persetujuan</Tag> : <Tag tone="info">otomatis · {Math.round((ts.confidence ?? 1) * 100)}%</Tag>}</div>
        {!open && <p className="sf-sg-t">{ts.text || <span className="muted">tidak dapat diterjemahkan</span>}</p>}
        {ts.flags?.length > 0 && !ts.final && <ul className="sf-sg-f">{ts.flags.map(f => <li key={f.code + f.msg} className={f.level === 'block' ? 'bad-txt' : 'muted'}>{f.msg}</li>)}</ul>}
        {open && canEdit && <div className="sf-sg-e"><textarea rows={2} value={val} maxLength={400} aria-label={`Teks etiket ${i.name}`} onChange={e => setEdit(x => ({ ...x, [i.id]: e.target.value }))} />
          <div className="sf-sg-b"><button type="button" className="btn primary sm" disabled={busy === i.id || val.trim().length < 5} onClick={() => save(i, val.trim())}>Setujui teks ini</button>
            {ts.final && <button type="button" className="btn sm" disabled={busy === i.id} onClick={() => save(i, '')}>Pakai teks otomatis</button>}
            {edit[i.id] !== undefined && !ts.needsApproval && <button type="button" className="btn sm" onClick={() => setEdit(x => { const n = { ...x }; delete n[i.id]; return n; })}>Batal</button>}</div></div>}
        {!open && canEdit && <button type="button" className="link sf-sg-edit" onClick={() => setEdit(x => ({ ...x, [i.id]: ts.text || '' }))}><PencilLine size={12} /> Ubah teks</button>}
      </li>; })}</ul></section>;
}

/* Pratinjau stok untuk dialog Serahkan. onPreview(pv) dipanggil tiap pratinjau dimuat; depoId '' = depo bawaan menurut jenis kunjungan. */
export function DispensePlan({ rxId, depoId, onDepo, onPreview }) {
  const [pv, setPv] = useState(null);
  const [err, setErr] = useState('');
  const cb = useRef(onPreview);
  cb.current = onPreview;
  useEffect(() => {
    let on = true;
    setErr('');
    api(`/api/inv?view=dispense&rx=${rxId}${depoId ? `&depo=${depoId}` : ''}`, 'GET', undefined, { background: true })
      .then(r => { if (on) { setPv(r); cb.current?.(r); } })
      .catch(e => { if (on) { setErr(e.message); cb.current?.(null); } });
    return () => { on = false; };
  }, [rxId, depoId]);
  if (err) return <p className="muted sf-plan-e">Pratinjau stok tidak tersedia: {err}</p>;
  if (!pv || pv.mode === 'off') return null;
  const strict = pv.mode === 'strict';
  const short = pv.items.filter(i => i.linked && i.short > 0);
  return <section className="sf-plan" aria-label="Stok depo">
    <div className="sf-plan-h"><h4 className="sf-h">Stok & batch (FEFO)</h4><Tag tone={strict ? 'bad' : 'warn'}>{strict ? 'mode ketat' : 'mode pantau'}</Tag></div>
    <label className="fx-lbl">Depo yang menyerahkan
      <select value={depoId || pv.depo?.id || ''} onChange={e => onDepo(e.target.value)}>
        {!pv.depo && <option value="">— pilih depo —</option>}{pv.depos.map(d => <option key={d.id} value={d.id}>{d.code} · {d.name}</option>)}</select></label>
    {pv.auto && pv.depo?.id === pv.auto.id && <small className="muted sf-auto">Depo otomatis menurut {pv.auto.via === 'rule' ? <>aturan depo <b>{pv.auto.rule}</b></> : 'depo cadangan jenis kunjungan'}.</small>}
    {pv.auto && pv.depo && pv.depo.id !== pv.auto.id && <p className="sf-co nc-callout warn"><AlertTriangle size={15} /> Resep ini seharusnya dilayani <b>{pv.auto.code} · {pv.auto.name}</b>{pv.auto.via === 'rule' ? ` (aturan ${pv.auto.rule})` : ''}. Pastikan memang diserahkan dari depo yang dipilih.</p>}
    {!pv.auto && !pv.depo && <small className="muted sf-auto">Belum ada aturan depo untuk kunjungan ini.</small>}
    {!pv.depo && <p className={`sf-co nc-callout ${strict ? 'danger' : 'warn'}`}><AlertTriangle size={15} /> {strict ? 'Pilih depo agar stok dapat dipotong. Penyerahan diblokir tanpa depo.' : 'Depo belum dipilih — stok tidak dipotong untuk penyerahan ini.'}</p>}
    {pv.depo && short.length > 0 && <p className={`sf-co nc-callout ${strict ? 'danger' : 'warn'}`}><AlertTriangle size={15} /> {strict ? 'Stok batch tidak cukup — penyerahan diblokir:' : 'Stok tercatat kurang (hanya peringatan pada mode pantau):'} {short.map(i => `${i.name} kurang ${nf(i.short)} ${i.unit || ''}`).join('; ')}.</p>}
    {pv.depo && <ul className="sf-plan-l">{pv.items.map(i => <li key={i.id}>
      <div><b>{i.name}</b> <small className="muted">· {nf(i.qty)} {i.unit}</small>{i.ven === 'V' && <Tag tone="bad">V</Tag>}{i.cold_chain && <Tag tone="info">❄</Tag>}</div>
      {!i.linked ? <small className="muted">tidak terhubung ke formularium — stok tidak dipotong</small>
        : i.plan.length === 0 ? <small className="bad-txt">tidak ada stok layak di {pv.depo.code}</small>
          : <div className="sf-plan-b">{i.plan.map(p => <span key={p.batch_id} className="sf-plan-p"><b>{p.batch_no}</b> · ED {dmy(p.expiry)} <EdBadge ed={p.ed} /> · {nf(p.qty)}</span>)}</div>}
    </li>)}</ul>}
  </section>;
}
