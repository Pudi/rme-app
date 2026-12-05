'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BadgeCheck, BriefcaseMedical, Building2, CalendarClock, ChevronLeft, ChevronRight, CloudDownload, FileBadge, Fingerprint, IdCard, Pencil, Plus, Search, ShieldAlert, UserRound, Users, X } from 'lucide-react';
import { api, fmtDate, fmtTime } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { Integ } from './MdiMasters';

/* Master Tenaga Kesehatan (Practitioner SATUSEHAT) — daftar ringkas, filter cepat, form bertahap */
const IHS = { pending: ['Belum dicek', 'gray'], found: ['IHS terverifikasi', 'ok'], not_found: ['IHS tidak ditemukan', 'bad'], multiple: ['IHS ganda', 'warn'], error: ['Gagal cek IHS', 'warn'], no_nik: ['NIK kosong', 'warn'] };
const PER = 30;
const nf = n => Number(n || 0).toLocaleString('id-ID');
const HUE = { dokter: 215, dokter_spesialis: 230, dokter_gigi: 195, perawat: 160, bidan: 330, apoteker: 30, ttk: 40, atlm: 280, radiografer: 260, nutrisionis: 95 };
const hue = p => HUE[p] ?? 200;
const initials = n => String(n || '?').replace(/^(dr|drg|ns|apt|bd)\.?\s+/i, '').replace(/,.*$/, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const sipState = r => (!r.sip_number ? ['none', 'Belum ada SIP'] : r.sip_days == null ? ['ok', 'SIP tercatat'] : r.sip_days < 0 ? ['bad', 'SIP kedaluwarsa'] : r.sip_days <= 90 ? ['warn', `SIP habis ${r.sip_days} hari lagi`] : ['ok', `SIP s.d. ${fmtDate(r.sip_valid_until)}`]);
const plus5 = () => { const d = new Date(); d.setFullYear(d.getFullYear() + 5); return d.toISOString().slice(0, 10); };

export default function PractitionerView({ canWrite }) {
  const toast = useToast();
  const [f, setF] = useState({ q: '', profession: '', ihs: '', sip: '' });
  const [act, setAct] = useState('aktif');
  const [rows, setRows] = useState(null);
  const [meta, setMeta] = useState(null);
  const [ed, setEd] = useState(null);
  const [sel, setSel] = useState([]);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);
  const load = useCallback(() => api(`/api/mdi/practitioners?${new URLSearchParams({ ...f, profession: '' })}`, 'GET', undefined, { background: true }).then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [f, toast]);
  const loadMeta = useCallback(() => api('/api/mdi/practitioners?meta=1', 'GET', undefined, { background: true }).then(setMeta).catch(() => {}), []);
  useEffect(() => { const h = setTimeout(load, 250); return () => clearTimeout(h); }, [load]);
  useEffect(() => { loadMeta(); }, [loadMeta]);
  useEffect(() => { setPage(1); }, [f, act]);
  const P = meta?.professions || {}; const s = meta?.stats;
  const setFilter = (k, v) => setF(x => ({ ...x, [k]: x[k] === v ? '' : v }));

  const byAct = useMemo(() => (rows || []).filter(r => (act === 'aktif' ? r.is_active : act === 'nonaktif' ? !r.is_active : true)), [rows, act]);
  const filtered = useMemo(() => byAct.filter(r => !f.profession || r.profession === f.profession), [byAct, f.profession]);
  const counts = useMemo(() => { const c = {}; byAct.forEach(r => { c[r.profession] = (c[r.profession] || 0) + 1; }); return c; }, [byAct]);
  const pages = Math.max(1, Math.ceil(filtered.length / PER));
  const shown = filtered.slice((page - 1) * PER, page * PER);
  const filters = [f.profession && [`Profesi: ${P[f.profession] || f.profession}`, 'profession'], f.ihs && [IHS[f.ihs]?.[0], 'ihs'], f.sip && [{ expired: 'SIP kedaluwarsa', 90: 'SIP ≤ 90 hari', none: 'Belum ada SIP' }[f.sip], 'sip']].filter(Boolean);

  const refresh = () => { load(); loadMeta(); };
  const save = async () => { setBusy(true); try { const { _tab, ...b } = ed; await api('/api/mdi/practitioners', 'POST', b); toast('Tersimpan', ed.name); setEd(null); refresh(); } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); } finally { setBusy(false); } };
  const lookup = async ids => { setBusy(true); try { const r = await api('/api/mdi/practitioners', 'POST', { action: 'ihs_lookup', ids }); toast('Pencarian IHS selesai', `${r.found} ditemukan, ${r.not_found} tidak ditemukan, ${r.no_nik} tanpa NIK, ${r.error} gagal`); setSel([]); setEd(null); refresh(); } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); } };
  const manual = async v => { setBusy(true); try { await api('/api/mdi/practitioners', 'POST', { action: 'ihs_manual', id: ed.id, ihs: v }); toast('Nomor IHS disimpan'); setEd(null); refresh(); } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); } };
  const open = r => setEd({ ...r, birth_date: r.birth_date?.slice(0, 10), str_valid_until: r.str_valid_until?.slice(0, 10), sip_valid_until: r.sip_valid_until?.slice(0, 10) });
  const pageIds = shown.map(r => r.id); const allOnPage = pageIds.length > 0 && pageIds.every(id => sel.includes(id));

  return (
    <div className="um pr">
      <header className="um-head">
        <div><h2>Tenaga Kesehatan</h2>
          <p className="muted small">Data nakes untuk SATUSEHAT. <b>Nomor IHS praktisi dicari dengan NIK</b> (tidak dibuat lokal; nakes harus terdaftar di SISDMK/SATUSEHAT). NIK disimpan terenkripsi dan hanya ditampilkan tersamar. Nomor IHS DPJP dipakai otomatis saat Encounter dikirim. STR berlaku seumur hidup dan SIP 5 tahun (UU 17/2023).</p></div>
        <div className="row"><Integ s={meta?.status} />{canWrite && <button className="btn primary" onClick={() => setEd({ profession: 'dokter', is_active: true, str_lifetime: true })}><Plus size={16} /> Tambah Nakes</button>}</div>
      </header>

      <section className="um-kpi" aria-label="Ringkasan nakes">
        {[[null, Users, 'Nakes aktif', s?.total, `${nf(Object.keys(counts).length)} profesi`, 'all'],
          [['ihs', 'found'], BadgeCheck, 'IHS terverifikasi', s?.ihs, s?.total ? `${Math.round((s.ihs / s.total) * 100)}% dari nakes aktif` : '', 'ok'],
          [['ihs', 'no_nik'], Fingerprint, 'Tanpa NIK', s?.no_nik, 'IHS belum bisa dicari', 'warn'],
          [['sip', 'expired'], ShieldAlert, 'SIP kedaluwarsa', s?.sip_expired, 'perlu perpanjangan', 'bad'],
          [['sip', '90'], CalendarClock, 'SIP ≤ 90 hari', s?.sip_90, 'segera diperpanjang', 'gray']].map(([fk, I, l, v, sub, tone], i) => {
          const on = fk ? f[fk[0]] === fk[1] : !f.ihs && !f.sip;
          return <button key={l} type="button" className={`um-k t-${tone}${on ? ' on' : ''}`} style={{ '--i': i }} aria-pressed={on}
            onClick={() => (fk ? setFilter(fk[0], fk[1]) : setF(x => ({ ...x, ihs: '', sip: '' })))}>
            <span className="um-k-ico"><I size={18} aria-hidden="true" /></span><b>{s ? nf(v) : '…'}</b><span>{l}</span><small>{sub}</small></button>;
        })}
      </section>

      <div className="um-tools">
        <div className="field kp-search"><Search size={18} aria-hidden="true" /><input placeholder="Cari nama, NIP, STR, SIP, Nomor IHS, atau NIK lengkap…" value={f.q} onChange={e => setF(x => ({ ...x, q: e.target.value }))} aria-label="Cari tenaga kesehatan" /></div>
        <div className="pr-chips" role="tablist" aria-label="Profesi">
          <button role="tab" aria-selected={!f.profession} className={!f.profession ? 'on' : ''} onClick={() => setF(x => ({ ...x, profession: '' }))}>Semua <em>{nf(Object.values(counts).reduce((a, b) => a + b, 0))}</em></button>
          {Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => <button key={k} role="tab" aria-selected={f.profession === k} className={f.profession === k ? 'on' : ''} style={{ '--h': hue(k) }} onClick={() => setFilter('profession', k)}><i />{P[k] || k} <em>{nf(n)}</em></button>)}
        </div>
        <div className="um-filters">
          <div className="seg" role="tablist" aria-label="Status">{[['aktif', 'Aktif'], ['nonaktif', 'Nonaktif'], ['', 'Semua']].map(([k, l]) => <button key={k} role="tab" aria-selected={act === k} className={act === k ? 'on' : ''} onClick={() => setAct(k)}>{l}</button>)}</div>
          <div className="um-sel">
            <select value={f.ihs} onChange={e => setF(x => ({ ...x, ihs: e.target.value }))} aria-label="Status IHS"><option value="">Status IHS: semua</option>{Object.entries(IHS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select>
            <select value={f.sip} onChange={e => setF(x => ({ ...x, sip: e.target.value }))} aria-label="Status SIP"><option value="">SIP: semua</option><option value="expired">Kedaluwarsa</option><option value="90">≤ 90 hari</option><option value="none">Belum ada SIP</option></select>
          </div>
        </div>
        {filters.length > 0 && <div className="pr-active">{filters.map(([l, k]) => <button key={k} className="pr-tag" onClick={() => setF(x => ({ ...x, [k]: '' }))}>{l} <X size={12} /></button>)}<button className="link" onClick={() => setF(x => ({ ...x, profession: '', ihs: '', sip: '' }))}>Hapus filter</button></div>}
      </div>

      <section className="um-list card" aria-live="polite">
        <div className="pr-row um-th" aria-hidden="true">{canWrite && <span className="pr-ck"><input type="checkbox" checked={allOnPage} onChange={e => setSel(x => (e.target.checked ? [...new Set([...x, ...pageIds])].slice(0, 50) : x.filter(id => !pageIds.includes(id))))} aria-label="Pilih semua di halaman ini" /></span>}<span>Tenaga kesehatan</span><span>Legalitas (STR / SIP)</span><span>SATUSEHAT</span><span>Unit kerja</span><span /></div>
        {rows === null && [0, 1, 2, 3].map(i => <div key={i} className="pr-row pr-skel" />)}
        {rows && !filtered.length && <div className="um-empty"><UserRound size={30} aria-hidden="true" /><b>Tidak ada tenaga kesehatan</b><span className="muted small">Ubah kata kunci atau filter.</span></div>}
        {shown.map((r, i) => {
          const [sk, sl] = sipState(r); const [il, it] = IHS[r.ihs_status] || IHS.pending;
          return (
            <article key={r.id} className={`pr-row${r.is_active ? '' : ' off'}${sel.includes(r.id) ? ' sel' : ''}`} style={{ '--i': Math.min(i, 12) }}>
              {canWrite && <span className="pr-ck"><input type="checkbox" checked={sel.includes(r.id)} onChange={e => setSel(x => (e.target.checked ? [...x, r.id].slice(0, 50) : x.filter(y => y !== r.id)))} aria-label={`Pilih ${r.name}`} /></span>}
              <button type="button" className="pr-who" onClick={() => open(r)} disabled={!canWrite} title={canWrite ? 'Lihat / ubah data' : undefined}>
                <span className="pr-av" style={{ '--h': hue(r.profession) }}>{initials(r.name)}</span>
                <span className="pr-id"><b>{r.name}</b>
                  <small><span className="pr-prof" style={{ '--h': hue(r.profession) }}>{P[r.profession] || r.profession}</span>{r.specialty && <span className="muted">{r.specialty}</span>}{!r.is_active && <span className="um-pill p-nonaktif">Nonaktif</span>}</small>
                  <small className="muted">{r.nip ? <>NIP <span className="mono">{r.nip}</span></> : r.username || 'Belum terhubung akun'}{r.nik_masked ? <> · <IdCard size={11} /> {r.nik_masked}</> : <> · <span className="pr-warn">NIK belum diisi</span></>}</small></span>
              </button>
              <div className="pr-leg">
                <span className={`pr-doc ${r.str_number ? 'ok' : 'none'}`}><FileBadge size={13} /><span><b>STR</b> {r.str_number || 'belum diisi'}{r.str_number && <small>{r.str_lifetime ? 'Seumur hidup' : `s.d. ${fmtDate(r.str_valid_until)}`}</small>}</span></span>
                <span className={`pr-doc ${sk}`}><CalendarClock size={13} /><span><b>SIP</b> {r.sip_number || 'belum diisi'}{r.sip_number && <small>{sl}</small>}</span></span>
              </div>
              <div className="pr-ihs"><span className={`pr-pill t-${it}`} title={r.ihs_message || ''}>{il}</span>{r.ihs_number && <code>{r.ihs_number}</code>}</div>
              <div className="pr-org">{r.organization_name ? <><Building2 size={13} /> {r.organization_name}</> : <span className="muted small">Belum ada unit</span>}</div>
              <div className="um-act">{canWrite && <button className="icon-btn" onClick={() => open(r)} aria-label={`Ubah ${r.name}`} title="Ubah data"><Pencil size={16} /></button>}</div>
            </article>);
        })}
      </section>
      {rows && filtered.length > PER && <nav className="kp-pager" aria-label="Halaman">
        <span className="muted small">{nf((page - 1) * PER + 1)}–{nf(Math.min(page * PER, filtered.length))} dari {nf(filtered.length)} nakes</span>
        <div className="row" style={{ gap: 6 }}>
          <button className="icon-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Sebelumnya"><ChevronLeft size={16} /></button>
          <b className="small">{page} / {pages}</b>
          <button className="icon-btn" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Berikutnya"><ChevronRight size={16} /></button></div></nav>}
      {rows?.length >= 2000 && <p className="muted small">Menampilkan 2.000 data pertama — persempit dengan pencarian atau filter.</p>}

      {canWrite && sel.length > 0 && <div className="ax-save"><span><b>{sel.length}</b> nakes dipilih {sel.length >= 50 && <small className="muted">(maks. 50 per pencarian)</small>}</span>
        <div className="row"><button className="btn" onClick={() => setSel([])}>Batal</button><button className="btn primary" disabled={busy} onClick={() => lookup(sel)}><CloudDownload size={15} /> {busy ? 'Mencari…' : 'Cari Nomor IHS'}</button></div></div>}

      {ed && <PractitionerForm ed={ed} setEd={setEd} P={P} orgs={meta?.orgs || []} busy={busy} onSave={save} onLookup={() => lookup([ed.id])} onManual={manual} />}
    </div>
  );
}

function PractitionerForm({ ed, setEd, P, orgs, busy, onSave, onLookup, onManual }) {
  const [tab, setTab] = useState('id');
  const [ihs, setIhs] = useState('');
  const set = k => e => setEd(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const F = (k, l, p = {}) => <label>{l}<input value={ed[k] ?? ''} onChange={set(k)} {...p} /></label>;
  const [il, it] = IHS[ed.ihs_status] || IHS.pending;
  const TABS = [['id', 'Identitas', UserRound], ['leg', 'Legalitas', FileBadge], ...(ed.id ? [['ss', 'SATUSEHAT', CloudDownload]] : [])];
  return (
    <Modal wide title={ed.id ? ed.name : 'Tenaga kesehatan baru'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" disabled={busy || !ed.name?.trim()} onClick={onSave}>Simpan</button></>}>
      {ed.id && <div className="pr-fhead"><span className="pr-av lg" style={{ '--h': hue(ed.profession) }}>{initials(ed.name)}</span>
        <div><b>{P[ed.profession] || ed.profession}</b>{ed.specialty && <span className="muted"> · {ed.specialty}</span>}<div className="pr-fh-pills"><span className={`pr-pill t-${it}`}>{il}</span>{!ed.is_active && <span className="um-pill p-nonaktif">Nonaktif</span>}</div></div></div>}
      <div className="seg pr-ftabs" role="tablist">{TABS.map(([k, l, I]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><I size={14} /> {l}</button>)}</div>

      {tab === 'id' && <div className="form-grid g3 pr-form">
        <label className="span2">Nama lengkap dengan gelar<input value={ed.name ?? ''} onChange={set('name')} placeholder="mis. dr. Nama Lengkap, Sp.PD" /></label>
        <label>Profesi<select value={ed.profession} onChange={set('profession')}>{Object.entries(P).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        {F('specialty', 'Spesialisasi / kompetensi', { placeholder: 'opsional' })}
        <label>Jenis kelamin<select value={ed.gender || ''} onChange={set('gender')}><option value="">—</option><option value="L">Laki-laki</option><option value="P">Perempuan</option></select></label>
        {F('birth_date', 'Tanggal lahir', { type: 'date' })}
        <label className="span2">NIK {ed.nik_masked && <small className="muted">(tersimpan: {ed.nik_masked})</small>}<input value={ed.nik ?? ''} onChange={e => setEd(x => ({ ...x, nik: e.target.value.replace(/\D/g, '') }))} inputMode="numeric" maxLength={16} placeholder={ed.nik_masked ? 'Isi hanya untuk mengganti NIK' : '16 digit sesuai KTP'} autoComplete="off" />
          <small className="muted">{ed.nik ? `${ed.nik.length}/16 digit` : 'NIK dienkripsi; dipakai untuk mencari Nomor IHS.'}</small></label>
        <label>Unit kerja<select value={ed.organization_id || ''} onChange={set('organization_id')}><option value="">—</option>{orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
        <label className="pr-switch span3"><input type="checkbox" checked={ed.is_active !== false} onChange={set('is_active')} /><span><b>Aktif</b><small>Nakes nonaktif tidak muncul sebagai pilihan DPJP/PPA.</small></span></label>
      </div>}

      {tab === 'leg' && <div className="form-grid pr-form">
        {F('str_number', 'Nomor STR', { placeholder: 'Surat Tanda Registrasi' })}
        <label>Masa berlaku STR<select value={ed.str_lifetime === false ? 'date' : 'life'} onChange={e => setEd(x => ({ ...x, str_lifetime: e.target.value === 'life' }))}><option value="life">Seumur hidup (UU 17/2023)</option><option value="date">Bertanggal</option></select></label>
        {ed.str_lifetime === false && F('str_valid_until', 'STR berlaku s.d.', { type: 'date' })}
        {F('sip_number', 'Nomor SIP', { placeholder: 'Surat Izin Praktik' })}
        <label>SIP berlaku s.d.<span className="pr-inline"><input type="date" value={ed.sip_valid_until ?? ''} onChange={set('sip_valid_until')} /><button type="button" className="btn sm" onClick={() => setEd(x => ({ ...x, sip_valid_until: plus5() }))}>+5 tahun</button></span>
          <small className="muted">SIP berlaku 5 tahun dan wajib diisi bila Nomor SIP ada.</small></label>
      </div>}

      {tab === 'ss' && <div className="pr-ss">
        <div className={`pr-ss-card t-${it}`}><BriefcaseMedical size={20} /><div><b>{il}</b>{ed.ihs_number ? <code>{ed.ihs_number}</code> : <small className="muted">Nomor IHS belum tersimpan.</small>}
          {ed.ihs_checked_at && <small className="muted">Dicek {fmtTime(ed.ihs_checked_at)}</small>}</div></div>
        {ed.ihs_message && <p className="nc-callout warn small"><AlertTriangle size={15} /><span>{ed.ihs_message}</span></p>}
        <button className="btn" disabled={busy} onClick={onLookup}><CloudDownload size={15} /> Cari Nomor IHS dengan NIK</button>
        <label>Isi Nomor IHS manual<span className="pr-inline"><input value={ihs} onChange={e => setIhs(e.target.value.trim())} placeholder="dari portal SATUSEHAT" /><button type="button" className="btn sm" disabled={busy || !ihs} onClick={() => onManual(ihs)}>Simpan IHS</button></span></label>
      </div>}
    </Modal>);
}
