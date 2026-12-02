'use client';
import { useState } from 'react';
import { Download, FileUp } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';

/* Impor massal terkontrol (blueprint 6.5): berkas CSV → validasi staging → laporan galat → terapkan sebagai Draft */
const TEMPLATES = {
  SDKI: { terms: 'kode,nama,jenis,kategori,subkategori,definisi,keterangan\n', components: 'kode,komponen,kelompok,deskripsi\n' },
  SLKI: { terms: 'kode,nama,ekspektasi,definisi,keterangan\n', components: 'kode,indikator,skor_1,skor_2,skor_3,skor_4,skor_5\n' },
  SIKI: { terms: 'kode,nama,definisi,keterangan\n', components: 'kode,tipe,aktivitas,implementasi\n' },
};
const HINT = {
  SDKI: { terms: 'jenis: aktual | risiko | promosi; kategori/subkategori: kode atau nama.', components: 'komponen: penyebab | gejala_mayor_subjektif | gejala_mayor_objektif | gejala_minor_subjektif | gejala_minor_objektif | faktor_risiko | kondisi_klinis' },
  SLKI: { terms: 'ekspektasi: meningkat | menurun | membaik.', components: 'Satu baris per indikator; minimal 2 deskripsi skor.' },
  SIKI: { terms: 'Satu baris per intervensi.', components: 'tipe: observasi | terapeutik | edukasi | kolaborasi' },
};

// CSV sederhana: tanda kutip, koma/titik koma, baris baru dalam kutip
export function parseCsv(text) {
  const src = text.replace(/^﻿/, '');
  const delim = (src.split('\n')[0].match(/;/g) || []).length > (src.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = []; let cell = ''; let qt = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (qt) { if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') qt = false; else cell += ch; continue; }
    if (ch === '"') qt = true; else if (ch === delim) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.some(c => c.trim()));
  if (!head) return [];
  const keys = head.map(h => h.trim().toLowerCase().replace(/\s+/g, '_'));
  return body.map(r => Object.fromEntries(keys.map((k, i) => [k, (r[i] || '').trim()])));
}

export default function ImportDialog({ meta, defaultKind, onClose, onDone }) {
  const toast = useToast();
  const [kind, setKind] = useState(defaultKind);
  const [format, setFormat] = useState('terms');
  const versions = meta.versions.filter(v => v.terminology === kind && v.status !== 'retired');
  const [version, setVersion] = useState(versions.find(v => v.status === 'active')?.id || versions[0]?.id || '');
  const [rows, setRows] = useState(null);
  const [file, setFile] = useState('');
  const [rep, setRep] = useState(null);
  const [busy, setBusy] = useState(false);

  function pickKind(k) { setKind(k); const vs = meta.versions.filter(v => v.terminology === k && v.status !== 'retired'); setVersion(vs.find(v => v.status === 'active')?.id || vs[0]?.id || ''); setRep(null); }
  async function onFile(e) {
    const f = e.target.files?.[0]; if (!f) return;
    setFile(f.name); setRep(null);
    setRows(parseCsv(await f.text()));
  }
  async function run(apply) {
    setBusy(true);
    try {
      const r = await api('/api/nursing/import', 'POST', { kind, version_id: version, format, rows, apply });
      setRep(r);
      if (r.applied) { toast('Impor selesai', `${r.imported} baris masuk sebagai Draft`); onDone(); }
    } catch (e) { toast('Impor gagal', e.message, 'danger'); }
    setBusy(false);
  }
  function template() {
    const blob = new Blob([TEMPLATES[kind][format]], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `template-${kind.toLowerCase()}-${format === 'terms' ? 'entri' : 'komponen'}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  return (
    <Modal title="Impor master keperawatan" onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Tutup</button>
      <button className="btn" disabled={!rows?.length || busy || !version} onClick={() => run(false)}>Validasi</button>
      <button className="btn primary" disabled={!rows?.length || busy || !version || !rep || rep.invalid > 0 || rep.applied} onClick={() => run(true)}>Terapkan sebagai Draft</button></>}>
      <p className="muted small">Pastikan isi berkas berasal dari sumber resmi yang sah dan berizin. Semua baris masuk sebagai <b>Draft</b> dan tetap melalui review klinis sebelum terbit.</p>
      <div className="rg-form">
        <div className="rg-field"><label>Terminologi</label><div className="rg-seg">{['SDKI', 'SLKI', 'SIKI'].map(k => <button key={k} type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => pickKind(k)}>{k}</button>)}</div></div>
        <div className="rg-field"><label htmlFor="im-v">Versi standar</label><select id="im-v" value={version} onChange={e => { setVersion(e.target.value); setRep(null); }}>{!versions.length && <option value="">Belum ada versi</option>}{versions.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</select></div>
        <div className="rg-field wide"><label>Isi berkas</label><div className="rg-seg">
          <button type="button" className={format === 'terms' ? 'on' : ''} aria-pressed={format === 'terms'} onClick={() => { setFormat('terms'); setRep(null); }}>Entri baru</button>
          <button type="button" className={format === 'components' ? 'on' : ''} aria-pressed={format === 'components'} onClick={() => { setFormat('components'); setRep(null); }}>{{ SDKI: 'Komponen diagnostik', SLKI: 'Indikator & skala', SIKI: 'Aktivitas' }[kind]}</button></div></div>
      </div>
      <p className="small" style={{ margin: '10px 0' }}><b>Kolom:</b> <code>{TEMPLATES[kind][format].trim()}</code><br /><span className="muted">{HINT[kind][format]}{format === 'components' ? ' Komponen ditambahkan ke draft yang sudah ada.' : ''}</span></p>
      <div className="row"><button type="button" className="btn sm" onClick={template}><Download size={14} /> Unduh template</button>
        <label className="btn sm" style={{ margin: 0 }}><FileUp size={14} /> Pilih berkas CSV<input type="file" accept=".csv,text/csv" hidden onChange={onFile} /></label>
        {file && <span className="small">{file} · {rows?.length || 0} baris</span>}</div>
      {rep && <div className={`nc-callout${rep.invalid ? ' warn' : ''}`} style={{ marginTop: 12 }}>
        {rep.applied ? <span><b>{rep.imported} baris</b> diimpor sebagai Draft.</span> : <span><b>{rep.valid}</b> valid, <b>{rep.invalid}</b> bermasalah dari {rep.total} baris.{!rep.invalid && ' Siap diterapkan.'}</span>}
      </div>}
      {rep?.report?.length > 0 && <ul className="nc-import-err">{rep.report.map(r => <li key={r.line}><b>Baris {r.line}</b>{r.code ? ` (${r.code})` : ''}: {r.errors.join('; ')}</li>)}</ul>}
    </Modal>
  );
}
