'use client';
import { useEffect, useMemo, useState } from 'react';
import { Activity, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, ClipboardList, Clock, FilePen, HeartPulse, ListChecks, PencilLine, Stethoscope, Target, Trash2 } from 'lucide-react';
import { api } from '@/lib/client';
import { careSentences, defaultDuration, lcFirst, pesStatement, sikiSentence, slkiSentence } from './askep-text';

/* SIMKEP (v0.78) — catatan asuhan keperawatan mengikuti proses keperawatan & master askep (SDKI · SLKI · SIKI):
   1 Pengkajian → 2 Diagnosis (PES dari etiologi & tanda/gejala master SDKI) → 3 Perencanaan (SLKI/SIKI dirangkai kalimat)
   → 4 Implementasi (ceklis aktivitas SIKI terpilih) → 5 Evaluasi (status masalah & tindak lanjut).
   Disimpan sebagai catatan terintegrasi (note_format SIMKEP): s = data subjektif, o = data objektif,
   a = pernyataan diagnosis + status evaluasi, p = rencana + implementasi + evaluasi; struktur di extra.simkep. */
const STEPS = [
  { k: 'kaji', t: 'Pengkajian', s: 'Data subjektif & objektif', icon: ClipboardList },
  { k: 'dx', t: 'Diagnosis', s: 'SDKI · etiologi · tanda/gejala', icon: Stethoscope },
  { k: 'plan', t: 'Perencanaan', s: 'Luaran SLKI & intervensi SIKI', icon: Target },
  { k: 'impl', t: 'Implementasi', s: 'Aktivitas yang dilakukan', icon: ListChecks },
  { k: 'eval', t: 'Evaluasi', s: 'Status masalah & tindak lanjut', icon: CheckCircle2 },
];
const EVAL = [['teratasi', 'Teratasi'], ['sebagian', 'Teratasi sebagian'], ['belum', 'Belum teratasi']];
const NEXT = [['lanjutkan', 'Lanjutkan intervensi'], ['modifikasi', 'Modifikasi intervensi'], ['hentikan', 'Hentikan intervensi']];
const EVAL_TXT = { teratasi: 'masalah teratasi', sebagian: 'masalah teratasi sebagian', belum: 'masalah belum teratasi' };
const NEXT_TXT = { lanjutkan: 'lanjutkan intervensi', modifikasi: 'modifikasi intervensi', hentikan: 'hentikan intervensi' };
const TYPE_ORDER = ['observasi', 'terapeutik', 'edukasi', 'kolaborasi'];
const join = (cur, add) => (cur ? `${cur.replace(/\s+$/, '')}\n${add}` : add);
const uc = s => s.charAt(0).toUpperCase() + s.slice(1);
const toggleIn = (arr = [], v) => (arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v]);

/* Susun teks A & P dari struktur SIMKEP */
export function composeSimkep(care, sm, meta) {
  const dur = sm.duration;
  const A = care.map((n, k) => { const e = sm.byId[n.id] || {}; const m = meta[n.sdki_code];
    return `${k + 1}. ${pesStatement({ code: n.sdki_code, name: n.sdki_name, type: m?.sdki?.diagnosis_type, etiology: e.etiology || [], signs: e.signs || [] })}${e.eval ? `\n   Evaluasi: ${EVAL_TXT[e.eval]}.` : ''}`; }).join('\n');
  const plan = care.map(n => careSentences(n, dur, { impl: false })).join('\n\n');
  const done = care.flatMap(n => (sm.byId[n.id]?.done || []).map(x => `- ${uc(lcFirst(x))}`));
  const evalLines = care.filter(n => sm.byId[n.id]?.eval).map(n => { const e = sm.byId[n.id]; return `- ${n.sdki_code} ${n.sdki_name}: ${EVAL_TXT[e.eval]}${e.next ? `, ${NEXT_TXT[e.next]}` : ''}.`; });
  const P = [plan && `RENCANA KEPERAWATAN\n${plan}`,
    (done.length || sm.impl) && `IMPLEMENTASI\n${[...done, sm.impl ? `Respons pasien: ${sm.impl.trim()}` : null].filter(Boolean).join('\n')}`,
    (evalLines.length || sm.evalNote) && `EVALUASI\n${[sm.evalNote ? sm.evalNote.trim() : null, ...evalLines].filter(Boolean).join('\n')}`].filter(Boolean).join('\n\n');
  return { a: A, p: P };
}

export function SimkepForm({ d, id, f, setF, can, busy, onSave, onDelete, toast, reload, assess, Plan, onAsm, vital }) {
  const [step, setStep] = useState(0);
  const [meta, setMeta] = useState({});
  const [edit, setEdit] = useState(null);
  const raw = f.extra?.simkep || {};
  const care = d.nursing_care || [];
  const dur = raw.duration || defaultDuration(d);
  const byId = useMemo(() => Object.fromEntries((raw.dx || []).filter(x => x.care_id).map(x => [x.care_id, x])), [raw.dx]);
  const chosen = care.filter(n => byId[n.id]?.inc !== false);
  const sm = { duration: dur, byId, impl: raw.impl || '', evalNote: raw.evalNote || '' };
  const ro = !can.cppt;

  const setSm = patch => setF(x => ({ ...x, extra: { ...(x.extra || {}), simkep: { ...(x.extra?.simkep || {}), ...patch } } }));
  const setDx = (n, patch) => setF(x => {
    const cur = x.extra?.simkep || {}; const list = [...(cur.dx || [])]; const i = list.findIndex(y => y.care_id === n.id);
    const base = i >= 0 ? list[i] : { care_id: n.id, code: n.sdki_code, name: n.sdki_name, inc: true };
    const next = { ...base, ...(typeof patch === 'function' ? patch(base) : patch) };
    if (i >= 0) list[i] = next; else list.push(next);
    return { ...x, extra: { ...(x.extra || {}), simkep: { ...cur, dx: list } } };
  });

  // Master SDKI per diagnosis terpilih: jenis (aktual/risiko/promosi), etiologi, tanda & gejala, faktor risiko
  const codes = chosen.map(n => n.sdki_code).join(',');
  useEffect(() => {
    for (const c of codes ? codes.split(',') : []) if (!meta[c]) {
      setMeta(m => ({ ...m, [c]: { loading: true } }));
      api(`/api/cws/sdki/${encodeURIComponent(c)}`, 'GET', undefined, { background: true }).then(r => setMeta(m => ({ ...m, [c]: r }))).catch(() => setMeta(m => ({ ...m, [c]: { error: true } })));
    }
  }, [codes]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = [!!(f.s?.trim() || f.o?.trim()), chosen.length > 0, chosen.length > 0 && chosen.every(n => n.outcomes.length || n.interventions.length),
    chosen.some(n => byId[n.id]?.done?.length) || !!raw.impl?.trim(), chosen.length > 0 && chosen.every(n => byId[n.id]?.eval)];

  async function save(sign) {
    if (sign) {
      const bad = done.findIndex((ok, i) => !ok && i !== 3);
      if (bad >= 0) { setStep(bad); return toast('Belum dapat ditandatangani', ['Isi data subjektif atau objektif pada Pengkajian.', 'Pilih minimal satu diagnosis keperawatan (SDKI).', 'Lengkapi luaran (SLKI) atau intervensi (SIKI) untuk setiap diagnosis.', '', 'Tentukan status evaluasi untuk setiap diagnosis.'][bad], 'warn'); }
    }
    const t = composeSimkep(chosen, sm, meta);
    const simkep = { duration: dur, impl: raw.impl || '', evalNote: raw.evalNote || '',
      dx: care.map(n => ({ care_id: n.id, code: n.sdki_code, name: n.sdki_name, inc: byId[n.id]?.inc !== false, etiology: byId[n.id]?.etiology || [], signs: byId[n.id]?.signs || [], done: byId[n.id]?.done || [], eval: byId[n.id]?.eval || null, next: byId[n.id]?.next || null })) };
    const stop = sign ? chosen.filter(n => byId[n.id]?.eval === 'teratasi' && byId[n.id]?.next === 'hentikan') : [];
    const ok = await onSave(sign, { a: t.a, p: t.p, extra: { simkep } });
    if (ok && stop.length) {
      await Promise.all(stop.map(n => api(`/api/cws/nursing-care/${n.id}`, 'PATCH', { action: 'resolve', reason: 'Teratasi — evaluasi SIMKEP' }).catch(() => null)));
      toast('Diagnosis diakhiri', `${stop.map(n => n.sdki_code).join(', ')} ditandai teratasi.`); reload();
    }
    if (ok && sign) setStep(0);
  }

  const S = STEPS[step];
  return (
    <div className="smk">
      <ol className="smk-steps" aria-label="Langkah proses keperawatan">
        {STEPS.map((x, i) => { const I = x.icon; return <li key={x.k}><button type="button" className={`${i === step ? 'on' : ''}${done[i] ? ' ok' : ''}`} aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}>
          <span className="smk-n">{done[i] && i !== step ? <CheckCircle2 size={15} /> : <I size={15} />}</span><span className="smk-st"><b>{i + 1}. {x.t}</b><small>{x.s}</small></span></button></li>; })}
      </ol>

      <section className="smk-pane" key={S.k}>
        <header className="smk-h"><span className="smk-hn">{step + 1}</span><div><b>{S.t}</b><small>{S.s}</small></div></header>

        {S.k === 'kaji' && <div className="smk-kaji">
          <label className="smk-f"><span>Data subjektif <small>(keluhan, ungkapan pasien/keluarga)</small></span>
            <textarea rows={4} value={f.s} disabled={ro} onChange={e => setF(x => ({ ...x, s: e.target.value }))} placeholder="Mis. Pasien mengatakan nyeri pada luka operasi, skala 6, terasa seperti ditusuk…" /></label>
          <label className="smk-f"><span>Data objektif <small>(TTV, observasi, pemeriksaan)</small></span>
            <textarea rows={4} value={f.o} disabled={ro} onChange={e => setF(x => ({ ...x, o: e.target.value }))} placeholder="Mis. Pasien tampak meringis, gelisah, TD 140/90 mmHg, N 102 x/m…" /></label>
          {!ro && <div className="smk-tools">
            <button type="button" className="btn sm" onClick={onAsm}><ClipboardCheck size={14} /> Ambil dari pengkajian</button>
            <button type="button" className="btn sm" disabled={!vital} onClick={() => setF(x => ({ ...x, o: join(x.o, vital) }))}><HeartPulse size={14} /> Sisipkan TTV terakhir</button>
          </div>}
        </div>}

        {S.k === 'dx' && <div className="smk-dx">
          <div className="smk-assess">{assess}</div>
          {!care.length && <p className="muted small">Cari dan tambahkan diagnosis keperawatan (SDKI) di atas — luaran & intervensinya dipilih dari master asuhan keperawatan.</p>}
          {care.map(n => { const e = byId[n.id] || {}; const inc = e.inc !== false; const m = meta[n.sdki_code]; const risk = m?.sdki?.diagnosis_type === 'risiko';
            const etio = risk ? (m?.risks || []) : (m?.etiologies || []).map(x => x.description);
            return <article key={n.id} className={`smk-card${inc ? ' on' : ''}`}>
              <header><label className="smk-inc"><input type="checkbox" checked={inc} disabled={ro} onChange={() => setDx(n, { inc: !inc })} /><span><b>{n.sdki_code}</b> {n.sdki_name}</span></label>
                {m?.sdki?.diagnosis_type && <span className={`smk-type t-${m.sdki.diagnosis_type}`}>{m.sdki.diagnosis_type}</span>}</header>
              {inc && <div className="smk-body">
                {m?.loading && <p className="muted small">Memuat master SDKI…</p>}
                {m && !m.loading && <>
                  <p className="smk-lbl">{risk ? 'Faktor risiko' : 'Penyebab (etiologi)'}</p>
                  <div className="smk-chips">{etio.map((x, i) => <button key={i} type="button" disabled={ro} className={(e.etiology || []).includes(x) ? 'on' : ''} aria-pressed={(e.etiology || []).includes(x)} onClick={() => setDx(n, b => ({ etiology: toggleIn(b.etiology, x) }))}>{x}</button>)}
                    {!etio.length && <span className="muted small">Tidak ada data di master.</span>}</div>
                  {!risk && <>
                    <p className="smk-lbl">Tanda & gejala</p>
                    {['mayor', 'minor'].map(lv => { const list = (m.symptoms || []).filter(x => x.level === lv); if (!list.length) return null;
                      return <div key={lv} className="smk-sym"><small className={`smk-lv l-${lv}`}>{lv}</small><div className="smk-chips">{list.map((x, i) => <button key={i} type="button" disabled={ro} title={x.data_type} className={(e.signs || []).includes(x.description) ? 'on' : ''} aria-pressed={(e.signs || []).includes(x.description)} onClick={() => setDx(n, b => ({ signs: toggleIn(b.signs, x.description) }))}><i className={`d-${x.data_type}`}>{x.data_type === 'subjektif' ? 'S' : 'O'}</i>{x.description}</button>)}</div></div>; })}
                  </>}
                </>}
                <p className="smk-pes"><b>Pernyataan diagnosis</b>{pesStatement({ code: n.sdki_code, name: n.sdki_name, type: m?.sdki?.diagnosis_type, etiology: e.etiology || [], signs: e.signs || [] })}</p>
              </div>}
            </article>; })}
        </div>}

        {S.k === 'plan' && <div className="smk-plan">
          <label className="smk-dur"><Clock size={15} /><span>Lama intervensi</span>
            <input value={dur} disabled={ro} onChange={e => setSm({ duration: e.target.value })} list="smk-dur-l" aria-label="Lama intervensi" />
            <datalist id="smk-dur-l"><option value="1 x 1 jam" /><option value="1 x 6 jam" /><option value="1 x 8 jam" /><option value="1 x 24 jam" /><option value="2 x 24 jam" /><option value="3 x 24 jam" /></datalist></label>
          {!chosen.length && <p className="muted small">Pilih diagnosis pada langkah 2.</p>}
          {chosen.map(n => <article key={n.id} className="smk-card on">
            <header><span><b>{n.sdki_code}</b> {n.sdki_name}</span>{!ro && <button type="button" className="btn sm" onClick={() => setEdit(n)}><PencilLine size={14} /> Pilih luaran & intervensi</button>}</header>
            <div className="smk-body">
              {!n.outcomes.length && !n.interventions.length && <p className="nc-callout warn">Belum ada luaran (SLKI) & intervensi (SIKI). Pilih dari master asuhan keperawatan.</p>}
              {n.outcomes.map(o => <div key={o.code} className="smk-sen k-slki"><span>Tujuan & kriteria hasil · {o.code}</span><p>{slkiSentence(o, dur)}</p></div>)}
              {n.interventions.map((i, k) => <div key={i.code} className="smk-sen k-siki"><span>Intervensi {k + 1} · {i.code}</span><p>{sikiSentence(i)}</p></div>)}
            </div>
          </article>)}
        </div>}

        {S.k === 'impl' && <div className="smk-impl">
          {!chosen.some(n => n.interventions.length) && <p className="muted small">Belum ada intervensi SIKI yang dipilih pada langkah 3.</p>}
          {chosen.filter(n => n.interventions.length).map(n => { const e = byId[n.id] || {};
            return <article key={n.id} className="smk-card on">
              <header><span><b>{n.sdki_code}</b> {n.sdki_name}</span><span className="smk-cnt">{(e.done || []).length} dilakukan</span></header>
              <div className="smk-body">{n.interventions.map(i => { const g = {};
                for (const it of [...i.items].sort((a, b) => (i.order?.[a] ?? 999) - (i.order?.[b] ?? 999))) (g[i.types?.[it] || 'lainnya'] ||= []).push(it);
                return <div key={i.code} className="smk-act"><b>{i.name}</b>
                  {[...TYPE_ORDER, 'lainnya'].filter(t => g[t]).map(t => <div key={t} className="smk-actg"><small className={`sp-at`}>{t === 'lainnya' ? 'tindakan' : t}</small>
                    <ul>{g[t].map(it => { const on = (e.done || []).includes(it); return <li key={it}><label className={on ? 'on' : ''}><input type="checkbox" checked={on} disabled={ro} onChange={() => setDx(n, b => ({ done: toggleIn(b.done, it) }))} /><span>{it}</span></label></li>; })}</ul></div>)}
                </div>; })}</div>
            </article>; })}
          <label className="smk-f"><span>Respons pasien / catatan implementasi</span>
            <textarea rows={3} value={raw.impl || ''} disabled={ro} onChange={e => setSm({ impl: e.target.value })} placeholder="Mis. Pasien kooperatif, nyeri berkurang setelah relaksasi napas dalam…" /></label>
        </div>}

        {S.k === 'eval' && <div className="smk-eval">
          <label className="smk-f"><span>Evaluasi (S/O setelah tindakan)</span>
            <textarea rows={3} value={raw.evalNote || ''} disabled={ro} onChange={e => setSm({ evalNote: e.target.value })} placeholder="S: pasien mengatakan nyeri berkurang, skala 3. O: tampak lebih rileks, N 88 x/m…" /></label>
          {chosen.map(n => { const e = byId[n.id] || {};
            return <article key={n.id} className="smk-card on">
              <header><span><b>{n.sdki_code}</b> {n.sdki_name}</span></header>
              <div className="smk-body">
                <p className="smk-lbl">Status masalah (A)</p>
                <div className="seg smk-seg" role="radiogroup" aria-label={`Status ${n.sdki_code}`}>{EVAL.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={e.eval === k} disabled={ro} className={e.eval === k ? 'on' : ''} onClick={() => setDx(n, { eval: k, next: e.next || (k === 'teratasi' ? 'hentikan' : 'lanjutkan') })}>{l}</button>)}</div>
                <p className="smk-lbl">Tindak lanjut (P)</p>
                <div className="seg smk-seg" role="radiogroup" aria-label={`Tindak lanjut ${n.sdki_code}`}>{NEXT.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={e.next === k} disabled={ro} className={e.next === k ? 'on' : ''} onClick={() => setDx(n, { next: k })}>{l}</button>)}</div>
                {e.eval === 'teratasi' && e.next === 'hentikan' && <p className="muted small">Diagnosis ini akan diakhiri (teratasi) setelah catatan ditandatangani.</p>}
              </div>
            </article>; })}
          <details className="smk-prev" open><summary><Activity size={14} /> Pratinjau catatan SIMKEP</summary>
            {(() => { const t = composeSimkep(chosen, sm, meta); return <div className="smk-prev-b">
              {[['S', 'Data subjektif', f.s], ['O', 'Data objektif', f.o], ['A', 'Diagnosis & evaluasi', t.a], ['P', 'Rencana · implementasi · evaluasi', t.p]].map(([k, l, v]) => v ? <div key={k}><b title={l}>{k}</b><p>{v}</p></div> : null)}
            </div>; })()}
          </details>
        </div>}

        <footer className="smk-nav">
          <button type="button" className="btn sm" disabled={step === 0} onClick={() => setStep(step - 1)}><ChevronLeft size={15} /> Sebelumnya</button>
          <span className="muted small">Langkah {step + 1} dari {STEPS.length}</span>
          <button type="button" className="btn sm" disabled={step === STEPS.length - 1} onClick={() => setStep(step + 1)}>Berikutnya <ChevronRight size={15} /></button>
        </footer>
      </section>

      {can.cppt && <div className="sp-save">
        {f.id && <button className="btn danger sm sp-del" onClick={onDelete} title="Hapus draft" aria-label="Hapus draft"><Trash2 size={14} /><span>Hapus draft</span></button>}
        <span className="muted small">Catatan bertanda tangan bersifat final; koreksi lewat Addendum.</span>
        <button className="btn" disabled={busy} onClick={() => save(false)}>Simpan draft</button>
        <button className="btn primary" disabled={busy} onClick={() => save(true)}><FilePen size={15} /> Tanda tangani</button>
      </div>}
      {edit && <Plan d={d} id={id} reload={reload} toast={toast} sdki={edit} existing={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
