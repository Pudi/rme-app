'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, Calculator, CheckCircle2, Info, Pencil, Pill, Plus, Search, Settings2, ShieldAlert, Trash2 } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast, InfoTip } from '../ui';
import { useCan } from '../Shell';

const API = '/api/cts/atc/ddd';
const CODE = 'master.pharmacy.atc';
const SRC = { WHO: ['WHO', 'ok'], KFT: ['KFT', 'brand'], RS: ['RS', ''], 'WHO-impor': ['Indeks WHO', 'ok'] };
const nf = v => (v == null ? '—' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 }));

/* Kalkulator DDD sesuai metode WHO: nilai DDD = jumlah × kekuatan ÷ DDD */
function Calc({ rules }) {
  const [f, setF] = useState({ qty: 30, strength: 500, su: 'mg', ddd: 3, du: 'g', freq: 3, per: 1 });
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const k = { g: 1e6, mg: 1e3, mcg: 1 };
  const conv = (v, a, b) => (k[a] && k[b] ? (v * k[a]) / k[b] : v);
  const value = f.ddd > 0 ? conv(f.qty * f.strength, f.su, f.du) / f.ddd : null;
  const daily = conv(f.freq * f.per * f.strength, f.su, f.du);
  const ratio = f.ddd > 0 ? daily / f.ddd : null;
  const U = ({ k: key }) => <select value={f[key]} onChange={e => set(key, e.target.value)} aria-label="Satuan">{['g', 'mg', 'mcg'].map(u => <option key={u}>{u}</option>)}</select>;
  return (
    <section className="dd-card dd-calc">
      <header><span className="dd-ic"><Calculator size={18} /></span><div><h3>Kalkulator DDD</h3><p>Nilai DDD = jumlah × kekuatan ÷ DDD WHO</p></div></header>
      <div className="dd-calc-g">
        <label><span>Jumlah diserahkan</span><input type="number" min="0" value={f.qty} onChange={e => set('qty', Number(e.target.value))} /></label>
        <label><span>Kekuatan</span><div className="dd-u"><input type="number" min="0" value={f.strength} onChange={e => set('strength', Number(e.target.value))} /><U k="su" /></div></label>
        <label><span>DDD WHO</span><div className="dd-u"><input type="number" min="0" step="any" value={f.ddd} onChange={e => set('ddd', Number(e.target.value))} /><U k="du" /></div></label>
        <label><span>Signa</span><div className="dd-u"><input type="number" min="0" value={f.freq} onChange={e => set('freq', Number(e.target.value))} aria-label="Frekuensi" /><b>×</b><input type="number" min="0" step="0.5" value={f.per} onChange={e => set('per', Number(e.target.value))} aria-label="Jumlah per kali" /></div></label>
      </div>
      <div className="dd-calc-r">
        <div><small>Nilai DDD</small><b>{nf(value)}</b><span>DDD</span></div>
        <div><small>Dosis harian</small><b>{nf(daily)}</b><span>{f.du}/hari</span></div>
        <div className={ratio >= 2 ? 'warn' : ''}><small>Rasio thd DDD</small><b>{nf(ratio)}×</b><span>{ratio >= 2 ? 'perlu dicek' : 'wajar'}</span></div>
      </div>
      <p className="muted small">Contoh dokumen: paracetamol 500 mg, 30 tablet, DDD 3 g → 30 × 500 mg ÷ 3000 mg = <b>5 DDD</b>. {rules ? `${rules} aturan DDD tersedia.` : ''}</p>
    </section>
  );
}

function RuleForm({ ed, setEd, meta, onSaved }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [sug, setSug] = useState([]);
  const set = (k, v) => setEd(x => ({ ...x, [k]: v }));
  useEffect(() => {
    if (ed.orig || !ed.atc_code || ed.atc_code.length < 2 || ed.name) { setSug([]); return undefined; }
    const t = setTimeout(() => api(`/api/cts/atc?q=${encodeURIComponent(ed.atc_code)}&level=level5`, 'GET', undefined, { background: true }).then(r => setSug(r.rows || [])).catch(() => setSug([])), 250);
    return () => clearTimeout(t);
  }, [ed.atc_code, ed.orig, ed.name]);
  const save = async () => {
    setBusy(true);
    try { await api(API, 'POST', { ...ed, orig_route: ed.orig?.route }); toast('Aturan DDD tersimpan', `${ed.atc_code} · ${meta.routes[ed.route] || ''}`); onSaved(); }
    catch (e) { toast('Belum tersimpan', e.message, 'danger'); } finally { setBusy(false); }
  };
  const ddd = Number(ed.ddd) || 0, mx = Number(ed.max_daily) || 0, uom = ed.uom || 'mg';
  const warnR = Number(meta.settings?.warn_ratio) || 2;
  const ratio = mx && ddd ? mx / ddd : null;
  const valid = /^[A-Z]\d{2}[A-Z]{2}\d{2}$/.test(ed.atc_code || '') && ddd > 0;
  return (
    <Modal title={ed.orig ? 'Ubah aturan DDD' : 'Aturan DDD baru'} onClose={() => setEd(null)}
      footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" disabled={busy || !valid} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan aturan'}</button></>}>
      <div className="dr">
        {ed.orig ? (
          <div className="dr-id"><span className="dr-id-ic"><Pill size={20} /></span>
            <div><code>{ed.atc_code}</code><b>{ed.name || 'Zat aktif'}</b><small>{[ed.group2, meta.routes[ed.route]].filter(Boolean).join(' · ')}</small></div></div>
        ) : (
          <section className="dr-sec"><h4>Zat aktif</h4>
            <label className="dr-search"><Search size={16} aria-hidden="true" />
              <input value={ed.atc_code || ''} onChange={e => setEd(x => ({ ...x, atc_code: e.target.value.toUpperCase(), name: null }))} placeholder="Kode ATC (N02BE01) atau nama zat" autoCapitalize="characters" aria-label="Kode ATC level 5" /></label>
            {ed.name && <p className="dr-picked"><CheckCircle2 size={14} /> <code>{ed.atc_code}</code> {ed.name}</p>}
            {sug.length > 0 && <ul className="dd-sug">{sug.slice(0, 6).map(s => <li key={s.code}><button type="button" onClick={() => setEd(x => ({ ...x, atc_code: s.code, name: s.display }))}><code>{s.code}</code> {s.display}</button></li>)}</ul>}
          </section>
        )}

        <section className="dr-sec"><h4>Rute pemberian <InfoTip label="Tentang rute">Kode rute sesuai indeks WHO (Adm.R). DDD bisa berbeda per rute, mis. amoksisilin oral 1,5 g, parenteral 3 g.</InfoTip></h4>
          <div className="dr-routes" role="radiogroup" aria-label="Rute pemberian">{Object.entries(meta.routes).map(([k, l]) =>
            <button key={k} type="button" role="radio" aria-checked={ed.route === k} className={ed.route === k ? 'on' : ''} onClick={() => set('route', k)}><b>{k}</b><span>{l}</span></button>)}</div>
        </section>

        <section className="dr-sec"><h4>Dosis harian</h4>
          <div className="dr-doses">
            <label className="dr-dose"><span>DDD <small>dosis pemeliharaan rata-rata/hari</small></span>
              <div className="dr-in"><input type="number" inputMode="decimal" step="any" min="0" value={ed.ddd ?? ''} onChange={e => set('ddd', e.target.value)} placeholder="0" />
                <select value={uom} onChange={e => set('uom', e.target.value)} aria-label="Satuan dosis">{meta.uoms.map(u => <option key={u}>{u}</option>)}</select></div></label>
            <label className="dr-dose max"><span>Maksimum <small>batas aman/hari · opsional</small></span>
              <div className="dr-in"><input type="number" inputMode="decimal" step="any" min="0" value={ed.max_daily ?? ''} onChange={e => set('max_daily', e.target.value)} placeholder="tidak ada" /><em>{uom}</em></div></label>
          </div>
          {ddd > 0 && <Scale ddd={ddd} mx={mx} warnR={warnR} uom={uom} />}
          {ratio != null && ratio < 1 && <p className="dr-err"><AlertTriangle size={14} /> Dosis maksimum lebih kecil dari DDD — periksa kembali satuannya.</p>}
        </section>

        <section className="dr-sec"><h4>Sumber & status</h4>
          <div className="dr-seg" role="radiogroup" aria-label="Sumber">{[['WHO', 'WHO'], ['KFT', 'Komite F&T'], ['RS', 'Formularium']].map(([k, l]) =>
            <button key={k} type="button" role="radio" aria-checked={(ed.source || 'KFT') === k} className={(ed.source || 'KFT') === k ? 'on' : ''} onClick={() => set('source', k)}>{l}</button>)}</div>
          <input className="dr-note-in" value={ed.note || ''} onChange={e => set('note', e.target.value)} placeholder="Catatan (opsional), mis. larutan inhalasi" aria-label="Catatan" />
          <label className="dr-switch"><input type="checkbox" checked={ed.is_active !== false} onChange={e => set('is_active', e.target.checked)} />
            <span className="track" aria-hidden="true" /><span><b>{ed.is_active !== false ? 'Aktif' : 'Nonaktif'}</b><small>{ed.is_active !== false ? 'Dipakai memeriksa setiap resep' : 'Tidak memicu alert'}</small></span></label>
        </section>
      </div>
    </Modal>
  );
}

/* Pratinjau zona alert: normal → peringatan (≥ warn × DDD) → bahaya (> maksimum) */
function Scale({ ddd, mx, warnR, uom }) {
  const warn = ddd * warnR;
  const end = Math.max(mx || 0, warn) * 1.25;
  const pct = v => `${Math.min(100, (v / end) * 100)}%`;
  const wEnd = mx ? Math.min(mx, end) : end;
  const zones = [['ok', 0, Math.min(warn, wEnd)], ['warn', Math.min(warn, wEnd), wEnd], ...(mx ? [['danger', mx, end]] : [])].filter(z => z[2] > z[1]);
  return (
    <div className="dr-scale" aria-label="Pratinjau zona alert">
      <div className="dr-bar">{zones.map(([c, a, b]) => <i key={c} className={c} style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` }} />)}
        <span className="mk" style={{ left: pct(ddd) }}><b>1× DDD</b></span></div>
      <div className="dr-legend">
        <span className="ok">Normal {mx && mx <= warn ? `≤ ${nf(mx)}` : `< ${nf(warn)}`} {uom}</span>
        {(!mx || mx > warn) && <span className="warn">Peringatan ≥ {nf(warn)} {uom}</span>}
        {mx ? <span className="danger">Bahaya &gt; {nf(mx)} {uom}</span> : <span className="muted">Tanpa batas maksimum</span>}
      </div>
    </div>
  );
}

function Settings({ s, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(s);
  useEffect(() => setF(s), [s]);
  const save = async () => { try { await api(API, 'POST', { settings: f }); toast('Pengaturan alert tersimpan'); onSaved(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  if (!f) return null;
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  return (
    <section className="dd-card">
      <header><span className="dd-ic"><Settings2 size={18} /></span><div><h3>Pengaturan alert</h3><p>Berlaku untuk semua resep di EHR</p></div></header>
      <div className="dd-row">
        <label className="dd-f"><span>Peringatan bila dosis harian ≥</span><div className="dd-u"><input type="number" step="0.5" min="1" max="10" value={f.warn_ratio} onChange={e => set('warn_ratio', e.target.value)} /><b>× DDD</b></div></label>
        <label className="dd-f"><span>Info dosis rendah bila &lt; <em>0 = mati</em></span><div className="dd-u"><input type="number" step="0.05" min="0" max="0.99" value={f.low_ratio} onChange={e => set('low_ratio', e.target.value)} /><b>× DDD</b></div></label>
        <label className="dd-f"><span>Usia dewasa mulai</span><div className="dd-u"><input type="number" min="12" max="21" value={f.adult_age} onChange={e => set('adult_age', e.target.value)} /><b>tahun</b></div></label>
      </div>
      <label className="check"><input type="checkbox" checked={!!f.dup_class} onChange={e => set('dup_class', e.target.checked)} /> Peringatkan duplikasi terapi (ATC level 4 sama, mis. omeprazole + lansoprazole)</label>
      <label className="dd-f"><span>Kecualikan prefiks ATC dari cek duplikasi</span><input value={f.dup_exclude || ''} onChange={e => set('dup_exclude', e.target.value.toUpperCase())} placeholder="B05,V" /></label>
      <div className="row end"><button className="btn primary" onClick={save}>Simpan pengaturan</button></div>
    </section>
  );
}

export function DddRules() {
  const toast = useToast();
  const canWrite = useCan(CODE).write;
  const [term, setTerm] = useState('');
  const [d, setD] = useState(null);
  const [ed, setEd] = useState(null);
  const load = useCallback(() => api(`${API}?q=${encodeURIComponent(term)}`).then(setD).catch(e => toast('Gagal', e.message, 'danger')), [term, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const del = async r => { if (!confirm(`Hapus aturan DDD ${r.atc_code} rute ${r.route}? Alert untuk rute ini tidak lagi dihitung.`)) return;
    try { await api(`${API}?atc=${r.atc_code}&route=${encodeURIComponent(r.route)}`, 'DELETE'); toast('Aturan dihapus'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const rows = useMemo(() => [...(d?.rules || []), ...(d?.who || [])], [d]);
  return (
    <div className="dd">
      <section className="dd-hero">
        <div><h2>DDD & Alert Peresepan</h2><p>Defined Daily Dose WHO per kode ATC dan rute dipakai untuk memeriksa setiap resep: dosis harian, dosis maksimum, duplikasi zat aktif & kelas terapi.</p></div>
        {canWrite && <button className="btn primary" onClick={() => setEd({ route: 'O', uom: 'mg', source: 'KFT', is_active: true })}><Plus size={16} /> Aturan DDD</button>}
        <div className="dd-kpis">
          <div><b>{d ? d.rules.length : '–'}</b><span>Aturan aktif</span></div>
          <div><b>{d ? d.rules.filter(r => r.max_daily).length : '–'}</b><span>Dengan dosis maks.</span></div>
          <div className={d?.drugs?.no_atc ? 'warn' : ''}><b>{d ? d.drugs.no_atc : '–'}</b><span>Obat tanpa ATC</span></div>
          <div className={d?.drugs?.no_ddd ? 'warn' : ''}><b>{d ? d.drugs.no_ddd : '–'}</b><span>ATC tanpa DDD</span></div>
        </div>
      </section>
      <div className="dd-levels" aria-label="Tingkat alert">
        <div className="lv danger"><ShieldAlert size={16} /><span><b>Bahaya</b> · melebihi dosis maksimum harian (per obat atau total zat aktif yang sama) — wajib alasan klinis</span></div>
        <div className="lv warn"><AlertTriangle size={16} /><span><b>Peringatan</b> · ≥ {d?.settings?.warn_ratio ?? 2}× DDD, duplikasi zat/kelas terapi, melebihi batas jumlah formularium — wajib konfirmasi</span></div>
        <div className="lv info"><Info size={16} /><span><b>Info</b> · pasien anak (DDD untuk dewasa), obat tanpa ATC/DDD, signa tak terbaca</span></div>
      </div>
      <div className="dd-grid">
        <div className="dd-main">
          <label className="fm-search"><Search size={17} aria-hidden="true" /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari kode ATC atau nama zat…" aria-label="Cari aturan DDD" /></label>
          {!d ? <p className="muted">Memuat…</p> : !rows.length ? <div className="fm-empty"><Pill size={30} /><b>Belum ada aturan DDD</b><p>Tambahkan dari indeks WHO ATC/DDD (whocc.no) atau impor CSV di tab Import.</p></div>
            : <ul className="dd-list">{rows.map(r => {
              const [sl, st] = SRC[r.source] || [r.source, '']; const imported = r.source === 'WHO-impor';
              return <li key={`${r.atc_code}-${r.route}-${r.source}`} className={`dd-rule${r.is_active === false ? ' off' : ''}`}>
                <div className="dd-rule-h"><code>{r.atc_code}</code><b>{r.name || '—'}</b><span className={`dd-src ${st}`}>{sl}</span></div>
                <div className="dd-rule-v">
                  <span className="dd-pill"><small>Rute</small>{d.routes[r.route] || r.route}</span>
                  <span className="dd-pill main"><small>DDD</small>{nf(r.ddd)} {r.uom}</span>
                  <span className={`dd-pill${r.max_daily ? ' max' : ''}`}><small>Maks/hari</small>{r.max_daily ? `${nf(r.max_daily)} ${r.uom}` : '—'}</span>
                  {r.drugs > 0 && <span className="dd-pill"><small>Obat</small>{r.drugs}</span>}
                </div>
                {(r.note || r.group2) && <p className="muted small">{[r.group2, r.note].filter(Boolean).join(' · ')}</p>}
                {canWrite && <div className="dd-rule-a">
                  <button className="btn sm" onClick={() => setEd({ ...r, orig: imported ? null : { route: r.route }, source: imported ? 'WHO' : r.source })}><Pencil size={14} /> {imported ? 'Jadikan aturan' : 'Ubah'}</button>
                  {!imported && <button className="icon-btn" aria-label={`Hapus aturan ${r.atc_code} ${r.route}`} onClick={() => del(r)}><Trash2 size={15} /></button>}</div>}
              </li>; })}</ul>}
        </div>
        <aside className="dd-side">
          <Calc rules={d?.rules?.length} />
          {canWrite && <Settings s={d?.settings} onSaved={load} />}
        </aside>
      </div>
      {ed && d && <RuleForm ed={ed} setEd={setEd} meta={d} onSaved={() => { setEd(null); load(); }} />}
    </div>
  );
}

/* Evaluasi penggunaan obat metode ATC/DDD: DU90%, DDD/1000 kunjungan, DDD/100 hari rawat */
export function DddUsage() {
  const toast = useToast();
  const iso = d => d.toISOString().slice(0, 10);
  const [range, setRange] = useState({ from: iso(new Date(Date.now() - 90 * 864e5)), to: iso(new Date()) });
  const [d, setD] = useState(null);
  const [only90, setOnly90] = useState(false);
  useEffect(() => { setD(null); api(`${API}?view=usage&from=${range.from}&to=${range.to}`).then(setD).catch(e => toast('Gagal', e.message, 'danger')); }, [range, toast]);
  const max = d?.rows?.[0]?.ddd || 1;
  const rows = (d?.rows || []).filter(r => !only90 || r.du90);
  return (
    <div className="dd">
      <section className="dd-hero">
        <div><h2>Evaluasi Penggunaan Obat (ATC/DDD)</h2><p>Dihitung otomatis dari resep EHR. DU90% = zat yang menyusun 90% total DDD — sasaran utama kajian ketepatan & kesesuaian formularium.</p></div>
        <div className="dd-range"><label><span>Dari</span><input type="date" value={range.from} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} /></label>
          <label><span>Sampai</span><input type="date" value={range.to} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} /></label></div>
        <div className="dd-kpis">
          <div><b>{d ? nf(d.totalDdd) : '–'}</b><span>Total DDD</span></div>
          <div><b>{d ? `${d.du90Count}/${d.rows.length}` : '–'}</b><span>Zat DU90%</span></div>
          <div><b>{d && d.encounters ? nf((d.totalDdd / d.encounters) * 1000) : '–'}</b><span>DDD/1000 kunjungan</span></div>
          <div><b>{d && d.bedDays ? nf((d.totalDdd / d.bedDays) * 100) : '–'}</b><span>DDD/100 hari rawat <InfoTip>Perkiraan: memakai seluruh resep dibagi hari-rawat dari Bed Management pada periode ini.</InfoTip></span></div>
          <div className={d?.alerts ? 'warn' : ''}><b>{d ? d.alerts : '–'}</b><span>Item ber-alert</span></div>
          <div className={d?.noAtc ? 'warn' : ''}><b>{d ? d.noAtc : '–'}</b><span>Item tanpa ATC</span></div>
        </div>
      </section>
      {!d ? <p className="muted">Memuat…</p> : !d.rows.length ? <div className="fm-empty"><BarChart3 size={30} /><b>Belum ada data</b><p>Resep dengan obat ber-ATC pada periode ini akan muncul di sini.</p></div> : <>
        <div className="dd-l2">{d.byL2.slice(0, 8).map(g => <span key={g.code}><code>{g.code}</code> {g.name || '—'} <b>{nf((g.ddd / d.totalDdd) * 100)}%</b></span>)}</div>
        <label className="check"><input type="checkbox" checked={only90} onChange={e => setOnly90(e.target.checked)} /> Tampilkan hanya DU90%</label>
        <ol className="dd-bars">{rows.map(r => <li key={r.atc_code} className={r.du90 ? 'in' : ''}>
          <div className="dd-bar-h"><code>{r.atc_code}</code><b>{r.name || '—'}</b>{r.du90 && <span className="dd-src ok">DU90%</span>}{r.alerts > 0 && <span className="dd-src warn">{r.alerts} alert</span>}</div>
          <div className="dd-bar"><i style={{ width: `${Math.max(2, ((r.ddd || 0) / max) * 100)}%` }} /></div>
          <small className="muted">{nf(r.ddd)} DDD · {nf(r.share * 100)}% · kumulatif {nf(r.cum * 100)}% · {r.items} item · {r.patients} pasien
            {d.encounters ? ` · ${nf(((r.ddd || 0) / d.encounters) * 1000)}/1000 kunjungan` : ''}</small>
        </li>)}</ol></>}
    </div>
  );
}
