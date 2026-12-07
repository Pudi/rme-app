'use client';
import { useEffect, useState } from 'react';
import { Apple, AlertTriangle, Ban, CookingPot, Droplets, Info, Milk, Salad, Send, Soup, Syringe, Utensils } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { DIET_FORMS, DIET_TYPES, DIET_TYPE, ROUTES, MEALS, MEAL, REGULATIONS } from '@/lib/bg-const';
import { Field, fmtD, useBusy } from './common';

/* Form Order Diet (dokter/ahli gizi). Prefill: alergi makanan, skrining gizi MST, BB/TB/IMT, diet aktif, waktu makan berikutnya yang masih terkejar dapur. */
const FORM_IC = { biasa: Utensils, lunak: CookingPot, saring: Soup, cair: Milk, enteral: Syringe, puasa: Ban };
export default function DietOrder({ id, toast, onClose, onDone, edit }) {
  const [c, setC] = useState(null);
  const [f, setF] = useState({ form: 'biasa', diets: [], energy_kcal: '', protein_g: '', fluid_ml: '', route: 'oral', frequency: '3x makan utama, 2x selingan', start_date: '', start_meal: '', npo_reason: '', npo_until: '', preferences: '', notes: '' });
  const [busy, run] = useBusy();
  useEffect(() => {
    api(`/api/bg/encounters/${id}?ctx=diet`).then(x => {
      setC(x);
      const a = edit || x.active;
      setF(v => ({ ...v, start_date: x.next_meal.date, start_meal: x.next_meal.meal,
        ...(a ? { form: a.form === 'puasa' ? 'biasa' : a.form, diets: a.diets || [], energy_kcal: a.energy_kcal ?? '', protein_g: a.protein_g ?? '', fluid_ml: a.fluid_ml ?? '', route: a.route, frequency: a.frequency, preferences: a.preferences || '', notes: a.notes || '' } : {}),
        ...(x.food_allergies?.length && !a ? { diets: ['ALERGI'] } : {}) }));
    }).catch(e => { toast('Gagal memuat', e.message, 'danger'); onClose(); });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const tog = d => set('diets', f.diets.includes(d) ? f.diets.filter(x => x !== d) : [...f.diets, d].slice(0, 6));
  const w = Number(c?.anthropometry?.weight) || null;
  const puasa = f.form === 'puasa';
  const submit = () => run(async () => {
    try {
      const r = await api(`/api/bg/encounters/${id}`, 'POST', { kind: 'diet', ...f, idempotency_key: `dit-${id}-${Date.now()}` });
      toast(c.active ? 'Diet diperbarui' : 'Order diet terkirim', `${r.number} — ${r.status === 'verified' ? 'aktif' : 'menunggu verifikasi ahli gizi'}.`, 'ok');
      onDone?.(r, `Diet ${r.number}: ${DIET_FORMS[f.form][0]}${puasa ? ` — ${f.npo_reason}` : `${f.diets.length ? ` · ${f.diets.map(d => DIET_TYPE[d]).join(', ')}` : ''}${f.energy_kcal ? ` · ${f.energy_kcal} kkal` : ''}${f.route !== 'oral' ? ` · via ${ROUTES[f.route]}` : ''}`}, mulai ${MEAL[f.start_meal]?.label.toLowerCase()} ${fmtD(f.start_date)}`);
    } catch (e) { toast('Belum bisa dikirim', e.message, 'warn'); }
  });
  const ok = f.form && (!puasa || f.npo_reason.trim()) && (f.form !== 'enteral' || f.route !== 'oral');
  return (
    <Modal wide title={<span className="bg-mt"><span className="bg-mt-ic diet"><Salad size={18} /></span>{c?.active ? 'Ubah Order Diet' : 'Order Diet'}</span>} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary bg-go diet" disabled={!ok || busy || !c} onClick={submit}><Send size={15} /> {c?.active ? 'Ganti diet' : 'Kirim ke Instalasi Gizi'}</button></>}>
      {!c ? <div className="bg-skel"><span /><span /><span /></div> : <div className="bg-form">
        <div className="bg-facts">
          <div className={`bg-fact ${c.food_allergies?.length ? 'bad' : c.nka ? 'ok' : 'mute'}`}><AlertTriangle size={16} /><span><small>Alergi makanan</small>{c.food_allergies?.length ? c.food_allergies.map(a => a.substance).join(', ') : c.nka ? 'Tidak ada alergi' : 'Belum dikaji'}</span></div>
          <div className={`bg-fact ${c.screening ? (c.screening.score >= 2 ? 'warn' : 'ok') : 'mute'}`}><Apple size={16} /><span><small>Skrining gizi (MST)</small>{c.screening ? `Skor ${c.screening.score} — ${c.screening.score >= 2 ? 'berisiko, ahli gizi akan asesmen' : 'tidak berisiko'}` : 'Belum diskrining (Pengkajian › Skrining Gizi)'}</span></div>
          <div className="bg-fact mute"><Droplets size={16} /><span><small>Antropometri</small>{c.anthropometry?.weight ? `BB ${c.anthropometry.weight} kg${c.anthropometry.height ? ` · TB ${c.anthropometry.height} cm` : ''}${c.anthropometry.bmi ? ` · IMT ${c.anthropometry.bmi}` : ''}` : 'BB/TB belum tercatat di TTV'}</span></div>
        </div>
        {c.active && <p className="bg-note info"><Info size={15} /> Diet aktif {c.active.number} akan dihentikan & digantikan order ini (riwayat tetap tersimpan).</p>}
        <section className="bg-sec"><h4><span>1</span>Bentuk makanan</h4>
          <div className="bg-forms">{Object.entries(DIET_FORMS).map(([k, [l, d]], i) => { const I = FORM_IC[k]; return (
            <button key={k} type="button" className={`bg-form-b${f.form === k ? ' on' : ''}${k === 'puasa' ? ' npo' : ''}`} style={{ '--i': i }} onClick={() => set('form', k)} aria-pressed={f.form === k}><I size={20} /><b>{l}</b><small>{d}</small></button>); })}</div>
        </section>
        {puasa ? <section className="bg-sec"><h4><span>2</span>Puasa (NPO)</h4><div className="bg-grid2">
          <Field label="Alasan puasa" req><input value={f.npo_reason} onChange={e => set('npo_reason', e.target.value)} placeholder="Mis. persiapan operasi / endoskopi" /></Field>
          <Field label="Puasa sampai" hint="Kosongkan bila belum ditentukan"><input type="datetime-local" value={f.npo_until} onChange={e => set('npo_until', e.target.value)} /></Field></div></section>
          : <>
            <section className="bg-sec"><h4><span>2</span>Jenis diet <small>pilih yang sesuai (maks. 6)</small></h4>
              <div className="bg-chips">{DIET_TYPES.map(([k, l]) => <button key={k} type="button" className={`bg-chip lg${f.diets.includes(k) ? ' on' : ''}`} onClick={() => tog(k)} aria-pressed={f.diets.includes(k)}>{l}</button>)}</div></section>
            <section className="bg-sec"><h4><span>3</span>Kebutuhan & cara pemberian</h4>
              <div className="bg-grid3">
                <Field label="Energi (kkal/hari)" hint={w ? <button type="button" className="link" onClick={() => set('energy_kcal', Math.round(w * 30 / 50) * 50)}>Estimasi 25–30 kkal/kg: {Math.round(w * 25)}–{Math.round(w * 30)} kkal</button> : 'Ahli gizi akan menghitung kebutuhan'}>
                  <input inputMode="numeric" value={f.energy_kcal} onChange={e => set('energy_kcal', e.target.value.replace(/\D/g, ''))} placeholder="mis. 1800" /></Field>
                <Field label="Protein (g/hari)" hint={w ? <button type="button" className="link" onClick={() => set('protein_g', Math.round(w * 1.2))}>Estimasi 0,8–1,2 g/kg: {Math.round(w * 0.8)}–{Math.round(w * 1.2)} g</button> : null}>
                  <input inputMode="numeric" value={f.protein_g} onChange={e => set('protein_g', e.target.value.replace(/\D/g, ''))} placeholder="opsional" /></Field>
                <Field label="Batas cairan (ml/hari)"><input inputMode="numeric" value={f.fluid_ml} onChange={e => set('fluid_ml', e.target.value.replace(/\D/g, ''))} placeholder="opsional" /></Field>
              </div>
              <div className="bg-grid2">
                <Field label="Rute pemberian"><div className="seg bg-seg">{Object.entries(ROUTES).map(([k, l]) => <button key={k} type="button" className={f.route === k ? 'on' : ''} onClick={() => set('route', k)}>{l}</button>)}</div></Field>
                <Field label="Frekuensi"><input value={f.frequency} onChange={e => set('frequency', e.target.value)} /></Field>
              </div>
            </section></>}
        <section className="bg-sec"><h4><span>{puasa ? 3 : 4}</span>Mulai berlaku <small>default: waktu makan terdekat yang masih terkejar dapur</small></h4>
          <div className="bg-grid2">
            <Field label="Tanggal"><input type="date" value={f.start_date} onChange={e => set('start_date', e.target.value)} /></Field>
            <Field label="Mulai waktu makan"><div className="seg bg-seg">{MEALS.filter(m => !m[0].startsWith('selingan')).map(([k, l, t]) => <button key={k} type="button" className={f.start_meal === k ? 'on' : ''} onClick={() => set('start_meal', k)}>{l} <small>{t}</small></button>)}</div></Field>
          </div>
          <div className="bg-grid2">
            <Field label="Preferensi / budaya / agama"><input value={f.preferences} onChange={e => set('preferences', e.target.value)} placeholder="Mis. vegetarian, tidak makan daging sapi" /></Field>
            <Field label="Catatan untuk ahli gizi"><input value={f.notes} onChange={e => set('notes', e.target.value)} placeholder="Mis. disfagia, sulit mengunyah" /></Field>
          </div>
        </section>
        <p className="bg-reg"><Info size={13} /> {REGULATIONS.diet.join(' · ')}</p>
      </div>}
    </Modal>
  );
}
