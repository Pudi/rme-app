'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArrowRight, CheckCircle2, ChevronDown, CloudUpload, Copy, Eye, FileStack, FileText, GitMerge, Link2, Loader2, Plus, Power, Search, Send, ShieldCheck, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { api } from '@/lib/client';
import { render } from '@/lib/hdm-render';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { fmt, Empty, Skel } from './common';
import { CAT } from './DocumentCenter';

/* HDM — admin Template Surat & Impor PDF/ZIP langsung ke sistem. Ekstraksi teks di browser (pdf.js & JSZip dimuat dari CDN saat dibutuhkan). */
const VST = { DRAFT: ['Draft', 'mute'], REVIEW: ['Menunggu pengesahan', 'warn'], APPROVED: ['Berlaku', 'ok'], RETIRED: ['Pensiun', 'mute'] };
const BINDS = [['', '— isian manual —'], ['patient.name', 'Nama pasien'], ['patient.birth', 'Tempat, tgl lahir'], ['patient.age', 'Umur'], ['patient.gender', 'Jenis kelamin'], ['patient.mrn', 'No. RM'],
  ['patient.nik', 'NIK'], ['patient.jkn', 'No. JKN'], ['patient.address', 'Alamat'], ['rme.diagnosis', 'Diagnosis (RME)'], ['rme.dpjp', 'DPJP'], ['ri.ward', 'Ruang rawat'], ['ri.class', 'Kelas'],
  ['ri.admit', 'Tgl masuk RI'], ['ri.discharge', 'Tgl keluar'], ['enc.date', 'Tgl kunjungan'], ['enc.unit', 'Unit/poli'], ['enc.payer', 'Penjamin'], ['enc.number', 'No. episode'],
  ['vital.height', 'Tinggi badan'], ['vital.weight', 'Berat badan'], ['vital.bp', 'Tekanan darah']];
const GROUP_OF = b => (!b ? 'doc' : b.startsWith('patient') ? 'patient' : b.startsWith('rme') || b.startsWith('vital') ? 'clinical' : 'admin');
const ACTION = { new: ['Jenis baru', 'info'], version: ['Versi baru', 'ok'], link: ['Tautan (tidak diimpor)', 'mute'], skip: ['Lewati (duplikat)', 'mute'] };

export function LetterTemplates() {
  const toast = useToast();
  const canW = useCan('svc.consent.template').write;
  const [d, setD] = useState(null); const [q, setQ] = useState(''); const [cat, setCat] = useState('');
  const [open, setOpen] = useState(null); const [edit, setEdit] = useState(null); const [prev, setPrev] = useState(null);
  const load = useCallback(async () => { try { setD(await api('/api/hdm/templates')); } catch (e) { toast('Gagal memuat', e.message, 'danger'); } }, [toast]);
  useEffect(() => { load(); }, [load]);
  const act = async (payload, msg) => { try { await api('/api/hdm/templates', 'POST', payload); toast(msg, '', 'ok'); load(); return true; } catch (e) { toast('Gagal', e.message, 'warn'); return false; } };
  const openEdit = async (t, v) => {
    try { const x = v ? await api(`/api/hdm/templates?version=${v.id}`) : null; setEdit({ t, content: x ? JSON.parse(JSON.stringify(x.version.content)) : { title: t ? t.name.toUpperCase() : 'SURAT KETERANGAN', locale: 'id-ID', opening: '', fields: [], body: [''], closing: '', signer: { role: 'Dokter yang memeriksa', kind: 'DOCTOR' } } }); }
    catch (e) { toast('Gagal', e.message, 'warn'); }
  };
  const list = useMemo(() => (d ? d.types.filter(t => (!cat || t.category === cat) && (!q || `${t.name} ${t.code} ${(t.aliases || []).join(' ')}`.toLowerCase().includes(q.toLowerCase()))) : []), [d, q, cat]);
  if (!d) return <Skel n={6} h={64} />;
  const pend = d.types.reduce((n, t) => n + (t.versions || []).filter(v => v.status === 'REVIEW').length, 0);
  return (
    <div className="hd-adm">
      <p className="nc-callout warn small"><ShieldCheck size={15} /> Template v1 adalah <b>baseline</b> dari formulir SUKET/SUPER RSUD (tanpa nama/SIP/NIK dokter — penandatangan diambil dari akun). Wajib divalidasi Rekam Medis, Komite Medik & Hukum.</p>
      <div className="dc-filters">
        <div className="dc-search"><Search size={16} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari jenis surat" aria-label="Cari jenis surat" /></div>
        <div className="seg dc-seg">{[['', 'Semua'], ...Object.entries(CAT).map(([c, v]) => [c, v.short])].map(([c, l]) => <button key={c || 'all'} type="button" className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{l}</button>)}</div>
        {pend > 0 && <span className="dc-pill warn">{pend} menunggu pengesahan</span>}
        {canW && <button type="button" className="btn sm primary" onClick={() => openEdit(null, null)}><Plus size={14} /> Jenis baru</button>}
      </div>
      {list.length === 0 ? <Empty icon={FileStack} title="Tidak ada jenis surat" /> : <section className="dc-tpls">{list.map((t, i) => {
        const C = CAT[t.category] || CAT.ADM; const I = C.icon; const cur = (t.versions || []).find(v => v.status === 'APPROVED'); const isOpen = open === t.code; return (
          <article key={t.code} className={`dc-tpl hd-tpl t-${C.tone}${isOpen ? ' open' : ''}${t.active ? '' : ' off'}`} style={{ '--i': Math.min(i, 14) }}>
            <button type="button" className="dc-tpl-h" onClick={() => setOpen(isOpen ? null : t.code)} aria-expanded={isOpen}>
              <span className="dc-row-ic"><I size={17} /></span><span className="dc-row-t"><b>{t.name}</b><small>{t.code} · {C.short} · {t.service_scope.join('/')} · {t.link_target ? `tautan → ${t.link_target}` : cur ? `v${cur.version_no} berlaku` : 'belum ada versi berlaku'} · {t.issued} terbit{t.active ? '' : ' · nonaktif'}</small></span>
              {(t.versions || []).some(v => v.status === 'REVIEW') && <span className="dc-pill warn">Review</span>}<ChevronDown size={17} /></button>
            {isOpen && <div className="dc-tpl-b dc-rise">
              <p className="small muted">{t.description} {t.number_pattern && !t.link_target ? <>· Pola nomor <code>{t.number_pattern}</code></> : null}</p>
              {canW && !t.link_target && <div className="row"><button type="button" className="btn sm" onClick={() => openEdit(t, cur || (t.versions || [])[0])}><Plus size={14} /> Versi baru{cur ? ` dari v${cur.version_no}` : ''}</button>
                <button type="button" className="btn sm" onClick={() => act({ action: 'toggle', code: t.code }, t.active ? 'Jenis dinonaktifkan' : 'Jenis diaktifkan')}><Power size={14} /> {t.active ? 'Nonaktifkan' : 'Aktifkan'}</button></div>}
              {!t.link_target && <ol className="dc-vers">{(t.versions || []).map(v => { const [lbl, tone] = VST[v.status]; return <li key={v.id} className={`s-${tone}`}>
                <b>v{v.version_no}</b><span className={`dc-pill ${tone}`}>{lbl}</span><small>{v.source === 'IMPORT' ? `Impor: ${v.source_file || '-'}` : v.source === 'SEED' ? 'Baseline' : 'Manual'} · {v.fields} isian</small><small>{v.note || ''} · dibuat {fmt(v.created_at)}{v.approved_at ? ` · disahkan ${fmt(v.approved_at)}` : ''}</small>
                <span className="dc-vers-a">
                  <button type="button" className="btn sm" onClick={async () => { try { setPrev(await api(`/api/hdm/templates?version=${v.id}`)); } catch (e) { toast('Gagal', e.message, 'warn'); } }} aria-label="Pratinjau"><Eye size={13} /></button>
                  {canW && v.status === 'DRAFT' && <><button type="button" className="btn sm" onClick={() => openEdit(t, v)}>Ubah</button><button type="button" className="btn sm" onClick={() => act({ action: 'submit', id: v.id }, 'Diajukan untuk pengesahan')}><Send size={13} /> Ajukan</button></>}
                  {canW && v.status === 'REVIEW' && <button type="button" className="btn sm primary" onClick={() => act({ action: 'approve', id: v.id }, 'Versi disahkan & berlaku')}><CheckCircle2 size={13} /> Sahkan</button>}
                  {canW && ['DRAFT', 'REVIEW'].includes(v.status) && <button type="button" className="btn sm" onClick={() => act({ action: 'retire', id: v.id }, 'Versi dipensiunkan')} aria-label="Pensiunkan"><Archive size={13} /></button>}
                </span></li>; })}</ol>}
            </div>}
          </article>); })}</section>}
      {edit && <TemplateEditor e={edit} onClose={() => setEdit(null)} onSave={async (content, meta) => { if (await act({ action: 'save', code: edit.t?.code, ...meta, content }, 'Draft template disimpan')) setEdit(null); }} />}
      {prev && <Modal title={`Pratinjau ${prev.version.name} v${prev.version.version_no}`} onClose={() => setPrev(null)} wide><div className="hd-ed-prev solo"><PaperMini p={prev.preview} /></div></Modal>}
    </div>
  );
}

function PaperMini({ p }) {
  return (
    <article className="hd-paper"><header className="hd-paper-k"><img src="/brand/logo-rsud-128.png" alt="" width={30} height={30} /><div><small>PEMERINTAH KABUPATEN SIDOARJO</small><b>RSUD R.T. NOTOPURO</b></div></header>
      <h3>{p.title}</h3>{p.opening && <p>{p.opening}</p>}
      {p.rows.length > 0 && <table><tbody>{p.rows.map(r => <tr key={r.key}><th>{r.label}</th><td>: {r.value}</td></tr>)}</tbody></table>}
      {p.body.map((t, i) => <p key={i}>{t}</p>)}{p.closing && <p>{p.closing}</p>}
      <footer className="hd-paper-s"><div><small>Sidoarjo, ……………</small><small>{p.signer?.role}</small><span className="hd-esig pend">tanda tangan elektronik</span><b>‹nama dari akun›</b></div></footer>
    </article>
  );
}

/* Editor template terstruktur: isian (binding), paragraf ber-placeholder {{key}}, pratinjau langsung */
function TemplateEditor({ e, onClose, onSave }) {
  const [c, setC] = useState(e.content); const [meta, setMeta] = useState({ name: e.t?.name || '', category: e.t?.category || 'MED' });
  const set = (k, v) => setC(p => ({ ...p, [k]: v }));
  const setF = (i, k, v) => setC(p => ({ ...p, fields: p.fields.map((f, j) => (j === i ? { ...f, [k]: v, ...(k === 'bind' ? { group: GROUP_OF(v) } : {}) } : f)) }));
  const sample = Object.fromEntries((c.fields || []).map(f => [f.key, `‹${f.label}›`]));
  const unknown = [...new Set([c.opening, ...(c.body || []), c.closing].join(' ').match(/\{\{(\w+)\}\}/g) || [])].map(x => x.slice(2, -2)).filter(k => !(c.fields || []).some(f => f.key === k));
  return (
    <Modal title={e.t ? `Versi baru — ${e.t.name}` : 'Jenis surat baru'} onClose={onClose} wide footer={<><button type="button" className="btn" onClick={onClose}>Batal</button><button type="button" className="btn primary" disabled={!c.fields?.length || !(c.body || []).some(Boolean) || (!e.t && !meta.name)} onClick={() => onSave(c, e.t ? {} : meta)}>Simpan draft</button></>}>
      <div className="hd-te">
        <div className="hd-te-form">
          {!e.t && <div className="hd-te-row"><label className="hd-f"><span className="hd-f-l">Nama jenis surat</span><input value={meta.name} onChange={x => setMeta({ ...meta, name: x.target.value })} /></label>
            <label className="hd-f"><span className="hd-f-l">Kategori</span><select value={meta.category} onChange={x => setMeta({ ...meta, category: x.target.value })}>{Object.entries(CAT).filter(([k]) => k !== 'CON').map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label></div>}
          <div className="hd-te-row"><label className="hd-f"><span className="hd-f-l">Judul surat</span><input value={c.title || ''} onChange={x => set('title', x.target.value)} /></label>
            <label className="hd-f"><span className="hd-f-l">Bahasa</span><select value={c.locale || 'id-ID'} onChange={x => set('locale', x.target.value)}><option value="id-ID">Indonesia</option><option value="en-US">English</option></select></label></div>
          <label className="hd-f wide"><span className="hd-f-l">Kalimat pembuka</span><textarea rows={2} value={c.opening || ''} onChange={x => set('opening', x.target.value)} /></label>
          <fieldset className="hd-fs"><legend>Isian ({(c.fields || []).length}) — pilih sumber agar terisi otomatis</legend>
            <div className="hd-te-fields">{(c.fields || []).map((f, i) => <div key={i} className="hd-te-f">
              <input value={f.label} onChange={x => setF(i, 'label', x.target.value)} aria-label="Label" placeholder="Label" />
              <code title="Placeholder untuk paragraf">{`{{${f.key}}}`}</code>
              <select value={f.bind || ''} onChange={x => setF(i, 'bind', x.target.value || undefined)} aria-label="Sumber data">{BINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <select value={f.type || 'text'} onChange={x => setF(i, 'type', x.target.value)} aria-label="Tipe">{['text', 'textarea', 'date', 'number', 'select', 'multi'].map(t => <option key={t}>{t}</option>)}</select>
              <label className="hd-te-req"><input type="checkbox" checked={!!f.required} onChange={x => setF(i, 'required', x.target.checked)} /> wajib</label>
              <button type="button" className="btn sm" aria-label="Hapus isian" onClick={() => setC(p => ({ ...p, fields: p.fields.filter((_, j) => j !== i) }))}><Trash2 size={13} /></button>
              {['select', 'multi'].includes(f.type) && <input className="hd-te-opt" value={(f.options || []).join('; ')} onChange={x => setF(i, 'options', x.target.value.split(';').map(s => s.trim()).filter(Boolean))} placeholder="Pilihan, pisahkan dengan ;" aria-label="Pilihan" />}
            </div>)}</div>
            <button type="button" className="btn sm" onClick={() => setC(p => ({ ...p, fields: [...(p.fields || []), { key: `isian_${(p.fields || []).length + 1}`, label: 'Isian baru', type: 'text', group: 'doc' }] }))}><Plus size={13} /> Isian</button>
          </fieldset>
          <label className="hd-f wide"><span className="hd-f-l">Paragraf isi (pisahkan paragraf dengan baris kosong; sisipkan {'{{key}}'})</span><textarea rows={5} value={(c.body || []).join('\n\n')} onChange={x => set('body', x.target.value.split(/\n\s*\n/))} /></label>
          {unknown.length > 0 && <p className="nc-callout warn small">Placeholder tanpa isian: {unknown.map(k => `{{${k}}}`).join(', ')}</p>}
          <label className="hd-f wide"><span className="hd-f-l">Kalimat penutup</span><textarea rows={2} value={c.closing || ''} onChange={x => set('closing', x.target.value)} /></label>
          <div className="hd-te-row"><label className="hd-f"><span className="hd-f-l">Peran penandatangan</span><input value={c.signer?.role || ''} onChange={x => set('signer', { ...c.signer, role: x.target.value })} /></label>
            <label className="hd-f"><span className="hd-f-l">Kewenangan</span><select value={c.signer?.kind || 'DOCTOR'} onChange={x => set('signer', { ...c.signer, kind: x.target.value })}><option value="DOCTOR">Dokter</option><option value="OFFICIAL">Petugas</option><option value="ANY">Dokter/Bidan</option><option value="PATIENT">Pasien/keluarga (disaksikan petugas)</option></select></label></div>
        </div>
        <div className="hd-ed-prev"><PaperMini p={render(c, sample)} /></div>
      </div>
    </Modal>
  );
}

/* ---------------- Impor PDF / ZIP ---------------- */
const CDN = { pdf: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', worker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js', zip: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js' };
const loaded = {};
function loadScript(src, global) {
  if (typeof window === 'undefined') return Promise.reject(new Error('Hanya di browser'));
  if (window[global]) return Promise.resolve(window[global]);
  loaded[src] ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = () => (window[global] ? res(window[global]) : rej(new Error('Pustaka tidak tersedia'))); s.onerror = () => { delete loaded[src]; rej(new Error('Pustaka pembaca PDF/ZIP gagal dimuat (periksa koneksi)')); }; document.head.appendChild(s); });
  return loaded[src];
}
/* Teks PDF per baris dengan jarak antarkolom dipertahankan (mirip pdftotext -layout) agar parser dapat mengenali kolom & field */
async function pdfText(buf) {
  const lib = await loadScript(CDN.pdf, 'pdfjsLib'); lib.GlobalWorkerOptions.workerSrc = CDN.worker;
  const doc = await lib.getDocument({ data: buf }).promise; const pages = [];
  for (let n = 1; n <= Math.min(doc.numPages, 4); n++) {
    const pg = await doc.getPage(n); const tc = await pg.getTextContent(); const rows = [];
    for (const it of tc.items) { if (!it.str) continue; const y = Math.round(it.transform[5]); let r = rows.find(x => Math.abs(x.y - y) <= 2); if (!r) { r = { y, items: [] }; rows.push(r); } r.items.push({ x: it.transform[4], w: it.width, s: it.str, h: Math.abs(it.transform[0]) || 10 }); }
    rows.sort((a, b) => b.y - a.y);
    pages.push(rows.map(r => { r.items.sort((a, b) => a.x - b.x); let out = ''; let end = null;
      for (const it of r.items) { if (end != null) { const gap = it.x - end; out += gap > it.h * 1.6 ? '    ' : gap > it.h * 0.15 && !out.endsWith(' ') && !it.s.startsWith(' ') ? ' ' : ''; } out += it.s; end = it.x + it.w; }
      return out; }).join('\n'));
  }
  return pages.join('\n');
}
async function extractFiles(fileList, onProgress) {
  const out = []; const files = [...fileList];
  for (const f of files) {
    const name = f.name; const lower = name.toLowerCase();
    if (lower.endsWith('.zip')) {
      const JSZip = await loadScript(CDN.zip, 'JSZip'); const z = await JSZip.loadAsync(await f.arrayBuffer());
      const entries = Object.values(z.files).filter(e => !e.dir && /\.(pdf|txt)$/i.test(e.name) && !/__MACOSX|\/\._/.test(e.name)).slice(0, 120);
      for (const e of entries) { onProgress?.(e.name); try { out.push({ name: e.name, text: /\.txt$/i.test(e.name) ? await e.async('string') : await pdfText(await e.async('arraybuffer')) }); } catch (err) { out.push({ name: e.name, text: '', err: err.message }); } }
    } else if (lower.endsWith('.pdf')) { onProgress?.(name); try { out.push({ name, text: await pdfText(await f.arrayBuffer()) }); } catch (err) { out.push({ name, text: '', err: err.message }); } }
    else if (lower.endsWith('.txt')) out.push({ name, text: await f.text() });
  }
  return out;
}

export function LetterImport({ onDone }) {
  const toast = useToast();
  const canW = useCan('svc.consent.template').write;
  const [stage, setStage] = useState('drop'); const [prog, setProg] = useState(''); const [res, setRes] = useState(null); const [items, setItems] = useState([]);
  const [types, setTypes] = useState([]); const [paste, setPaste] = useState(false); const [ptxt, setPtxt] = useState(''); const [pname, setPname] = useState(''); const [show, setShow] = useState(null); const [over, setOver] = useState(false);
  const inp = useRef(null);
  useEffect(() => { api('/api/hdm/templates', 'GET', undefined, { background: true }).then(x => setTypes(x.types.filter(t => !t.link_target))).catch(() => {}); }, []);
  const analyze = async files => {
    setStage('read');
    try {
      const texts = await extractFiles(files, setProg);
      if (!texts.length) { toast('Tidak ada berkas yang didukung', 'Unggah PDF, ZIP berisi PDF, atau TXT.', 'warn'); setStage('drop'); return; }
      setProg(`Menganalisis ${texts.length} berkas…`);
      const x = await api('/api/hdm/templates', 'POST', { action: 'import_analyze', files: texts.map(t => ({ name: t.name, text: t.text })) });
      setRes(x); setItems(x.items.map(it => ({ ...it, target: it.match?.code || '' }))); setStage('review');
    } catch (e) { toast('Gagal membaca berkas', e.message, 'warn'); setStage('drop'); }
  };
  const upd = (i, k, v) => setItems(p => p.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const commit = async () => {
    const sel = items.filter(x => !x.error && ['new', 'version'].includes(x.action)).map(x => ({ action: x.action, target: x.action === 'version' ? x.target : undefined, code: x.code, category: x.category, name: x.title, file: x.name, content: x.content, number_pattern: x.number_pattern, service: x.service }));
    if (!sel.length) { toast('Tidak ada yang diimpor', 'Pilih “Jenis baru” atau “Versi baru” pada minimal satu berkas.', 'warn'); return; }
    setStage('save');
    try { const x = await api('/api/hdm/templates', 'POST', { action: 'import_commit', items: sel }); toast(`${x.imported.length} template diimpor sebagai draft`, 'Tinjau, lalu ajukan & sahkan di tab Template Surat.', 'ok'); setStage('drop'); setRes(null); onDone?.(); }
    catch (e) { toast('Gagal mengimpor', e.message, 'warn'); setStage('review'); }
  };
  const sum = useMemo(() => items.reduce((a, x) => ({ ...a, [x.error ? 'error' : x.action]: (a[x.error ? 'error' : x.action] || 0) + 1 }), {}), [items]);
  if (!canW) return <Empty icon={ShieldCheck} title="Butuh hak tulis Template">Impor template hanya untuk pengelola template (Rekam Medis).</Empty>;
  return (
    <div className="hd-imp">
      {stage !== 'review' && <>
        <div className={`hd-drop${over ? ' over' : ''}${stage !== 'drop' ? ' busy' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); if (stage === 'drop' && e.dataTransfer.files.length) analyze(e.dataTransfer.files); }}>
          {stage === 'drop' ? <>
            <span className="hd-drop-ic"><CloudUpload size={30} /></span><b>Tarik & lepas formulir surat di sini</b>
            <small>PDF, ZIP berisi banyak PDF (mis. folder SUKET / SUPER), atau TXT · dibaca langsung di browser, tidak ada berkas yang disimpan</small>
            <div className="row"><button type="button" className="btn primary" onClick={() => inp.current?.click()}><FileStack size={15} /> Pilih berkas</button><button type="button" className="btn" onClick={() => setPaste(true)}><Copy size={15} /> Tempel teks</button></div>
            <input ref={inp} type="file" accept=".pdf,.zip,.txt" multiple hidden onChange={e => { if (e.target.files.length) analyze(e.target.files); e.target.value = ''; }} />
          </> : <><Loader2 size={28} className="spin" /><b>{stage === 'save' ? 'Menyimpan draft template…' : 'Membaca & menganalisis…'}</b><small>{prog}</small></>}
        </div>
        <ul className="hd-imp-how">
          <li><Wand2 size={15} /><span><b>Otomatis:</b> judul, nomor, kode formulir, isian “Label : …”, pilihan □, paragraf & penutup dikenali; isian dicocokkan ke data RME (nama, RM, NIK, alamat, diagnosis, ruang…).</span></li>
          <li><GitMerge size={15} /><span><b>Anti-duplikat:</b> dibandingkan dengan jenis surat yang ada & sesama berkas; varian (panel narkoba, bahasa, spesialis) menjadi versi/pilihan, bukan jenis baru.</span></li>
          <li><Link2 size={15} /><span><b>Tidak dobel fitur:</b> consent tindakan → DCMS; SKDP/SPRI → Surat Kontrol. Nama, SIP & NIK dokter pada formulir dibuang.</span></li>
        </ul>
      </>}
      {stage === 'review' && res && <>
        <div className="hd-imp-sum">
          <b>{items.length} berkas dianalisis</b>
          {Object.entries(ACTION).map(([k, [l, t]]) => sum[k] ? <span key={k} className={`dc-pill ${t}`}>{sum[k]} {l}</span> : null)}{sum.error ? <span className="dc-pill bad">{sum.error} gagal dibaca</span> : null}
          <span className="sp" />
          <button type="button" className="btn" onClick={() => { setStage('drop'); setRes(null); }}><X size={15} /> Batal</button>
          <button type="button" className="btn primary" onClick={commit}><CheckCircle2 size={15} /> Impor {(sum.new || 0) + (sum.version || 0)} sebagai draft</button>
        </div>
        <ul className="hd-imp-list">{items.map((it, i) => { const C = CAT[it.category] || CAT.ADM; const I = C.icon; return (
          <li key={it.idx} className={`hd-imp-it t-${C.tone}${it.error ? ' err' : ''} a-${it.action}`} style={{ '--i': Math.min(i, 14) }}>
            <span className="dc-row-ic"><I size={16} /></span>
            <div className="hd-imp-t"><b>{it.title || it.name}</b><small title={it.name}>{it.name.split('/').pop()}</small>
              {it.error ? <small className="bad">{it.error}</small> : <span className="hd-type-m">
                <i>{C.short}</i><i className="auto"><Wand2 size={11} /> {it.stats.auto}/{it.stats.fields} otomatis</i><i>{it.stats.body} paragraf</i>
                {it.stats.redactions > 0 && <i className="red"><ShieldCheck size={11} /> {it.stats.redactions} data dokter dibuang</i>}
                {it.variant?.panel && <i>panel {it.variant.panel}</i>}{it.content?.locale === 'en-US' && <i>EN</i>}
                {it.match && <i className="rec">mirip “{it.match.name}” {Math.round(it.match.score * 100)}%</i>}
                {it.twin_of != null && <i>duplikat berkas #{it.twin_of + 1}</i>}{it.link && <i>→ {it.link}</i>}</span>}</div>
            {!it.error && <div className="hd-imp-a">
              <select value={it.action} onChange={e => upd(i, 'action', e.target.value)} disabled={it.action === 'link'} aria-label="Tindakan impor">{Object.entries(ACTION).filter(([k]) => k !== 'link' || it.action === 'link').map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
              {it.action === 'version' && <select value={it.target} onChange={e => upd(i, 'target', e.target.value)} aria-label="Jenis tujuan">{types.map(t => <option key={t.code} value={t.code}>{t.name}</option>)}</select>}
              {it.action === 'new' && <select value={it.category} onChange={e => upd(i, 'category', e.target.value)} aria-label="Kategori">{Object.entries(CAT).filter(([k]) => k !== 'CON').map(([k, v]) => <option key={k} value={k}>{v.short}</option>)}</select>}
              <button type="button" className="btn sm" onClick={() => setShow(it)} aria-label="Lihat hasil parsing"><Eye size={14} /></button>
            </div>}
          </li>); })}</ul>
      </>}
      {paste && <Modal title="Tempel teks formulir" onClose={() => setPaste(false)} footer={<><button type="button" className="btn" onClick={() => setPaste(false)}>Batal</button><button type="button" className="btn primary" disabled={ptxt.trim().length < 40} onClick={() => { setPaste(false); analyze([new File([ptxt], `${pname || 'formulir'}.txt`, { type: 'text/plain' })]); setPtxt(''); }}><Sparkles size={15} /> Analisis</button></>}>
        <label className="hd-f"><span className="hd-f-l">Nama formulir (opsional)</span><input value={pname} onChange={e => setPname(e.target.value)} placeholder="mis. Surat Keterangan Sehat" /></label>
        <label className="hd-f wide"><span className="hd-f-l">Teks (salin dari PDF/Word; untuk hasil pindaian gunakan OCR terlebih dahulu)</span><textarea rows={10} value={ptxt} onChange={e => setPtxt(e.target.value)} /></label>
      </Modal>}
      {show && <Modal title={`Hasil parsing — ${show.title}`} onClose={() => setShow(null)} wide>
        <div className="hd-te"><div className="hd-te-form">
          <p className="small muted">{show.reason}</p>
          <table className="hd-imp-fields"><thead><tr><th>Isian</th><th>Sumber otomatis</th><th>Tipe</th></tr></thead><tbody>{show.content.fields.map(f => <tr key={f.key}><td>{f.label}{f.required ? ' *' : ''}</td><td>{f.bind ? <span className="hd-src"><Wand2 size={10} /> {BINDS.find(b => b[0] === f.bind)?.[1] || f.bind}</span> : <span className="muted">manual</span>}</td><td>{f.type}{f.options ? ` (${f.options.length})` : ''}</td></tr>)}</tbody></table>
          <p className="small">Pola nomor: <code>{show.number_pattern || '—'}</code>{show.content.form_code ? <> · Kode formulir <code>{show.content.form_code}</code></> : null} · Penandatangan: {show.content.signer.role}</p>
        </div><div className="hd-ed-prev"><PaperMini p={render(show.content, Object.fromEntries(show.content.fields.map(f => [f.key, `‹${f.label}›`])))} /></div></div>
      </Modal>}
    </div>
  );
}
