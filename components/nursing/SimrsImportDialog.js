'use client';
import { useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, CircleAlert, Database, FileSpreadsheet, ShieldCheck, Upload } from 'lucide-react';
import { api } from '@/lib/client';
import { buildAskepPayload, detectKind, FILE_KINDS } from '@/lib/askep-build';
import { InfoTip, Modal, useToast } from '../ui';

/* Impor paket master askep dari 5 berkas CSV ekspor SIMRS lama.
   Berkas dikenali otomatis dari kolomnya → pratinjau & laporan mutu di browser → server mengolah ulang & mengimpor dalam satu transaksi. */
const NOTE_LABEL = {
  sdki_kategori_dikoreksi: 'Kategori/subkategori SDKI dikoreksi sesuai rentang kode', kode_dinormalkan: 'Kode dinormalkan', kode_bermasalah: 'Kode bermasalah → Review klinis',
  sdki_jenis_ditebak: 'Jenis diagnosis ditebak dari nama', sdki_ganda: 'SDKI ganda dilewati', komponen_ganda_dibuang: 'Komponen ganda dibuang', komponen_tanpa_induk: 'Komponen tanpa induk',
  aktivitas_tipe_kosong: 'Aktivitas tanpa tipe → terapeutik', mapping_tanpa_sdki: 'Mapping tanpa kode SDKI', mapping_referensi_hilang: 'Mapping ke kode yang tidak ada', mapping_ganda: 'Mapping ganda',
  sdki_aktual_belum_lengkap: 'SDKI aktual belum lengkap (penyebab/gejala mayor)', sdki_risiko_tanpa_faktor: 'SDKI risiko tanpa faktor risiko', slki_tanpa_indikator: 'SLKI tanpa indikator',
  siki_tanpa_aktivitas: 'SIKI tanpa aktivitas', sdki_tanpa_mapping: 'SDKI belum punya mapping',
};
const nf = n => (n ?? 0).toLocaleString('id-ID');

export default function SimrsImportDialog({ onClose, onDone }) {
  const toast = useToast();
  const [files, setFiles] = useState({});        // kind → { name, text }
  const [unknown, setUnknown] = useState([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [drag, setDrag] = useState(false);
  const complete = Object.keys(FILE_KINDS).every(k => files[k]);
  const built = useMemo(() => {
    if (!complete) return null;
    try { return buildAskepPayload(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.text]))); } catch (e) { return { error: e.message }; }
  }, [files, complete]);

  async function addFiles(list) {
    const next = { ...files }, bad = [];
    for (const f of list) {
      const text = await f.text();
      const k = detectKind(text);
      if (k) next[k] = { name: f.name, text, size: f.size }; else bad.push(f.name);
    }
    setFiles(next); setUnknown(bad); setDone(null);
  }
  async function run() {
    setBusy(true);
    try {
      const r = await api('/api/nursing/import-simrs', 'POST', { files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.text])) });
      setDone(r);
      if (r.already) toast('Paket sudah pernah diimpor', 'Data yang sama sudah ada di sistem — tidak ada perubahan.', 'warn');
      else { toast('Impor master askep selesai', `SDKI ${r.result.sdki}, SLKI ${r.result.slki}, SIKI ${r.result.siki}, mapping ${r.result.mapping}, template ${r.result.template}.`); onDone?.(); }
    } catch (e) { toast('Impor gagal', e.message, 'danger'); }
    setBusy(false);
  }
  const s = built?.summary, res = done?.result;
  return (
    <Modal wide title={<span className="row" style={{ gap: 8 }}><Database size={20} /> Impor paket master askep SIMRS
      <InfoTip>Unggah 5 berkas CSV ekspor master askep SIMRS lama. Berkas diolah sama persis dengan paket resmi: kategori/subkategori disesuaikan SDKI, kode dinormalkan, baris ganda & data terhapus dibuang, <b>nama staf tidak ikut tersimpan</b>. Entri yang sudah ada tidak ditimpa; paket yang sama tidak diimpor dua kali.</InfoTip></span>}
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>{done ? 'Tutup' : 'Batal'}</button>
        {!done && <button className="btn primary" disabled={!built || built.error || busy || built.leak?.length} onClick={run}><Upload size={16} /> {busy ? 'Mengimpor…' : 'Impor sekarang'}</button>}</>}>
      <label className={`si-drop${drag ? ' on' : ''}`} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={e => { e.preventDefault(); setDrag(false); addFiles([...e.dataTransfer.files]); }}>
        <input type="file" accept=".csv,text/csv" multiple hidden onChange={e => addFiles([...e.target.files])} />
        <Upload size={26} /><b>Pilih atau seret 5 berkas CSV sekaligus</b><span className="muted small">master_askep_kategori · sdki · slki_siki · sdki_slki_siki_ket · mapping</span>
      </label>
      <div className="si-slots">
        {Object.entries(FILE_KINDS).map(([k, v]) => (
          <div key={k} className={`si-slot${files[k] ? ' ok' : ''}`}>
            {files[k] ? <CheckCircle2 size={18} /> : <FileSpreadsheet size={18} />}
            <span><b>{v.label}</b><small>{files[k] ? `${files[k].name} · ${nf(Math.round(files[k].size / 1024))} KB` : 'Belum dipilih'}</small></span>
          </div>))}
      </div>
      {unknown.length > 0 && <p className="si-warn"><CircleAlert size={15} /> Tidak dikenali: {unknown.join(', ')}. Pastikan berkas adalah ekspor tabel master_askep_* dengan baris judul kolom.</p>}
      {built?.error && <p className="si-warn"><CircleAlert size={15} /> {built.error}</p>}
      {built?.leak?.length > 0 && <p className="si-warn"><CircleAlert size={15} /> Pengaman privasi: nama staf terdeteksi di isi data. Impor tidak diizinkan.</p>}
      {s && !built.error && <>
        <h4 className="si-h">{res ? 'Hasil impor' : 'Pratinjau'}</h4>
        <div className="si-stats">
          {[['SDKI', res?.sdki ?? s.sdki], ['SLKI', res?.slki ?? s.slki], ['SIKI', res?.siki ?? s.siki], ['Mapping', res?.mapping ?? s.mapping],
            ...(res ? [['Template CTS', res.template]] : []), ['Komponen SDKI', res?.komponen_sdki ?? s.etiologi + s.gejala + s.faktor_risiko + s.kondisi_klinis],
            ['Indikator SLKI', res?.indikator ?? s.indikator], ['Aktivitas SIKI', res?.aktivitas ?? s.aktivitas]].map(([l, v]) => <div key={l}><b>{nf(v)}</b><small>{l}</small></div>)}
        </div>
        {done?.already && <p className="si-info"><ShieldCheck size={16} /> Paket ini sudah pernah diimpor (sidik {done.hash.slice(0, 12)}…). Tidak ada perubahan.</p>}
        {res && Object.keys(res.dilewati || {}).length > 0 && <p className="si-info"><ShieldCheck size={16} /> Dilewati karena kodenya sudah ada: {Object.entries(res.dilewati).map(([k, v]) => `${k} ${v.length}`).join(', ')}.</p>}
        {!res && !done && <p className="si-info"><ShieldCheck size={16} /> Nama staf tidak ikut tersimpan. Entri berkode bermasalah masuk sebagai <b>Review klinis</b> untuk ditinjau Komite Keperawatan.</p>}
        <details className="si-notes"><summary><ChevronDown size={15} /> Laporan mutu data ({Object.values(built.notes).filter(v => v.length && !(v.length === 1 && v[0] === '0')).length} catatan)</summary>
          <ul>{Object.entries(built.notes).filter(([, v]) => v.length && !(v.length === 1 && v[0] === '0')).map(([k, v]) => (
            <li key={k}><b>{NOTE_LABEL[k] || k}</b> <span className="muted">({k === 'komponen_ganda_dibuang' ? v[0] : v.length})</span>{k !== 'komponen_ganda_dibuang' && <div className="small muted">{v.slice(0, 8).join(' · ')}{v.length > 8 ? ' …' : ''}</div>}</li>))}</ul>
        </details>
      </>}
    </Modal>
  );
}
