'use client';
import { useMemo, useState } from 'react';
import { ArrowRightLeft, Calculator, CheckCircle2, ClipboardCheck, FilePen, FlaskConical, HeartPulse, PhoneCall, Pill, Salad, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { fmtTime } from '@/lib/client';
import { useBg } from '../bg/EhrBloodDiet';

/* SBAR (semua PPA) & ADIME (ahli gizi) — v0.62.0
   Disimpan sebagai catatan terintegrasi (cws.clinical_note) dengan note_format; kolom s/o/a/p dipakai berurutan:
   SBAR  : s=Situation · o=Background · a=Assessment · p=Recommendation · instruction=instruksi lisan/telepon (TBAK)
   ADIME : s=Assessment gizi · o=Diagnosis gizi (PES) · a=Intervensi · p=Monitoring & evaluasi */
export const FORMAT_LABELS = {
  SOAP: { s: 'S', o: 'O', a: 'A', p: 'P' },
  SBAR: { s: 'S', o: 'B', a: 'A', p: 'R' },
  ADIME: { s: 'A', o: 'D', a: 'I', p: 'ME' },
  SIMKEP: { s: 'S', o: 'O', a: 'A', p: 'P' },
};
export const FORMAT_TITLES = {
  SBAR: { s: 'Situation', o: 'Background', a: 'Assessment', p: 'Recommendation' },
  ADIME: { s: 'Asesmen gizi', o: 'Diagnosis gizi', a: 'Intervensi gizi', p: 'Monitoring & evaluasi' },
  SIMKEP: { s: 'Data subjektif', o: 'Data objektif', a: 'Diagnosis keperawatan & evaluasi', p: 'Rencana · implementasi · evaluasi' },
};
const join = (cur, add) => (cur ? `${cur.replace(/\s+$/, '')}\n${add}` : add);
const yearsOf = d => { const b = d.patient?.birth_date; if (b) { const t = new Date(), x = new Date(b); let y = t.getFullYear() - x.getFullYear(); if (t < new Date(t.getFullYear(), x.getMonth(), x.getDate())) y--; return y; } return parseInt(d.patient?.age, 10) || null; };
const male = d => /^l|^m/i.test(String(d.patient?.sex || ''));
const vitalLine = v => [v.sbp != null && `TD ${v.sbp}/${v.dbp ?? '-'}`, v.hr != null && `N ${v.hr}`, v.rr != null && `RR ${v.rr}`, v.temp != null && `S ${v.temp}°C`, v.spo2 != null && `SpO2 ${v.spo2}%`, v.consciousness, v.ews_score != null && `${v.ews_instrument || 'EWS'} ${v.ews_score}${v.ews_level ? ` (${v.ews_level})` : ''}`].filter(Boolean).join(', ');
const bedNow = d => { const b = (d.beds || []).find(x => x.status === 'active'); return b ? `${b.ward}${b.room ? ` · ${b.room}` : ''}${b.bed ? `/${b.bed}` : ''}` : (d.encounter?.clinic || ''); };
const losDay = d => { const a = d.encounter?.arrival_at; return a ? Math.max(1, Math.floor((Date.now() - new Date(a)) / 864e5) + 1) : null; };
function latestResults(d, n = 6) {
  const out = [];
  for (const o of d.orders || []) for (const it of o.items || []) { const r = it.result; if (!r) continue; const v = r.value_num ?? r.value_text ?? ''; if (v === '' || v == null) continue; out.push({ at: r.validated_at || o.created_at, t: `${it.name} ${String(v).slice(0, 60)}${r.unit ? ` ${r.unit}` : ''}${r.flag && r.flag !== 'N' ? ` (${r.flag})` : ''}` }); }
  return out.sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, n).map(x => x.t);
}
const activeDrugs = d => [...new Set((d.prescriptions || []).filter(p => !['cancelled', 'returned'].includes(p.status) && p.kind !== 'pulang').slice(0, 3).flatMap(p => (p.items || []).map(i => `${i.name}${i.signa ? ` ${i.signa}` : ''}`)))].slice(0, 10);

/* ---------------- SBAR ---------------- */
export function buildSbar(d, mode) {
  const v = d.vitals?.[0], v0 = d.vitals?.[1];
  const who = [d.patient?.sex, d.patient?.age].filter(Boolean).join(', ');
  const los = losDay(d);
  const S = [`Pasien ${who}${bedNow(d) ? `, di ${bedNow(d)}` : ''}${los ? `, hari rawat ke-${los}` : ''}.`,
    d.ews_open ? `Alert EWS ${d.ews_open.priority}${d.ews_open.score != null ? ` (skor ${d.ews_open.score})` : ''} sejak ${fmtTime(d.ews_open.created_at)}.` : null,
    mode === 'report' ? 'Saya melaporkan: ' : 'Kondisi saat serah terima: '].filter(Boolean).join('\n');
  const dx = (d.diagnoses || []).filter(x => x.code_system !== 'ICD-9-CM').map(x => `${x.rank === 'primary' ? 'Dx utama' : 'Dx'}: ${x.code} ${x.display}`);
  const al = (d.allergies || []).filter(a => a.category !== 'nka').map(a => `${a.substance}${a.reaction ? ` → ${a.reaction}` : ''}${a.severity ? ` (${a.severity})` : ''}`);
  const drugs = activeDrugs(d);
  const B = [...dx, al.length ? `Alergi: ${al.join(', ')}` : (d.allergies || []).some(a => a.category === 'nka') ? 'Alergi: tidak ada alergi diketahui' : 'Alergi: belum dikaji',
    drugs.length ? `Terapi berjalan: ${drugs.join('; ')}` : null, d.encounter?.arrival_at ? `Masuk: ${fmtTime(d.encounter.arrival_at)}` : null].filter(Boolean).join('\n');
  const trend = v && v0 && v.ews_score != null && v0.ews_score != null ? ` (sebelumnya ${v0.ews_score} pada ${fmtTime(v0.measured_at)})` : '';
  const A = [v ? `TTV ${fmtTime(v.measured_at)}: ${vitalLine(v)}${trend}` : 'TTV belum tercatat',
    ...(d.critical || []).map(c => `Nilai kritis: ${c.name} ${c.value_num ?? c.value_text ?? ''} ${c.unit || ''}`.trim()),
    ...latestResults(d, 4).map(t => `Lab/penunjang: ${t}`),
    ...(d.nursing_care || []).map(n => `Masalah keperawatan: ${n.sdki_code} ${n.sdki_name}`)].join('\n');
  return { s: S, o: B, a: A };
}
const R_CHIPS = {
  report: ['Mohon dokter visite / menilai pasien', 'Mohon advis terapi', 'Usul pemeriksaan lab/penunjang', 'Usul pindah ICU/HCU', 'Mohon persetujuan konsul', 'Observasi TTV tiap 1 jam sambil menunggu'],
  handover: ['Lanjutkan observasi TTV sesuai jadwal EWS', 'Pantau balans cairan', 'Tindak lanjut hasil lab', 'Jadwal terapi berikutnya', 'Edukasi keluarga', 'Persiapan pulang / pindah ruang'],
};
export function SbarForm({ d, f, setF, can, busy, onSave, onDelete }) {
  const x = f.extra || {}; const mode = x.mode || 'handover';
  const setX = (k, v) => setF(p => ({ ...p, extra: { ...(p.extra || {}), [k]: v } }));
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const fill = () => { const b = buildSbar(d, mode); setF(p => ({ ...p, s: p.s?.trim() ? p.s : b.s, o: p.o?.trim() ? join(p.o, b.o) : b.o, a: p.a?.trim() ? join(p.a, b.a) : b.a })); };
  const tbak = mode === 'report' && !!f.instruction?.trim();
  const dis = !can.cppt;
  const T = FORMAT_TITLES.SBAR;
  return (
    <div className="nf">
      <div className="nf-mode" role="radiogroup" aria-label="Jenis SBAR">
        {[['handover', ArrowRightLeft, 'Serah terima', 'Antar-shift / pindah ruangan'], ['report', PhoneCall, 'Lapor DPJP', 'Langsung atau via telepon']].map(([k, I, l, s]) => (
          <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? 'on' : ''} disabled={dis} onClick={() => setX('mode', k)}><I size={18} /><span><b>{l}</b><small>{s}</small></span></button>))}
      </div>
      {d.ews_open && <p className="nf-alert"><HeartPulse size={15} /> Alert EWS <b>{d.ews_open.priority}</b>{d.ews_open.score != null && ` skor ${d.ews_open.score}`} · {fmtTime(d.ews_open.created_at)} — laporkan ke DPJP dengan SBAR.</p>}
      <div className="nf-meta">
        <label>{mode === 'report' ? 'Dilaporkan kepada' : 'Diserahkan kepada'}<input value={x.to || ''} onChange={e => setX('to', e.target.value)} placeholder={mode === 'report' ? 'mis. dr. DPJP / dokter jaga' : 'mis. perawat shift malam / perawat ICU'} disabled={dis} /></label>
        {mode === 'report' ? <label>Cara<select value={x.channel || 'telepon'} onChange={e => setX('channel', e.target.value)} disabled={dis}><option value="telepon">Telepon</option><option value="langsung">Langsung</option></select></label>
          : <label>Pindah ruangan (opsional)<input value={x.to_ward || ''} onChange={e => setX('to_ward', e.target.value)} placeholder="mis. Tulip → ICU" disabled={dis} /></label>}
        <button type="button" className="btn nf-fill" onClick={fill} disabled={dis} title="Isi B & A dari diagnosa, alergi, terapi, TTV/EWS, hasil penunjang"><Wand2 size={15} /> Isi otomatis dari EHR</button>
      </div>
      {[['s', T.s, 'Apa yang terjadi saat ini? Keluhan/kejadian, waktu, perubahan kondisi.'], ['o', T.o, 'Diagnosa, riwayat singkat, alergi, terapi & tindakan yang sudah diberikan.'], ['a', T.a, 'Penilaian Anda: TTV/EWS, hasil penunjang, masalah utama.'], ['p', T.p, mode === 'report' ? 'Apa yang Anda minta/usulkan kepada DPJP?' : 'Hal yang harus dilanjutkan/diwaspadai shift berikutnya.']].map(([k, t, ph]) => (
        <section key={k} className={`nf-sec k-${k}`}>
          <header><span className="nf-l">{FORMAT_LABELS.SBAR[k]}</span><b>{t}</b></header>
          {k === 'p' && <div className="nf-chips">{R_CHIPS[mode].map(c => <button key={c} type="button" disabled={dis} onClick={() => set('p', join(f.p, `- ${c}`))}>+ {c}</button>)}</div>}
          <textarea rows={k === 'p' ? 3 : 4} value={f[k] || ''} onChange={e => set(k, e.target.value)} placeholder={ph} disabled={dis} />
        </section>))}
      {mode === 'report' && <section className={`nf-sec nf-tbak${tbak ? ' on' : ''}`}>
        <header><span className="nf-l"><PhoneCall size={14} /></span><b>Instruksi lisan / telepon DPJP</b><small>Tulis – Baca ulang – Konfirmasi (TBAK)</small></header>
        <textarea rows={3} value={f.instruction || ''} onChange={e => set('instruction', e.target.value)} placeholder="Tuliskan instruksi dokter apa adanya: nama obat, dosis, rute, frekuensi, waktu…" disabled={dis} />
        {tbak && <label className="nf-rb"><input type="checkbox" checked={!!x.readback} onChange={e => setX('readback', e.target.checked)} disabled={dis} />
          <span><b>Instruksi sudah dibacakan ulang dan dikonfirmasi benar oleh pemberi instruksi.</b><small>Wajib sebelum ditandatangani. DPJP mendapat notifikasi dan wajib memverifikasi catatan ini di CPPT dalam 1×24 jam.</small></span></label>}
      </section>}
      {can.cppt && <div className="sp-save">
        {f.id && <button className="btn danger sm sp-del" onClick={onDelete}><Trash2 size={14} /><span>Hapus draft</span></button>}
        <span className="muted small">SBAR tersimpan di CPPT dan dapat di-addendum seperti catatan lain.</span>
        <button className="btn" disabled={busy} onClick={() => onSave(false)}>Simpan draft</button>
        <button className="btn primary" disabled={busy || (tbak && !x.readback)} onClick={() => onSave(true)}><FilePen size={15} /> Tanda tangani</button>
      </div>}
    </div>
  );
}

/* ---------------- ADIME (asuhan gizi terstandar) ---------------- */
const PES = [
  ['NI-2.1', 'Asupan oral tidak adekuat'], ['NI-2.2', 'Asupan oral berlebih'], ['NI-1.2', 'Asupan energi tidak adekuat'], ['NI-5.1', 'Peningkatan kebutuhan zat gizi (sebutkan)'],
  ['NI-5.2', 'Malnutrisi energi protein nyata'], ['NI-5.3', 'Asupan energi protein tidak adekuat'], ['NI-5.4', 'Penurunan kebutuhan zat gizi (sebutkan)'], ['NI-3.1', 'Asupan cairan tidak adekuat'],
  ['NC-1.1', 'Kesulitan menelan'], ['NC-1.4', 'Perubahan fungsi gastrointestinal'], ['NC-2.2', 'Perubahan nilai laboratorium terkait gizi'], ['NC-3.1', 'Berat badan kurang'],
  ['NC-3.2', 'Penurunan berat badan yang tidak diharapkan'], ['NC-3.3', 'Kelebihan berat badan / obesitas'], ['NB-1.1', 'Kurang pengetahuan terkait makanan dan gizi'], ['NB-1.7', 'Pemilihan makanan yang salah'],
];
const I_CHIPS = ['Diet: ', 'Bentuk makanan: biasa / lunak / saring / cair', 'Rute: oral / NGT / parenteral', 'Frekuensi: 3x makan utama + 2x selingan', 'Edukasi gizi kepada pasien & keluarga', 'Koordinasi dengan DPJP & perawat terkait terapi gizi'];
const ME_CHIPS = ['Asupan makan (sisa makanan) tiap waktu makan', 'Berat badan tiap 3 hari', 'Toleransi diet (mual, muntah, diare, kembung)', 'Nilai lab terkait gizi (albumin, GDS, elektrolit, ureum/kreatinin)', 'Target asupan ≥ 80% kebutuhan dalam 3 hari', 'Evaluasi ulang asuhan gizi dalam 3×24 jam'];
const imtClass = i => (i == null ? '' : i < 17 ? 'Gizi kurang berat' : i < 18.5 ? 'Gizi kurang' : i < 23 ? 'Normal' : i < 25 ? 'Berat badan lebih' : i < 30 ? 'Obesitas I' : 'Obesitas II');
const r1 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);

export function AdimeForm({ d, id, f, setF, can, busy, onSave, onDelete }) {
  const dis = !can.cppt;
  const [bg] = useBg(id);
  const x = f.extra || {}; const an = x.anthro || {};
  const lastW = d.vitals?.find(v => v.weight != null), lastH = d.vitals?.find(v => v.height != null);
  const [calc, setCalc] = useState({ bb: an.bb ?? lastW?.weight ?? '', tb: an.tb ?? lastH?.height ?? '', lila: an.lila ?? '', fa: '1.2', fs: '1.2', basis: 'aktual', prot: '1.0' });
  const sc = (k, v) => setCalc(c => ({ ...c, [k]: v }));
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const add = k => t => setF(p => ({ ...p, [k]: join(p[k], t) }));
  const age = yearsOf(d), isM = male(d);
  const res = useMemo(() => {
    const bb = Number(calc.bb) || null, tb = Number(calc.tb) || null;
    const imt = bb && tb ? bb / ((tb / 100) ** 2) : null;
    const bbi = tb ? ((isM && tb < 160) || (!isM && tb < 150) ? tb - 100 : 0.9 * (tb - 100)) : null;
    const w = calc.basis === 'bbi' ? bbi : bb;
    const bmr = w && tb && age != null ? (isM ? 66.5 + 13.75 * w + 5.003 * tb - 6.75 * age : 655.1 + 9.563 * w + 1.85 * tb - 4.676 * age) : null;
    const energi = bmr ? bmr * Number(calc.fa) * Number(calc.fs) : null;
    const protein = w ? w * Number(calc.prot) : null;
    const lemak = energi ? (0.25 * energi) / 9 : null;
    const kh = energi && protein && lemak ? (energi - protein * 4 - lemak * 9) / 4 : null;
    return { imt: r1(imt), bbi: r1(bbi), bmr: r1(bmr), energi: energi && Math.round(energi), protein: r1(protein), lemak: r1(lemak), kh: r1(kh), cairan: w ? Math.round(w * 30) : null, w: r1(w) };
  }, [calc, age, isM]);
  const insertCalc = () => {
    const lines = [`Antropometri: BB ${calc.bb || '-'} kg, TB ${calc.tb || '-'} cm${calc.lila ? `, LILA ${calc.lila} cm` : ''}${res.imt ? `, IMT ${res.imt} kg/m² (${imtClass(res.imt)})` : ''}${res.bbi ? `, BBI ${res.bbi} kg` : ''}`,
      res.energi ? `Kebutuhan (Harris-Benedict, ${calc.basis === 'bbi' ? 'BBI' : 'BB aktual'} ${res.w} kg, FA ${calc.fa}, FS ${calc.fs}): energi ${res.energi} kkal, protein ${res.protein} g (${calc.prot} g/kg), lemak ${res.lemak} g (25%), KH ${res.kh} g, cairan ${res.cairan} ml` : null].filter(Boolean).join('\n');
    setF(p => ({ ...p, s: join(p.s, lines), extra: { ...(p.extra || {}), anthro: { bb: calc.bb, tb: calc.tb, lila: calc.lila, imt: res.imt, bbi: res.bbi }, needs: { energi: res.energi, protein: res.protein, lemak: res.lemak, kh: res.kh, cairan: res.cairan } } }));
  };
  const mst = (d.assessments || []).find(a => a.form_code === 'GIZI' && a.status !== 'draft');
  const v = d.vitals?.[0];
  const labs = latestResults(d, 8);
  const diet = bg?.diets?.find(o => ['ordered', 'verified'].includes(o.status));
  const dietText = diet ? `Diet aktif (${diet.number}): ${[diet.diets?.join(', '), `bentuk ${diet.form}`, `rute ${diet.route}`, diet.frequency, diet.energy_kcal ? `${diet.energy_kcal} kkal` : null, diet.protein_g ? `protein ${diet.protein_g} g` : null, diet.notes].filter(Boolean).join(' · ')}` : null;
  const [pes, setPes] = useState({ p: '', e: '', s: '' });
  const pesText = pes.p ? `${pes.p}${pes.e ? ` berkaitan dengan ${pes.e}` : ''}${pes.s ? ` ditandai dengan ${pes.s}` : ''}` : '';
  const T = FORMAT_TITLES.ADIME;
  const pullBtns = [
    mst && [ClipboardCheck, `Skrining gizi (MST) skor ${mst.score ?? '-'}`, `Skrining gizi MST: skor ${mst.score ?? '-'}${mst.summary ? ` — ${mst.summary}` : ''} (${fmtTime(mst.finalized_at || mst.created_at)})`],
    v && [HeartPulse, 'TTV terakhir', `Klinis/fisik: ${vitalLine(v)} (${fmtTime(v.measured_at)})`],
    labs.length && [FlaskConical, `Hasil lab (${labs.length})`, `Biokimia: ${labs.join('; ')}`],
    (d.diagnoses || []).length && [Sparkles, 'Diagnosa medis', `Diagnosa medis: ${(d.diagnoses || []).filter(x => x.code_system !== 'ICD-9-CM').map(x => `${x.code} ${x.display}`).join('; ')}`],
    activeDrugs(d).length && [Pill, 'Terapi (interaksi obat-makanan)', `Terapi: ${activeDrugs(d).join('; ')}`],
  ].filter(Boolean);
  return (
    <div className="nf nf-adime">
      <section className="nf-sec k-s">
        <header><span className="nf-l">A</span><b>{T.s}</b><small>Antropometri · Biokimia · Klinis/fisik · Riwayat makan · Riwayat personal</small></header>
        <div className="nf-calc">
          <div className="nf-calc-h"><Calculator size={15} /> <b>Antropometri & kebutuhan gizi</b><small className="muted">{isM ? 'Laki-laki' : 'Perempuan'}{age != null ? ` · ${age} th` : ''}</small></div>
          <div className="nf-grid">
            <label>BB (kg)<input inputMode="decimal" value={calc.bb} onChange={e => sc('bb', e.target.value)} disabled={dis} /></label>
            <label>TB (cm)<input inputMode="decimal" value={calc.tb} onChange={e => sc('tb', e.target.value)} disabled={dis} /></label>
            <label>LILA (cm)<input inputMode="decimal" value={calc.lila} onChange={e => sc('lila', e.target.value)} disabled={dis} placeholder="opsional" /></label>
            <label>Basis BB<select value={calc.basis} onChange={e => sc('basis', e.target.value)} disabled={dis}><option value="aktual">BB aktual</option><option value="bbi">BB ideal</option></select></label>
            <label>Faktor aktivitas<select value={calc.fa} onChange={e => sc('fa', e.target.value)} disabled={dis}><option value="1.1">1,1 tirah baring</option><option value="1.2">1,2 di tempat tidur</option><option value="1.3">1,3 ambulasi</option></select></label>
            <label>Faktor stres<select value={calc.fs} onChange={e => sc('fs', e.target.value)} disabled={dis}>{[['1.0', 'tanpa stres'], ['1.1', 'ringan'], ['1.2', 'operasi/infeksi ringan'], ['1.3', 'sepsis/trauma'], ['1.5', 'luka bakar luas']].map(([k, l]) => <option key={k} value={k}>{k.replace('.', ',')} {l}</option>)}</select></label>
            <label>Protein (g/kg)<select value={calc.prot} onChange={e => sc('prot', e.target.value)} disabled={dis}>{['0.6', '0.8', '1.0', '1.2', '1.5', '2.0'].map(k => <option key={k} value={k}>{k.replace('.', ',')}</option>)}</select></label>
          </div>
          <div className="nf-res">
            <span><small>IMT</small><b>{res.imt ?? '–'}</b><em>{imtClass(res.imt)}</em></span>
            <span><small>BBI</small><b>{res.bbi ?? '–'}</b><em>kg</em></span>
            <span><small>Energi</small><b>{res.energi ?? '–'}</b><em>kkal</em></span>
            <span><small>Protein</small><b>{res.protein ?? '–'}</b><em>g</em></span>
            <span><small>Lemak · KH</small><b>{res.lemak ?? '–'} · {res.kh ?? '–'}</b><em>g</em></span>
            <span><small>Cairan</small><b>{res.cairan ?? '–'}</b><em>ml</em></span>
          </div>
          {!dis && <button type="button" className="btn sm" onClick={insertCalc} disabled={!res.imt && !res.energi}><CheckCircle2 size={14} /> Sisipkan ke asesmen</button>}
        </div>
        {pullBtns.length > 0 && !dis && <div className="nf-chips">{pullBtns.map(([I, l, t]) => <button key={l} type="button" onClick={() => add('s')(t)}><I size={13} /> {l}</button>)}</div>}
        <textarea rows={5} value={f.s || ''} onChange={e => set('s', e.target.value)} placeholder="Riwayat makan (pola, asupan 24 jam/recall, alergi/pantangan makanan), riwayat personal, hasil fisik terkait gizi…" disabled={dis} />
      </section>

      <section className="nf-sec k-o">
        <header><span className="nf-l">D</span><b>{T.o}</b><small>Problem – Etiologi – Sign/Symptom (PES)</small></header>
        {!dis && <div className="nf-pes">
          <label>Problem<input list="nf-pes-list" value={pes.p} onChange={e => setPes(x => ({ ...x, p: e.target.value }))} placeholder="pilih / ketik diagnosis gizi" /></label>
          <datalist id="nf-pes-list">{PES.map(([c, l]) => <option key={c} value={`(${c}) ${l}`} />)}</datalist>
          <label>Berkaitan dengan (E)<input value={pes.e} onChange={e => setPes(x => ({ ...x, e: e.target.value }))} placeholder="penyebab, mis. penurunan nafsu makan akibat mual" /></label>
          <label>Ditandai dengan (S)<input value={pes.s} onChange={e => setPes(x => ({ ...x, s: e.target.value }))} placeholder="bukti, mis. asupan 45% kebutuhan, IMT 17,2" /></label>
          <button type="button" className="btn sm" disabled={!pes.p} onClick={() => { add('o')(pesText); setF(p => ({ ...p, extra: { ...(p.extra || {}), pes: (/\(([A-Z]{2}-[\d.]+)\)/.exec(pes.p) || [])[1] || '' } })); setPes({ p: '', e: '', s: '' }); }}>+ Tambah diagnosis</button>
          {pesText && <p className="nf-preview">{pesText}</p>}
        </div>}
        <textarea rows={3} value={f.o || ''} onChange={e => set('o', e.target.value)} placeholder="Diagnosis gizi format PES" disabled={dis} />
      </section>

      <section className="nf-sec k-a">
        <header><span className="nf-l">I</span><b>{T.a}</b><small>Tujuan · preskripsi diet · edukasi/konseling · koordinasi</small></header>
        {!dis && <div className="nf-chips">
          {dietText && <button type="button" onClick={() => add('a')(dietText)}><Salad size={13} /> Ambil diet aktif</button>}
          {res.energi && <button type="button" onClick={() => add('a')(`Preskripsi: energi ${res.energi} kkal, protein ${res.protein} g, lemak ${res.lemak} g, KH ${res.kh} g, cairan ${res.cairan} ml/hari`)}><Calculator size={13} /> Preskripsi dari kalkulator</button>}
          {I_CHIPS.map(c => <button key={c} type="button" onClick={() => add('a')(`- ${c}`)}>+ {c.replace(/: $/, '')}</button>)}</div>}
        <textarea rows={4} value={f.a || ''} onChange={e => set('a', e.target.value)} placeholder="Tujuan intervensi, jenis/bentuk/rute diet, frekuensi, edukasi, kolaborasi… (order diet dibuat di menu Planning › Diet)" disabled={dis} />
      </section>

      <section className="nf-sec k-p">
        <header><span className="nf-l">ME</span><b>{T.p}</b><small>Indikator, target, waktu evaluasi</small></header>
        {!dis && <div className="nf-chips">{ME_CHIPS.map(c => <button key={c} type="button" onClick={() => add('p')(`- ${c}`)}>+ {c}</button>)}</div>}
        <textarea rows={3} value={f.p || ''} onChange={e => set('p', e.target.value)} placeholder="Indikator yang dipantau, target, dan kapan dievaluasi" disabled={dis} />
      </section>

      {can.cppt && <div className="sp-save">
        {f.id && <button className="btn danger sm sp-del" onClick={onDelete}><Trash2 size={14} /><span>Hapus draft</span></button>}
        <span className="muted small">ADIME tersimpan di CPPT (grup Ahli Gizi) dan dapat divalidasi DPJP.</span>
        <button className="btn" disabled={busy} onClick={() => onSave(false)}>Simpan draft</button>
        <button className="btn primary" disabled={busy} onClick={() => onSave(true)}><FilePen size={15} /> Tanda tangani</button>
      </div>}
    </div>
  );
}
