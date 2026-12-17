'use client';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FlaskConical, GitBranch, Plus, X } from 'lucide-react';
import { Modal } from '../ui';
import { Empty, Field, Skel, Tag, useInv, usePost } from './Common';
import { KLASS, LINE, PAYER_GROUP, CHEMO, toList } from '@/lib/inv-depo-calc';

/* Aturan depo (v0.107.0): resep otomatis menuju depo menurut jenis kunjungan, jalur layanan, penjamin, poli/ruang, sitostatika.
   Pemeriksa cakupan menunjukkan kombinasi yang belum punya depo; simulator menjelaskan mengapa sebuah resep ke depo tertentu. */
const PRESETS = [
  ['IGD — semua layanan', { name: 'IGD semua layanan', priority: 10, klass: 'EMER' }],
  ['Rawat jalan reguler — pasien umum', { name: 'RWJ spesialis reguler pasien umum', priority: 30, klass: 'AMB', line: 'reguler', payer: 'umum,asuransi,kso' }],
  ['Rawat jalan reguler — BPJS', { name: 'RWJ spesialis reguler pasien BPJS', priority: 30, klass: 'AMB', line: 'reguler', payer: 'jkn' }],
  ['Rawat jalan eksekutif', { name: 'RWJ eksekutif', priority: 20, klass: 'AMB', line: 'eksekutif' }],
  ['Sitostatika', { name: 'Sitostatika', priority: 5, chemo: 'yes' }],
];
const payerLabel = g => PAYER_GROUP[g] || g;

/* Pilih banyak dari daftar: tag terpilih + pilihan tambah (nyaman di ponsel) */
function MultiPick({ options, value, onChange, placeholder = 'Semua (tidak dibatasi)', label }) {
  const sel = toList(value);
  const rest = options.filter(([v]) => !sel.includes(v.toUpperCase()));
  const nm = Object.fromEntries(options.map(([v, l]) => [v.toUpperCase(), l]));
  return <div className="dr-multi">
    <div className="dr-tags">{sel.length ? sel.map(v => <button type="button" key={v} className="dr-tag" aria-label={`Hapus ${nm[v] || v}`} onClick={() => onChange(sel.filter(x => x !== v).join(','))}>{nm[v] || v}<X size={12} aria-hidden="true" /></button>) : <small className="muted">{placeholder}</small>}</div>
    {rest.length > 0 && <select aria-label={label} value="" onChange={e => e.target.value && onChange([...sel, e.target.value.toUpperCase()].join(','))}><option value="">+ Tambah…</option>{rest.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</div>;
}

export default function DepoRules() {
  const { d, load, loading } = useInv('depo_rules');
  const [edit, setEdit] = useState(null);
  const [sim, setSim] = useState(false);
  const [post] = usePost();
  if (loading && !d) return <Skel n={2} />;
  if (!d) return <Empty I={GitBranch} title="Aturan depo tidak dapat dimuat">Memerlukan hak akses Pengaturan Farmasi atau Mutu.</Empty>;
  const cov = d.coverage, gaps = cov.cells.filter(c => c.covered < c.total);
  const pct = cov.total ? Math.round(cov.covered / cov.total * 100) : 0;
  const toggle = async r => { const x = await post('depo_rule_save', { ...r, depo_id: r.depo_id, is_active: !r.is_active, reason: r.is_active ? 'Nonaktifkan aturan' : 'Aktifkan aturan' }, 'Aturan diperbarui.'); if (x) load(); };
  const del = async r => { if (!window.confirm(`Hapus aturan "${r.name}"?`)) return; const x = await post('depo_rule_delete', { id: r.id, reason: 'Hapus aturan' }, 'Aturan dihapus.'); if (x) load(); };
  return <section className="sf-card dr" aria-label="Aturan depo">
    <div className="sf-tools"><h4><GitBranch size={15} /> Aturan depo — resep ke depo otomatis</h4>
      <button className="btn sm" onClick={() => setSim(true)}><FlaskConical size={14} /> Coba aturan</button><button className="btn sm primary" onClick={() => setEdit({})}><Plus size={14} /> Tambah aturan</button></div>
    <p className="muted">Setiap resep diarahkan ke depo menurut aturan di bawah (urut prioritas, angka kecil lebih dulu; aturan pertama yang cocok menang). Tanpa aturan yang cocok dipakai depo cadangan di bawah.</p>
    <div className={`dr-cov ${gaps.length ? 'warn' : 'ok'}`} role="status">{gaps.length ? <AlertTriangle size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
      <span><b>{pct}% kombinasi layanan sudah punya depo</b> ({cov.covered}/{cov.total} poli/ruang × penjamin){gaps.length ? ` — ${gaps.length} kelompok belum tercakup` : ''}</span></div>
    {gaps.length > 0 && <div className="dr-gaps"><small className="muted">Belum ada depo untuk:</small><ul>{gaps.map(g => <li key={`${g.klass}${g.line}${g.payer_group}`}><b>{KLASS[g.klass] || g.klass}</b>{g.line ? ` · ${LINE[g.line.toLowerCase()] || g.line}` : ''} · penjamin {payerLabel(g.payer_group?.toLowerCase())}
      <small className="muted"> ({g.total - g.covered}/{g.total}{g.uncovered.length <= 4 ? `: ${g.uncovered.join(', ')}` : ''})</small></li>)}</ul></div>}
    {d.rules.length === 0 ? <Empty I={GitBranch} title="Belum ada aturan depo">Resep memakai depo cadangan per jenis kunjungan. Klik "Tambah aturan" — contoh siap pakai tersedia di formulir.</Empty> :
      <div className="sf-list sf-list-sm">{d.rules.map(r => <div key={r.id} className={`sf-row sf-row-s dr-row${r.is_active ? '' : ' off'}`}>
        <span className="dr-pri" title="Prioritas">{r.priority}</span>
        <span className="sf-rn"><b>{r.name}</b><small>{r.summary}</small>{r.note && <small className="muted">{r.note}</small>}</span>
        <span className="sf-rs"><Tag tone="ok">{r.depo_code}</Tag>{!r.depo_active && <Tag tone="bad">depo nonaktif</Tag>}{r.is_active && r.unused && <Tag tone="warn" title="Tidak ada poli/ruang yang akan memakai aturan ini (tertutup aturan lain atau tidak cocok)">tidak terpakai</Tag>}{r.hits > 0 && <small className="muted">{r.hits} kombinasi</small>}</span>
        <span className="dr-act"><button className="btn sm" onClick={() => setEdit(r)}>Ubah</button><button className="btn sm" onClick={() => toggle(r)}>{r.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button><button className="btn sm" aria-label={`Hapus ${r.name}`} onClick={() => del(r)}><X size={14} /></button></span></div>)}</div>}
    {edit && <RuleModal row={edit} d={d} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); }} />}
    {sim && <SimModal d={d} onClose={() => setSim(false)} />}
  </section>;
}

function RuleModal({ row, d, onClose, onDone }) {
  const [f, setF] = useState({ name: row.name || '', priority: row.priority ?? 50, depo_id: row.depo_id || '', klass: row.klass || '', line: row.line || '', payer: row.payer || '', clinic: row.clinic || '', ward: row.ward || '', chemo: row.chemo || '', note: row.note || '', is_active: row.is_active ?? true });
  const [post, busy] = usePost();
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const payers = useMemo(() => [...Object.entries(PAYER_GROUP), ...d.universe.payers.map(p => [p.code, `Kode ${p.code} — ${p.name}`])], [d]);
  const clinics = d.universe.clinics.map(c => [c.code, `${c.code} · ${c.name}`]), wards = d.universe.wards.map(w => [w.code, `${w.code} · ${w.name}`]);
  const go = async () => { const r = await post('depo_rule_save', { id: row.id, ...f, reason: row.id ? 'Ubah aturan depo' : 'Tambah aturan depo' }, 'Aturan tersimpan.'); if (r) onDone(); };
  return <Modal title={row.id ? 'Ubah aturan depo' : 'Tambah aturan depo'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !f.name.trim() || !f.depo_id} onClick={go}>Simpan</button></>}>
    <div className="sf-form">
      {!row.id && <Field label="Mulai dari contoh"><select value="" aria-label="Contoh aturan" onChange={e => { const p = PRESETS[Number(e.target.value)]; if (p) setF(x => ({ ...x, name: '', klass: '', line: '', payer: '', chemo: '', ...p[1] })); }}><option value="">— isi manual —</option>{PRESETS.map((p, i) => <option key={p[0]} value={i}>{p[0]}</option>)}</select></Field>}
      <div className="sf-form-l"><Field label="Nama aturan *"><input value={f.name} maxLength={120} onChange={e => set('name', e.target.value)} placeholder="mis. RWJ reguler pasien BPJS" /></Field>
        <Field label="Prioritas (1–999)" hint="Angka kecil diperiksa lebih dulu."><input type="number" min={1} max={999} value={f.priority} onChange={e => set('priority', e.target.value === '' ? '' : Number(e.target.value))} /></Field></div>
      <Field label="Depo tujuan *"><select value={f.depo_id} onChange={e => set('depo_id', e.target.value)}><option value="">— pilih depo —</option>{d.depos.map(x => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}</select></Field>
      <p className="muted small">Syarat di bawah bersifat DAN antar-baris dan ATAU di dalam satu baris. Kosong = tidak dibatasi.</p>
      <Field label="Jenis kunjungan"><MultiPick label="Jenis kunjungan" options={Object.entries(KLASS)} value={f.klass} onChange={v => set('klass', v)} /></Field>
      <Field label="Jalur layanan"><MultiPick label="Jalur layanan" options={Object.entries(LINE)} value={f.line} onChange={v => set('line', v)} /></Field>
      <Field label="Penjamin" hint="Kelompok penjamin atau kode penjamin tertentu."><MultiPick label="Penjamin" options={payers} value={f.payer} onChange={v => set('payer', v)} /></Field>
      <Field label="Poli / unit rawat jalan"><MultiPick label="Poli" options={clinics} value={f.clinic} onChange={v => set('clinic', v)} /></Field>
      <Field label="Ruang rawat (bangsal)"><MultiPick label="Ruang rawat" options={wards} value={f.ward} onChange={v => set('ward', v)} /></Field>
      <Field label="Sitostatika"><select value={f.chemo} onChange={e => set('chemo', e.target.value)}>{Object.entries(CHEMO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="Catatan"><input value={f.note} maxLength={300} onChange={e => set('note', e.target.value)} /></Field>
      {row.id && <label className="fx-ck"><input type="checkbox" checked={f.is_active} onChange={e => set('is_active', e.target.checked)} /> Aktif</label>}
    </div></Modal>;
}

function SimModal({ d, onClose }) {
  const [f, setF] = useState({ klass: 'AMB', line: 'reguler', payer_group: 'jkn', payer_code: '', clinic: '', ward: '', chemo: false, rx_number: '' });
  const [res, setRes] = useState(null);
  const [post, busy] = usePost();
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  useEffect(() => { setRes(null); }, [f.klass, f.line, f.payer_group, f.clinic, f.ward, f.chemo, f.rx_number]);
  const run = async () => { const r = await post('depo_sim', f.rx_number.trim() ? { rx_number: f.rx_number.trim() } : f); if (r) setRes(r); };
  return <Modal title="Coba aturan depo" onClose={onClose} footer={<button className="btn primary" disabled={busy} onClick={run}>Tentukan depo</button>}>
    <div className="sf-form"><Field label="Nomor resep (opsional)" hint="Bila diisi, data kunjungan nyata dipakai dan isian di bawah diabaikan."><input value={f.rx_number} onChange={e => set('rx_number', e.target.value)} placeholder="mis. RX-2026-…" /></Field>
      <div className="sf-form-l"><Field label="Jenis kunjungan"><select value={f.klass} onChange={e => set('klass', e.target.value)}>{Object.entries(KLASS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Jalur layanan"><select value={f.line} onChange={e => set('line', e.target.value)}><option value="">(tidak ada)</option>{Object.entries(LINE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Penjamin"><select value={f.payer_group} onChange={e => set('payer_group', e.target.value)}>{Object.entries(PAYER_GROUP).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Poli"><select value={f.clinic} onChange={e => set('clinic', e.target.value)}><option value="">(bebas)</option>{d.universe.clinics.map(c => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}</select></Field>
        <Field label="Ruang rawat"><select value={f.ward} onChange={e => set('ward', e.target.value)}><option value="">(bebas)</option>{d.universe.wards.map(w => <option key={w.code} value={w.code}>{w.code} · {w.name}</option>)}</select></Field></div>
      <label className="fx-ck"><input type="checkbox" checked={f.chemo} onChange={e => set('chemo', e.target.checked)} /> Resep sitostatika</label>
      {res && <div className="dr-res" role="status"><div className={`dr-cov ${res.depo ? 'ok' : 'warn'}`}>{res.depo ? <CheckCircle2 size={16} aria-hidden="true" /> : <AlertTriangle size={16} aria-hidden="true" />}
        <span>{res.depo ? <><b>{res.depo.code} · {res.depo.name}</b> — {res.via === 'rule' ? `aturan "${res.rule.name}"` : 'depo cadangan per jenis kunjungan'}</> : <b>Belum ada depo untuk kombinasi ini — apoteker memilih manual.</b>}</span></div>
        {res.trace.length > 0 && <ol className="dr-trace">{res.trace.map(t => <li key={t.id} className={t.win ? 'win' : t.match ? 'hit' : ''}><b>{t.priority}. {t.name}</b> → {t.depo}<small>{t.win ? ' ✔ dipakai' : t.match ? ' cocok, tetapi aturan di atasnya menang' : ` dilewati: ${t.why.join('; ') || '—'}`}</small></li>)}</ol>}</div>}
    </div></Modal>;
}
