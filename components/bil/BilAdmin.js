'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FileUp, Pencil, Plus, Search, Trash2, TriangleAlert } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '@/components/ui';
import { GOODS_KINDS, rupiah } from '@/lib/bil-calc';
import { BasisBadge, todayJk } from './common';

/* Tab di Master Tarif untuk Biaya Berjalan: (1) Harga Obat & BMHP, (2) Pengaturan & pemetaan penunjang.
   Dikelola di sini agar satu tempat dengan tarif tindakan/layanan — tidak ada master harga ganda. */

/* ---------------- Harga Obat & BMHP ---------------- */
export function PricesTab({ canWrite }) {
  const toast = useToast();
  const [f, setF] = useState({ q: '', kind: '', missing: false });
  const [d, setD] = useState(null);
  const [ed, setEd] = useState(null);
  const [imp, setImp] = useState(null);
  const load = useCallback(() => api(`/api/bil/prices?${new URLSearchParams({ q: f.q, kind: f.kind, missing: f.missing ? '1' : '' })}`, 'GET', null, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [f, toast]);
  useEffect(() => { const t = setTimeout(load, f.q ? 300 : 0); return () => clearTimeout(t); }, [load, f.q]);
  const save = async () => {
    try { await api('/api/bil/prices', 'POST', { action: 'save', ...ed }); toast('Harga tersimpan', ed.name || ed.item_code, 'ok'); setEd(null); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  };
  const off = async r => { try { await api('/api/bil/prices', 'POST', { action: 'deactivate', id: r.id }); toast('Harga dinonaktifkan', r.name, 'ok'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const doImport = async () => {
    try { const r = await api('/api/bil/prices', 'POST', { action: 'import', text: imp.text }); setImp({ ...imp, result: r }); load(); }
    catch (e) { toast('Gagal impor', e.message, 'danger'); }
  };
  const s = d?.summary;
  return (
    <div className="bl-adm">
      <p className="muted">Harga satuan obat, alkes, dan BMHP yang dipakai menghitung biaya dari <b>resep yang sudah diserahkan Farmasi</b> dan entri biaya. Tarif tindakan & layanan tetap di tab Matriks Tarif.</p>
      <div className="bl-kpis sm">
        <div><small>Obat berharga</small><b>{s ? s.priced_obat : '—'}</b></div>
        <div><small>Alkes/BMHP berharga</small><b>{s ? s.priced_other : '—'}</b></div>
        <div className={s?.drugs_no_price ? 'warn' : ''}><small>Formularium belum berharga</small><b>{s ? `${s.drugs_no_price}/${s.drugs}` : '—'}</b></div>
      </div>
      <div className="bl-filters">
        <label className="field kp-search bl-q"><Search size={16} aria-hidden="true" /><input value={f.q} onChange={e => setF(x => ({ ...x, q: e.target.value }))} placeholder="Cari kode / nama obat atau BMHP" aria-label="Cari harga" /></label>
        <div className="seg" role="group" aria-label="Jenis">{[['', 'Semua'], ['OBAT', 'Obat'], ['ALKES', 'Alkes'], ['BHP', 'BMHP']].map(([k, l]) => <button key={k} type="button" className={f.kind === k && !f.missing ? 'on' : ''} onClick={() => setF(x => ({ ...x, kind: k, missing: false }))}>{l}</button>)}</div>
        <button type="button" className={`btn${f.missing ? ' primary' : ''}`} onClick={() => setF(x => ({ ...x, missing: !x.missing, kind: '' }))}><TriangleAlert size={15} aria-hidden="true" /> Belum berharga</button>
        {canWrite && <><button type="button" className="btn" onClick={() => setImp({ text: '' })}><FileUp size={15} aria-hidden="true" /> Impor</button>
          <button type="button" className="btn primary" onClick={() => setEd({ kind: 'OBAT', effective_from: todayJk() })}><Plus size={15} aria-hidden="true" /> Harga baru</button></>}
      </div>
      <div className="tbl-wrap"><table className="tbl cardify"><thead><tr><th>Kode</th><th>Nama</th><th>Jenis</th><th>Satuan</th><th className="num">Harga</th><th>Berlaku</th><th>Aksi</th></tr></thead>
        <tbody>{d?.rows.map(r => (
          <tr key={`${r.kind}|${r.item_code}|${r.id || ''}`} className={r.is_active === false ? 'bl-off' : ''}>
            <td data-label="Kode"><span className="code">{r.item_code}</span></td><td data-label="Nama"><b>{r.name}</b>{r.note && <small className="muted block">{r.note}</small>}</td>
            <td data-label="Jenis">{GOODS_KINDS[r.kind] || r.kind}</td><td data-label="Satuan">{r.unit || '—'}</td>
            <td data-label="Harga" className="num">{r.price == null ? <span className="muted">belum ada</span> : <b>{rupiah(r.price)}</b>}</td>
            <td data-label="Berlaku" className="small">{r.effective_from || '—'}{r.is_active === false && <small className="block muted">nonaktif</small>}</td>
            <td data-label="Aksi">{canWrite && <div className="row">
              <button type="button" className="btn sm" onClick={() => setEd({ id: r.id, kind: r.kind, item_code: r.item_code, name: r.name, unit: r.unit, price: r.price == null ? '' : String(r.price), effective_from: todayJk(), note: '' })}>{r.price == null ? <><Plus size={13} aria-hidden="true" /> Isi harga</> : <><Pencil size={13} aria-hidden="true" /> Ubah</>}</button>
              {r.id && r.is_active !== false && <button type="button" className="btn sm" onClick={() => off(r)} aria-label={`Nonaktifkan harga ${r.name}`}><Trash2 size={13} aria-hidden="true" /></button>}</div>}</td>
          </tr>))}
          {d && !d.rows.length && <tr><td colSpan={7} className="muted">{f.missing ? 'Semua obat formularium sudah berharga.' : 'Belum ada harga. Tambahkan satu per satu atau impor dari daftar.'}</td></tr>}</tbody></table></div>

      {ed && <Modal title={ed.id || ed.item_code ? 'Harga obat / BMHP' : 'Harga baru'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" disabled={!ed.item_code || ed.price === '' || ed.price == null} onClick={save}>Simpan</button></>}>
        <div className="form-grid">
          <label>Jenis<select value={ed.kind} onChange={e => setEd({ ...ed, kind: e.target.value })}>{Object.entries(GOODS_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Kode barang<input value={ed.item_code || ''} onChange={e => setEd({ ...ed, item_code: e.target.value })} placeholder="kode formularium / BMHP" disabled={!!ed.id} /></label>
          <label className="span2">Nama<input value={ed.name || ''} onChange={e => setEd({ ...ed, name: e.target.value })} placeholder="kosong = ambil dari formularium" /></label>
          <label>Satuan<input value={ed.unit || ''} onChange={e => setEd({ ...ed, unit: e.target.value })} maxLength={20} placeholder="mis. tablet" /></label>
          <label>Harga satuan (Rp)<input inputMode="numeric" value={ed.price ?? ''} onChange={e => setEd({ ...ed, price: e.target.value.replace(/[^\d.]/g, '') })} autoFocus /></label>
          <label>Berlaku sejak<input type="date" value={ed.effective_from || ''} onChange={e => setEd({ ...ed, effective_from: e.target.value })} /></label>
          <label>Catatan<input value={ed.note || ''} onChange={e => setEd({ ...ed, note: e.target.value })} placeholder="mis. e-katalog / SK harga" maxLength={300} /></label>
        </div>
        <p className="muted small">Harga lama tetap tersimpan sebagai riwayat; biaya memakai harga yang berlaku pada tanggal pelayanan.</p>
      </Modal>}
      {imp && <Modal title="Impor harga" onClose={() => setImp(null)} footer={<><button className="btn" onClick={() => setImp(null)}>Tutup</button><button className="btn primary" disabled={!imp.text.trim()} onClick={doImport}>Impor</button></>}>
        <p className="muted">Tempel satu baris per barang: <code>kode;harga;satuan;nama</code> (pemisah <code>;</code>, koma, atau tab; satuan & nama boleh kosong untuk obat formularium). Kode yang ada di formularium dicatat sebagai obat, selain itu sebagai BMHP.</p>
        <textarea rows={8} value={imp.text} onChange={e => setImp({ ...imp, text: e.target.value })} placeholder={'PCT500;350;tablet\nSPUIT-5;1800;buah;Spuit 5 cc'} />
        {imp.result && <p className={imp.result.errors?.length ? 'bl-err' : 'bl-ok'}>{imp.result.saved} baris tersimpan{imp.result.errors?.length ? ` · ${imp.result.errors.join('; ')}` : '.'}</p>}
      </Modal>}
    </div>
  );
}

/* ---------------- Pengaturan & pemetaan penunjang ---------------- */
const AUTO = [['akomodasi', 'Akomodasi bed', 'Hari rawat × tarif ruang menurut kelas (Bed Management)'], ['visite', 'Visite DPJP', 'Per hari rawat inap'], ['kunjungan', 'Pemeriksaan dokter', 'Per kunjungan rawat jalan / IGD'],
  ['tindakan', 'Tindakan EHR', 'ICD-9-CM di Diagnosa & Tindakan → tindakan Master Tarif'], ['penunjang', 'Penunjang', 'Order lab/radiologi yang sudah diterima unit (perlu pemetaan di bawah)'],
  ['ventilasi', 'Ventilator/NIV/HFNC', 'Per hari dari Observasi Intensif'], ['resep', 'Resep diserahkan', 'Obat dari resep berstatus diserahkan Farmasi (perlu harga obat)']];
const CARE = [['inpatient', 'Rawat inap'], ['isolation', 'Isolasi'], ['icu', 'ICU'], ['hcu', 'HCU'], ['nicu', 'NICU'], ['picu', 'PICU'], ['maternity', 'Kebidanan'], ['perinatology', 'Perinatologi'], ['observation', 'Observasi']];

export function BilSettingsTab({ canWrite }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/api/bil/settings', 'GET', null, { background: true }).then(r => { setD(r); setS(r.setting); }).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    setBusy(true);
    try { const r = await api('/api/bil/settings', 'PUT', s); setS(r.setting); toast('Pengaturan tersimpan', 'Berlaku untuk semua biaya (diperbarui dalam ±30 detik)', 'ok'); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  };
  if (!s) return <div className="bl-skel"><span /><span /></div>;
  const up = (k, v) => setS(x => ({ ...x, [k]: v }));
  const nest = (k, k2, v) => setS(x => ({ ...x, [k]: { ...x[k], [k2]: v } }));
  return (
    <div className="bl-adm">
      <section className="card bl-set">
        <header><h3>Dasar tarif</h3><BasisBadge basis={d.basis.mode} /></header>
        <p className="muted">Biaya memakai daftar tarif <b>yang berlaku</b> pada tanggal pelayanan. Bila belum ada daftar resmi, biaya ditandai <b>Estimasi</b> memakai daftar cadangan di bawah.</p>
        <div className="form-grid">
          <label>Daftar tarif cadangan (estimasi)<select value={s.fallback_schedule || ''} disabled={!canWrite} onChange={e => up('fallback_schedule', e.target.value)}>
            <option value="">— tidak ada (biaya kosong sampai tarif resmi) —</option>{d.schedules.map(x => <option key={x.code} value={x.code}>{x.code} · {x.name} ({x.status}{x.is_assumption ? ', asumsi' : ''})</option>)}</select></label>
          <label>Peringatan plafon INA-CBG (%)<input type="number" min={50} max={100} value={s.warn_pct} disabled={!canWrite} onChange={e => up('warn_pct', e.target.value)} /></label>
        </div>
      </section>

      <section className="card bl-set">
        <header><h3>Sumber biaya otomatis</h3></header>
        <p className="muted">Biaya diambil dari modul yang sudah ada — petugas tidak mengetik ulang. Matikan sumber yang belum siap dipakai.</p>
        <ul className="bl-autos">{AUTO.map(([k, l, h]) => <li key={k}><label className="bl-chk"><input type="checkbox" disabled={!canWrite} checked={!!s.auto[k]} onChange={e => nest('auto', k, e.target.checked)} /> <span><b>{l}</b><small>{h}</small></span></label></li>)}</ul>
      </section>

      <section className="card bl-set">
        <header><h3>Kode tarif yang dipakai</h3></header>
        <p className="muted">Kode item di Master Tarif untuk biaya otomatis. Akomodasi mengikuti jenis ruang; kelas diambil dari ruang pasien.</p>
        <div className="form-grid g3">
          <label>Visite DPJP (tindakan)<input value={s.visite_item || ''} disabled={!canWrite} onChange={e => up('visite_item', e.target.value)} /></label>
          <label>Pemeriksaan RJ (tindakan)<input value={s.rj_item || ''} disabled={!canWrite} onChange={e => up('rj_item', e.target.value)} /></label>
          <label>Pemeriksaan IGD (tindakan)<input value={s.igd_item || ''} disabled={!canWrite} onChange={e => up('igd_item', e.target.value)} /></label>
          {CARE.map(([k, l]) => <label key={k}>Akomodasi {l} (layanan)<input value={s.accommodation[k] || ''} disabled={!canWrite} onChange={e => nest('accommodation', k, e.target.value)} /></label>)}
          {[['INVASIVE', 'Ventilator invasif'], ['NIV', 'NIV'], ['HFNC', 'HFNC']].map(([k, l]) => <label key={k}>{l} (tindakan/hari)<input value={s.vent_items[k] || ''} disabled={!canWrite} onChange={e => nest('vent_items', k, e.target.value)} /></label>)}
        </div>
        {canWrite && <div className="row end"><button type="button" className="btn primary" disabled={busy} onClick={save}>Simpan pengaturan</button></div>}
      </section>

      <Mappings canWrite={canWrite} />
    </div>
  );
}

function Mappings({ canWrite }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [pick, setPick] = useState(null);
  const load = useCallback(() => api('/api/bil/mappings', 'GET', null, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  const save = async (src, it) => {
    try { await api('/api/bil/mappings', 'POST', { src_code: src, item_type: it?.item_type, item_code: it?.code || '' }); toast(it ? 'Dipetakan' : 'Pemetaan dihapus', src, 'ok'); setPick(null); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  };
  return (
    <section className="card bl-set">
      <header><h3>Pemetaan penunjang → tarif</h3>{d && <span className={`bl-count${d.unmapped.length ? ' warn' : ''}`}>{d.unmapped.length} belum dipetakan</span>}</header>
      <p className="muted">Pemeriksaan lab/radiologi yang pernah diorder dan belum punya tarif. Petakan <b>sekali</b> ke tindakan/layanan di Master Tarif — semua pasien langsung terhitung. Pemeriksaan yang kodenya sama dengan kode tindakan otomatis terhitung.</p>
      {!d ? <div className="bl-skel"><span /></div> : <>
        {d.unmapped.length === 0 && <p className="bl-ok">Semua pemeriksaan yang pernah diorder sudah punya tarif.</p>}
        <ul className="bl-maps">{d.unmapped.map(r => (
          <li key={r.code}><span><b>{r.name}</b><small>{r.code} · {r.category || 'penunjang'} · {r.used}× diorder</small></span>
            {canWrite && <button type="button" className="btn sm primary" onClick={() => setPick(r)}>Petakan</button>}</li>))}</ul>
        {d.mapped.length > 0 && <details className="bl-det"><summary>{d.mapped.length} pemetaan tersimpan</summary>
          <ul className="bl-maps">{d.mapped.map(r => (
            <li key={r.code}><span><b>{r.name || r.code}</b><small>{r.code} → {r.item_name || r.item_code} ({r.item_type === 'LAYANAN' ? 'layanan' : 'tindakan'})</small></span>
              {canWrite && <button type="button" className="btn sm" onClick={() => save(r.code, null)} aria-label={`Hapus pemetaan ${r.name}`}><Trash2 size={13} aria-hidden="true" /></button>}</li>))}</ul></details>}
      </>}
      {pick && <MapModal row={pick} onClose={() => setPick(null)} onPick={it => save(pick.code, it)} />}
    </section>
  );
}

function MapModal({ row, onClose, onPick }) {
  const [t, setT] = useState(row.name || '');
  const [res, setRes] = useState(null);
  const seq = useRef(0);
  useEffect(() => {
    if (t.trim().length < 2) { setRes(null); return undefined; }
    const n = ++seq.current;
    const h = setTimeout(() => api(`/api/bil/mappings?find=${encodeURIComponent(t.trim())}`, 'GET', null, { background: true }).then(r => n === seq.current && setRes(r.items)).catch(() => {}), 250);
    return () => clearTimeout(h);
  }, [t]);
  return (
    <Modal title={`Petakan: ${row.name}`} onClose={onClose}>
      <label className="bl-search"><Search size={16} aria-hidden="true" /><input value={t} onChange={e => setT(e.target.value)} placeholder="Cari tindakan / layanan di Master Tarif" autoFocus aria-label="Cari item tarif" /></label>
      {res && !res.length && <p className="muted">Tidak ditemukan. Tambahkan dulu di Master Tindakan/Layanan.</p>}
      <ul className="bl-res">{res?.map(r => <li key={`${r.item_type}|${r.code}`}><button type="button" onClick={() => onPick(r)}><span className={`bl-k k-${r.item_type}`}>{r.item_type === 'TINDAKAN' ? 'Tindakan' : 'Layanan'}</span><b>{r.name}</b><small>{r.code}{r.category ? ` · ${r.category}` : ''}</small></button></li>)}</ul>
    </Modal>
  );
}
