'use client';
import { useEffect, useMemo, useState } from 'react';
import { Accessibility, Atom, Baby, Brain, Check, ChevronDown, Eye, FileText, Footprints, Hand, HeartPulse, MessageCircle, Pill, Plus, Salad, ScanLine, Search, Smile, Stethoscope, TestTube, Trash2, Users, X } from 'lucide-react';
import { api } from '@/lib/client';

/* Advice / instruksi ke PPA lain (v0.67): tujuan dipilih dari master profesi Nakes (Master Data → Nakes),
   tiap advice punya prioritas & frasa cepat. Disimpan terstruktur di extra.advice + teks gabungan di kolom instruction. */
export const ADV_PRIO = [['routine', 'Rutin', ''], ['urgent', 'Segera', 'Segera'], ['stat', 'CITO', 'CITO']];
const PRIO_TAG = Object.fromEntries(ADV_PRIO.map(([k, , t]) => [k, t]));
export const PROF_ICON = { perawat: HeartPulse, bidan: Baby, apoteker: Pill, ttk: Pill, nutrisionis: Salad, fisioterapis: Accessibility, okupasi_terapis: Hand, terapis_wicara: MessageCircle,
  psikolog_klinis: Brain, dokter: Stethoscope, dokter_spesialis: Stethoscope, dokter_gigi: Smile, atlm: TestTube, radiografer: ScanLine, fisikawan_medis: Atom, refraksionis: Eye,
  ortotis_prostetis: Footprints, perekam_medis: FileText, '': Users };
const FIRST = ['perawat', 'bidan', 'apoteker', 'nutrisionis', 'fisioterapis', 'dokter_spesialis', 'dokter', 'atlm'];
const PHRASES = {
  perawat: ['Observasi TTV tiap 4 jam', 'Lapor DPJP bila TD > 160/100 mmHg atau SpO2 < 94%', 'Monitor balans cairan tiap shift', 'Cek GDS sebelum makan', 'Rawat luka & ganti balutan tiap hari', 'Mobilisasi bertahap', 'Pertahankan posisi semi Fowler'],
  bidan: ['Observasi DJJ & his tiap 30 menit', 'Pantau perdarahan & kontraksi uterus', 'Observasi kemajuan persalinan (partograf)', 'Edukasi ASI eksklusif & IMD'],
  apoteker: ['Rekonsiliasi obat', 'Konseling obat pulang', 'Pemantauan terapi obat (PTO)', 'Telaah interaksi & dosis obat'],
  ttk: ['Siapkan obat sesuai resep', 'Antar obat ke ruangan'],
  nutrisionis: ['Asesmen & konsultasi gizi', 'Diet lunak rendah garam', 'Diet DM 1700 kkal', 'Diet tinggi kalori tinggi protein (TKTP)', 'Puasa mulai pukul 24.00'],
  fisioterapis: ['Mobilisasi dini', 'Chest physiotherapy', 'Latihan ROM aktif/pasif', 'Latihan jalan bertahap'],
  okupasi_terapis: ['Latihan aktivitas kehidupan sehari-hari (ADL)'],
  terapis_wicara: ['Evaluasi & latihan menelan', 'Terapi wicara'],
  psikolog_klinis: ['Asesmen & konseling psikologis'],
  atlm: ['Ambil sampel darah pagi (puasa)', 'Ulang pemeriksaan bila hemolisis'],
  radiografer: ['Foto portable di tempat tidur'],
  dokter: ['Mohon konsul', 'Mohon rawat bersama', 'Mohon advis tatalaksana'],
  dokter_spesialis: ['Mohon konsul', 'Mohon rawat bersama', 'Mohon advis tatalaksana'],
  '': ['Edukasi pasien & keluarga', 'Persiapan pulang'],
};
const join = (cur, add) => (cur ? `${cur.replace(/[\s.;,]+$/, '')}; ${add}` : add);

let cache = null;
export function useProfessions() {
  const [list, setList] = useState(cache);
  useEffect(() => { if (cache) return; api('/api/cws/advice-targets', 'GET', undefined, { background: true }).then(r => { cache = r; setList(r); }).catch(() => setList([])); }, []);
  return list;
}
export const profLabel = (list, k) => (k ? list?.find(p => p.k === k)?.label || k : 'Semua PPA');
export const adviceToText = (list, profs) => list.filter(a => a.text.trim()).map(a => `${profLabel(profs, a.to)}${PRIO_TAG[a.prio] ? ` [${PRIO_TAG[a.prio]}]` : ''}: ${a.text.trim()}`).join('\n');

/* Ringkasan advice di bagian P SOAP */
export function AdviceChips({ advice, instruction, onEdit }) {
  const profs = useProfessions();
  if (!advice?.length && !instruction) return null;
  return <div className="av-sum">
    <div className="av-sum-h"><b>Advice ke PPA</b>{onEdit && <button type="button" className="link" onClick={onEdit}>Ubah</button>}</div>
    {advice?.length ? <ul>{advice.map((a, i) => { const I = PROF_ICON[a.to] || Users; return <li key={i} className={`p-${a.prio}`}><span className="av-ic"><I size={13} /></span>
      <span><b>{profLabel(profs, a.to)}{PRIO_TAG[a.prio] && <em>{PRIO_TAG[a.prio]}</em>}</b><small>{a.text}</small></span></li>; })}</ul>
      : <p className="av-legacy">{instruction}</p>}
  </div>;
}

export function AdviceComposer({ value, legacy, onChange, Mic }) {
  const profs = useProfessions();
  const [items, setItems] = useState(() => (value?.length ? value : legacy ? [{ to: '', text: legacy, prio: 'routine' }] : []));
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(items.length ? items.length - 1 : -1);
  useEffect(() => { onChange(items); }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
  const ordered = useMemo(() => (profs || []).slice().sort((a, b) => {
    const ia = FIRST.indexOf(a.k), ib = FIRST.indexOf(b.k);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || b.n - a.n || a.label.localeCompare(b.label);
  }), [profs]);
  const t = q.trim().toLowerCase();
  const shown = t ? ordered.filter(p => p.label.toLowerCase().includes(t)) : all ? ordered : ordered.slice(0, 8);
  const used = new Set(items.map(a => a.to));
  const add = k => { const i = items.findIndex(a => a.to === k); if (i >= 0) { setOpen(i); return; } setItems(x => [...x, { to: k, text: '', prio: 'routine' }]); setOpen(items.length); setQ(''); };
  const upd = (i, patch) => setItems(x => x.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const del = i => { setItems(x => x.filter((_, j) => j !== i)); setOpen(-1); };
  return <div className="av">
    <div className="av-pick">
      <div className="av-pick-h"><b>Tujuan advice</b><small>dari master profesi Nakes</small></div>
      <div className="search-box av-q"><Search size={15} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari profesi… (perawat, bidan, fisioterapi)" aria-label="Cari profesi" /></div>
      <div className="av-profs" role="list">
        {!profs && [0, 1, 2, 3, 4, 5].map(i => <span key={i} className="av-prof skl" />)}
        {shown.map(p => { const I = PROF_ICON[p.k] || Users; const on = used.has(p.k); return <button key={p.k} type="button" role="listitem" className={`av-prof${on ? ' on' : ''}`} onClick={() => add(p.k)} aria-pressed={on}>
          <span className="av-ic"><I size={15} /></span><span><b>{p.label}</b><small>{p.n ? `${p.n} nakes` : 'belum ada nakes'}</small></span>{on ? <Check size={15} className="av-ok" /> : <Plus size={15} />}</button>; })}
        {!t && <button type="button" className={`av-prof gen${used.has('') ? ' on' : ''}`} onClick={() => add('')}><span className="av-ic"><Users size={15} /></span><span><b>Semua PPA</b><small>advice umum</small></span>{used.has('') ? <Check size={15} className="av-ok" /> : <Plus size={15} />}</button>}
        {profs && t && !shown.length && <p className="muted small">Profesi “{q}” tidak ada di master Nakes.</p>}
      </div>
      {!t && ordered.length > 8 && <button type="button" className="link small av-more" onClick={() => setAll(v => !v)}><ChevronDown size={14} className={all ? 'up' : ''} />{all ? 'Ringkas' : `Profesi lain (${ordered.length - 8})`}</button>}
    </div>

    <div className="av-list">
      {!items.length && <div className="av-empty"><Stethoscope size={28} /><b>Belum ada advice</b><p>Pilih profesi tujuan di samping, lalu tulis instruksinya. Bisa lebih dari satu profesi.</p></div>}
      {items.map((a, i) => { const I = PROF_ICON[a.to] || Users; const ph = PHRASES[a.to] || PHRASES['']; const isOpen = open === i || !a.text;
        return <article key={`${a.to}-${i}`} className={`av-it p-${a.prio}${isOpen ? ' open' : ''}`}>
          <header><button type="button" className="av-it-h" onClick={() => setOpen(isOpen ? -1 : i)} aria-expanded={isOpen}>
            <span className="av-ic"><I size={15} /></span><span className="av-it-t"><b>{profLabel(profs, a.to)}</b>{!isOpen && <small>{a.text}</small>}</span>
            {PRIO_TAG[a.prio] && <em className="av-tag">{PRIO_TAG[a.prio]}</em>}</button>
            <button type="button" className="icon-btn" onClick={() => del(i)} aria-label={`Hapus advice ${profLabel(profs, a.to)}`}><Trash2 size={14} /></button></header>
          {isOpen && <div className="av-it-b">
            <div className="seg av-prio" role="radiogroup" aria-label="Prioritas">{ADV_PRIO.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={a.prio === k} className={a.prio === k ? 'on' : ''} onClick={() => upd(i, { prio: k })}>{l}</button>)}</div>
            <div className="av-ta"><textarea rows={3} value={a.text} onChange={e => upd(i, { text: e.target.value })} placeholder={`Instruksi untuk ${profLabel(profs, a.to).toLowerCase()}…`} aria-label={`Instruksi untuk ${profLabel(profs, a.to)}`} autoFocus={!a.text} />
              {Mic && <span className="av-mic"><Mic onText={x => upd(i, { text: join(a.text, x) })} /></span>}</div>
            <div className="av-ph">{ph.map(p => <button key={p} type="button" onClick={() => upd(i, { text: join(a.text, p) })} disabled={a.text.includes(p)}><Plus size={12} />{p}</button>)}</div>
          </div>}
        </article>; })}
      {items.some(a => !a.text.trim()) && <p className="av-warn"><X size={13} /> Advice tanpa isi tidak ikut disimpan.</p>}
    </div>
  </div>;
}
