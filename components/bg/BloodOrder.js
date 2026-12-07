'use client';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Droplet, FileSignature, Info, Minus, Plus, Send, Siren, TestTube } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { COMPONENTS, COMPONENT, BLOOD_PRIORITY, REGULATIONS } from '@/lib/bg-const';
import { Field, bloodType, fmt, useBusy } from './common';

/* Form Permintaan Darah (dokter). Prefill otomatis: diagnosa, golongan darah tercatat, hasil lab terakhir, riwayat transfusi & reaksi, status persetujuan transfusi. */
const LABS = [['hb', 'Hb', 'g/dL'], ['hct', 'Hct', '%'], ['plt', 'Trombosit', '10³/µL'], ['pt', 'PT', 'detik'], ['aptt', 'APTT', 'detik']];
export default function BloodOrder({ id, toast, onClose, onDone, goConsent }) {
  const [c, setC] = useState(null);
  const [f, setF] = useState({ components: {}, priority: 'biasa', needed_at: '', abo: '', rh: '', indication: '', emergency_reason: '', history: { prev_transfusion: false, prev_reaction: false, reaction_note: '', pregnancy: '' }, manual: {} });
  const [busy, run] = useBusy();
  const [dup, setDup] = useState(null);
  useEffect(() => {
    api(`/api/bg/encounters/${id}?ctx=blood`).then(x => {
      setC(x);
      setF(v => ({ ...v, abo: x.blood_type?.abo || '', rh: x.blood_type?.rh || '',
        indication: x.diagnoses?.length ? x.diagnoses.slice(0, 2).map(d => `${d.code} ${d.display}`).join('; ') : '',
        history: { ...v.history, prev_transfusion: (x.history?.units || 0) > 0, prev_reaction: (x.history?.reactions || []).length > 0 } }));
    }).catch(e => { toast('Gagal memuat', e.message, 'danger'); onClose(); });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const units = (code, d) => setF(x => { const n = Math.max(0, Math.min(10, (x.components[code] || 0) + d)); const comps = { ...x.components }; if (n) comps[code] = n; else delete comps[code]; return { ...x, components: comps }; });
  const chosen = Object.entries(f.components);
  const female = c?.patient?.gender_code === 'female';
  const advice = useMemo(() => {
    if (!c) return [];
    const L = c.labs || {}; const out = [];
    for (const [code] of chosen) {
      if (['PRC', 'PRC_LD', 'WE', 'WB'].includes(code) && L.hb && L.hb.v >= 10) out.push(`Hb terakhir ${L.hb.v} g/dL — pastikan indikasi transfusi sel darah merah terdokumentasi.`);
      if (['TC', 'TC_APH'].includes(code) && L.plt && L.plt.v >= 100) out.push(`Trombosit terakhir ${L.plt.v}×10³/µL — pastikan indikasi transfusi trombosit terdokumentasi.`);
    }
    return [...new Set(out)];
  }, [c, chosen]);
  const submit = (confirm = false) => run(async () => {
    try {
      const r = await api(`/api/bg/encounters/${id}`, 'POST', { kind: 'blood', priority: f.priority, needed_at: f.needed_at || null, abo: f.abo, rh: f.rh, indication: f.indication,
        emergency_reason: f.emergency_reason, history: f.history, pre_lab_manual: f.manual, components: chosen.map(([code, n]) => ({ code, units: n, volume_ml: COMPONENT[code].vol })),
        confirm_duplicate: confirm, idempotency_key: `bdr-${id}-${Date.now()}` });
      toast('Permintaan darah terkirim', `${r.number} — diteruskan ke Bank Darah.`, 'ok');
      onDone?.(r, `Permintaan darah ${r.number}: ${chosen.map(([k, n]) => `${COMPONENT[k].short} ${n} kantong`).join(', ')} (${BLOOD_PRIORITY[f.priority][0]}) — indikasi: ${f.indication}`);
    } catch (e) { if (e.data?.code === 'BG-DUP') setDup(e.message); else toast('Belum bisa dikirim', e.message, 'warn'); }
  });
  const ok = chosen.length && f.indication.trim() && (f.priority !== 'terencana' || f.needed_at) && (f.priority !== 'darurat' || f.emergency_reason.trim());
  return (
    <Modal wide title={<span className="bg-mt"><span className="bg-mt-ic blood"><Droplet size={18} /></span>Permintaan Darah</span>} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary bg-go blood" disabled={!ok || busy} onClick={() => submit(false)}><Send size={15} /> Kirim ke Bank Darah</button></>}>
      {!c ? <div className="bg-skel"><span /><span /><span /></div> : <div className="bg-form">
        {c.active?.length > 0 && <p className="bg-note warn"><Info size={15} /> Permintaan berjalan: {c.active.map(a => `${a.number} (${a.components.map(k => `${COMPONENT[k.code]?.short} ${k.units}`).join(', ')})`).join(' · ')}</p>}
        {dup && <div className="bg-note bad"><AlertTriangle size={15} /><span>{dup}</span><button className="btn sm" onClick={() => { setDup(null); submit(true); }}>Tetap kirim</button></div>}
        <section className="bg-sec"><h4><span>1</span>Komponen & jumlah kantong</h4>
          <div className="bg-comps">{COMPONENTS.map(([code, name, short, vol, hint], i) => { const n = f.components[code] || 0; return (
            <div key={code} className={`bg-comp${n ? ' on' : ''}`} style={{ '--i': i }}>
              <button type="button" className="bg-comp-t" onClick={() => units(code, n ? 0 : 1)} aria-pressed={!!n}><b>{short}</b><span>{name}</span><small>± {vol} ml/kantong</small></button>
              <div className="bg-stepper"><button type="button" onClick={() => units(code, -1)} disabled={!n} aria-label={`Kurangi ${short}`}><Minus size={14} /></button><output aria-live="polite">{n}</output>
                <button type="button" onClick={() => units(code, 1)} aria-label={`Tambah ${short}`}><Plus size={14} /></button></div>
              {n > 0 && <p className="bg-comp-h">{hint}</p>}
            </div>); })}</div>
        </section>
        <section className="bg-sec"><h4><span>2</span>Prioritas</h4>
          <div className="bg-prio">{Object.entries(BLOOD_PRIORITY).map(([k, [l, d, tone]]) => <button key={k} type="button" className={`bg-prio-b ${tone}${f.priority === k ? ' on' : ''}`} onClick={() => set('priority', k)} aria-pressed={f.priority === k}>
            {k === 'darurat' ? <Siren size={16} /> : k === 'cito' ? <AlertTriangle size={16} /> : <Droplet size={16} />}<b>{l}</b><small>{d}</small></button>)}</div>
          {f.priority === 'terencana' && <Field label="Dibutuhkan pada" req><input type="datetime-local" value={f.needed_at} onChange={e => set('needed_at', e.target.value)} /></Field>}
          {f.priority === 'darurat' && <Field label="Alasan darurat & pernyataan tanggung jawab DPJP" req hint="Darah dapat dikeluarkan tanpa uji silang lengkap (golongan O bila golongan pasien belum diketahui)."><textarea rows={2} value={f.emergency_reason} onChange={e => set('emergency_reason', e.target.value)} placeholder="Mis. perdarahan masif, syok hemoragik — saya bertanggung jawab atas pemberian darah tanpa uji silang lengkap" /></Field>}
        </section>
        <section className="bg-sec"><h4><span>3</span>Data klinis <small>terisi otomatis dari rekam medis</small></h4>
          <div className="bg-grid">
            <div className="bg-card"><small>Golongan darah pasien</small>
              <div className="bg-abo">{['A', 'B', 'AB', 'O'].map(a => <button key={a} type="button" className={f.abo === a ? 'on' : ''} onClick={() => set('abo', f.abo === a ? '' : a)} disabled={c.blood_type?.confirmed}>{a}</button>)}
                {[['POS', '+'], ['NEG', '−']].map(([k, l]) => <button key={k} type="button" className={`rh${f.rh === k ? ' on' : ''}`} onClick={() => set('rh', f.rh === k ? '' : k)} disabled={c.blood_type?.confirmed}>Rh{l}</button>)}</div>
              <small className="muted">{c.blood_type ? `${c.blood_type.confirmed ? 'Terkonfirmasi Bank Darah' : 'Tercatat'} (${c.blood_type.from}): ${bloodType(c.blood_type.abo, c.blood_type.rh)}` : 'Belum tercatat — akan diperiksa Bank Darah dari sampel.'}</small></div>
            <div className="bg-card"><small>Hasil lab pra-transfusi</small>
              <ul className="bg-labs">{LABS.map(([k, l, u]) => { const v = c.labs?.[k]; return <li key={k} className={v?.flag && v.flag !== 'N' ? 'abn' : ''}><span>{l}</span>
                {v ? <><b>{v.v}</b><small>{u} · {fmt(v.at)}</small></> : <input inputMode="decimal" placeholder="—" value={f.manual[k] || ''} onChange={e => set('manual', { ...f.manual, [k]: e.target.value })} aria-label={`${l} manual`} />}</li>; })}</ul>
              <small className="muted">Nilai otomatis dari hasil lab tervalidasi; isi manual hanya bila belum ada hasil.</small></div>
            <div className="bg-card"><small>Riwayat transfusi</small>
              <p className="bg-hist">{c.history?.requests ? <>Tercatat <b>{c.history.units}</b> kantong dari {c.history.requests} permintaan{c.history.reactions?.length ? <span className="bg-pill bad">Pernah reaksi ({c.history.reactions.map(r => r.number).join(', ')})</span> : null}</> : 'Belum ada riwayat di RME ini.'}</p>
              <label className="bg-chk"><input type="checkbox" checked={f.history.prev_transfusion} onChange={e => set('history', { ...f.history, prev_transfusion: e.target.checked })} /> Pernah transfusi sebelumnya</label>
              <label className="bg-chk"><input type="checkbox" checked={f.history.prev_reaction} onChange={e => set('history', { ...f.history, prev_reaction: e.target.checked })} /> Pernah mengalami reaksi transfusi</label>
              {f.history.prev_reaction && <input value={f.history.reaction_note} onChange={e => set('history', { ...f.history, reaction_note: e.target.value })} placeholder="Jenis reaksi" aria-label="Jenis reaksi" />}
              {female && <input value={f.history.pregnancy} onChange={e => set('history', { ...f.history, pregnancy: e.target.value })} placeholder="Riwayat kehamilan (G_P_A_)" aria-label="Riwayat kehamilan" />}</div>
            <div className={`bg-card consent ${c.consent?.ok ? 'ok' : 'warn'}`}><small>Persetujuan transfusi (DCMS)</small>
              <p className="bg-hist">{c.consent?.ok ? <><CheckCircle2 size={15} /> Valid — {c.consent.consent_number}</> : <><FileSignature size={15} /> {c.consent ? `Belum valid (${c.consent.consent_number})` : 'Belum ada'} — wajib sebelum transfusi dimulai (kecuali darurat).</>}</p>
              {!c.consent?.ok && goConsent && <button type="button" className="btn sm" onClick={goConsent}><FileSignature size={14} /> Buat persetujuan transfusi</button>}</div>
          </div>
          <Field label="Indikasi transfusi" req span hint="Diagnosa aktif terisi otomatis — tambahkan alasan klinis (mis. Hb 6,2 dengan takikardia)."><textarea rows={2} value={f.indication} onChange={e => set('indication', e.target.value)} /></Field>
          {c.diagnoses?.length > 0 && <div className="bg-chips">{c.diagnoses.map(d => <button key={d.code} type="button" className="bg-chip" onClick={() => set('indication', f.indication.includes(d.code) ? f.indication : `${f.indication}${f.indication ? '; ' : ''}${d.code} ${d.display}`)}>+ {d.code} {d.display}</button>)}</div>}
          {advice.map(a => <p key={a} className="bg-note warn"><TestTube size={15} /> {a}</p>)}
        </section>
        <p className="bg-reg"><Info size={13} /> {REGULATIONS.blood.join(' · ')}</p>
      </div>}
    </Modal>
  );
}
