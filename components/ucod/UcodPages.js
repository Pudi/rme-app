'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, BadgeCheck, ChevronRight, FlaskConical, Play, Plus, RefreshCw, ScrollText, Search, Settings2, ShieldAlert, Skull, Trash2 } from 'lucide-react';
import { api } from '@/lib/client';
import { PREG, MANNER } from '@/lib/ucod-engine';
import { RULE_KINDS } from '@/lib/ucod-rules';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { fmtDT } from '../icu/common';
import CertEditor from './CertEditor';
import { CERT_STATUS, CondList, EnginePanel, StatusChip, ageText, emptyContent } from './common';

const norm = v => String(v ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const FILTERS = [['', 'Semua', 'total'], ['belum', 'Belum disusun', 'belum'], ['draf', 'Draf', 'draf'], ['terbit', 'Diterbitkan', 'terbit'], ['review', 'Perlu tinjauan koder', 'review'], ['final', 'Final', 'final']];

function Hero({ title, sub, children }) {
  return <section className="kt-hero"><div className="kt-hero-t"><Skull size={22} aria-hidden="true" /><div><h1>{title}</h1><p>{sub}</p></div></div>{children}</section>;
}

/* Halaman utama: Daftar kematian · Antrean koder · Aturan engine · Simulator */
export function KematianPage({ tab: tab0 = 'daftar' }) {
  const coder = useCan('svc.kematian.daftar.coder').read, rules = useCan('svc.kematian.daftar.rules').read;
  const [tab, setTab] = useState(tab0);
  const tabs = [['daftar', 'Daftar', true], ['koder', 'Antrean koder', coder], ['simulator', 'Simulator', true], ['aturan', 'Aturan engine', rules]].filter(x => x[2]);
  useEffect(() => { if (!tabs.some(x => x[0] === tab)) setTab('daftar'); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = k => { setTab(k); try { history.replaceState(null, '', k === 'daftar' ? '/kematian' : `/kematian?tab=${k}`); } catch { /* abaikan */ } };
  return (
    <div className="kt-page">
      <Hero title="Sertifikat Kematian" sub="Sertifikat medis penyebab kematian dan pengodean otomatis penyebab dasar (UCoD) berbasis aturan ICD-10 WHO Vol. 2">
        <div className="kt-tabs seg" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => go(k)}>{l}</button>)}</div>
      </Hero>
      {tab === 'daftar' && <CaseList />}
      {tab === 'koder' && <CaseList preset="review" coder />}
      {tab === 'simulator' && <Simulator />}
      {tab === 'aturan' && <Rules />}
    </div>
  );
}

function CaseList({ preset = '', coder = false }) {
  const toast = useToast();
  const [f, setF] = useState(preset), [s, setS] = useState(''), [page, setPage] = useState(1);
  const [d, setD] = useState(null);
  const load = useCallback(() => api(`/api/ucod/cases?f=${f}&s=${encodeURIComponent(s)}&page=${page}`, 'GET', undefined, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [f, s, page, toast]);
  useEffect(() => { const t = setTimeout(load, s ? 250 : 0); return () => clearTimeout(t); }, [load, s]);
  useEffect(() => { setPage(1); }, [f, s]);
  return (
    <div className="kt-list">
      <div className="kt-kpi">{FILTERS.map(([k, l, key]) => <button key={k} className={`kt-k${f === k ? ' on' : ''}${k === 'review' && d?.kpi.review ? ' warn' : ''}`} onClick={() => setF(k)}><b>{d ? d.kpi[key] : '…'}</b><span>{l}</span></button>)}</div>
      <div className="kt-tools"><span className="field kp-search"><Search size={16} aria-hidden="true" /><input type="search" value={s} onChange={e => setS(e.target.value)} placeholder="Cari nama, No. RM, nomor sertifikat, atau kode" aria-label="Cari" /></span>
        <button className="btn" onClick={load} aria-label="Muat ulang"><RefreshCw size={15} /></button></div>
      {d && !d.rows.length && <p className="card kt-empty">{coder ? 'Tidak ada sertifikat yang menunggu tinjauan koder.' : 'Tidak ada data kematian untuk filter ini. Kematian tercatat otomatis saat dokter menetapkan status pasien “Meninggal”.'}</p>}
      <div className="kt-rows">
        {d?.rows.map(r => (
          <Link key={r.patient_id} href={`/kematian/${r.encounter_id}`} className="card kt-row">
            <div className="kt-row-m"><b>{r.full_name}</b><small>RM {r.mrn || '—'} · {r.gender_code === 'female' ? 'P' : r.gender_code === 'male' ? 'L' : '—'} · {ageText(r.birth_date && r.death_at ? Math.round((new Date(r.death_at) - new Date(r.birth_date)) / 864e5) : null)} · {r.encounter_class === 'EMER' ? 'IGD' : r.encounter_number}</small>
              <small>Meninggal {fmtDT(r.death_at)}{r.deceased_cause ? ` · ${r.deceased_cause}` : ''}</small></div>
            <div className="kt-row-s">
              {r.cert_id ? <><span className={`badge ${CERT_STATUS[r.cert_status][0]}`}>{CERT_STATUS[r.cert_status][1]}</span>{r.certificate_no && <small className="kt-no">{r.certificate_no}</small>}</> : <span className="badge warn">Belum disusun</span>}
              {r.cert_status === 'issued' && r.ucod_code && <><b className="kt-ucode sm">{r.ucod_code}</b><StatusChip s={r.ucod_status} /></>}
            </div>
            <ChevronRight size={18} aria-hidden="true" className="kt-go" />
          </Link>
        ))}
      </div>
      {d?.pages > 1 && <div className="kp-pager"><button className="btn sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Sebelumnya</button><span>Hal. {d.page} / {d.pages}</span><button className="btn sm" disabled={page >= d.pages} onClick={() => setPage(p => p + 1)}>Berikutnya</button></div>}
    </div>
  );
}

/* Satu kematian: halaman penuh (deep link dari daftar) */
export function CaseView({ encounterId }) {
  const router = useRouter();
  return (
    <div className="kt-page">
      <button className="btn kt-back" onClick={() => (window.history.length > 1 ? router.back() : router.push('/kematian'))}><ArrowLeft size={15} aria-hidden="true" /> Daftar kematian</button>
      <CertEditor encounterId={encounterId} />
    </div>
  );
}

/* ---------- Simulator: uji engine tanpa pasien ---------- */
const L = (...c) => ({ conditions: c.map(code => ({ code, text: '', interval_value: '', interval_unit: 'hari', late_effect: false })) });
const EX = {
  'Hipertensi + gagal jantung': { part1: [L('I50.9'), L('I10')] },
  'DM + penyakit ginjal kronik': { part1: [L('N18.9'), L('E11.9')] },
  'HIV + TB paru': { part1: [L('A16.2'), L('B24')] },
  'Pneumonia + senilitas': { part1: [L('J18.9'), L('R54')] },
  'Stroke, hipertensi di Bagian II': { part1: [L('I64')], part2: [{ code: 'I10', text: '', late_effect: false }] },
  'Kecelakaan lalu lintas': { part1: [L('S06.9'), L('V89.2')], external: { code: 'V89.2', text: '', manner: 'accident', place: '' } },
  'Urutan tidak masuk akal': { part1: [L('Q21.0'), L('J18.9')] },
};
function Simulator() {
  const toast = useToast();
  const [c, setC] = useState({ ...emptyContent(), ...EX['Hipertensi + gagal jantung'], part1: [L('I50.9'), L('I10'), L(), L()], external: { code: '', text: '', manner: 'natural', place: '' } });
  const [sex, setSex] = useState('male'), [age, setAge] = useState('60'), [preg, setPreg] = useState('');
  const [r, setR] = useState(null), [busy, setBusy] = useState(false);
  const setLine = (i, conditions) => setC(v => ({ ...v, part1: v.part1.map((l, j) => (j === i ? { conditions } : l)) }));
  const run = useCallback(() => { setBusy(true); return api('/api/ucod/engine', 'POST', { sex, age_days: age === '' ? null : Math.round(Number(age) * 365.25), content: { ...c, pregnancy: preg || null } }, { background: true }).then(setR).catch(e => toast('Gagal', e.message, 'danger')).finally(() => setBusy(false)); }, [c, sex, age, preg, toast]);
  useEffect(() => { const t = setTimeout(run, 400); return () => clearTimeout(t); }, [run]);
  const load = k => { const e = EX[k]; setC({ ...emptyContent(), ...e, part1: [0, 1, 2, 3].map(i => e.part1[i] || L()), external: e.external || { code: '', text: '', manner: 'natural', place: '' } }); };
  return (
    <div className="kt-grid">
      <div className="kt-main">
        <section className="card kt-sec">
          <h3><FlaskConical size={16} aria-hidden="true" /> Simulator engine UCoD</h3>
          <p className="kt-dim">Uji bagaimana engine memilih penyebab dasar tanpa data pasien. Tidak ada yang disimpan. Berguna untuk melatih koder dan memeriksa dampak perubahan aturan.</p>
          <div className="kt-row2">
            <label>Contoh kasus<select value="" onChange={e => e.target.value && load(e.target.value)}><option value="">— pilih contoh —</option>{Object.keys(EX).map(k => <option key={k}>{k}</option>)}</select></label>
            <label>Jenis kelamin<select value={sex} onChange={e => setSex(e.target.value)}><option value="male">Laki-laki</option><option value="female">Perempuan</option></select></label>
            <label>Umur (tahun)<input inputMode="decimal" value={age} onChange={e => setAge(e.target.value.replace(/[^0-9.]/g, '').slice(0, 5))} /></label>
            {sex === 'female' && <label>Status kehamilan<select value={preg} onChange={e => setPreg(e.target.value)}><option value="">— tidak diisi —</option>{Object.entries(PREG).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
            <label>Cara kematian<select value={c.external.manner || ''} onChange={e => setC(v => ({ ...v, external: { ...v.external, manner: e.target.value || null } }))}>{Object.entries(MANNER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
        </section>
        <section className="card kt-sec">
          <h3>Bagian I</h3>
          {c.part1.map((l, i) => <div key={i} className="kt-line"><div className="kt-line-h"><b>{'abcd'[i]}</b><span>{i === 0 ? 'Penyebab langsung' : 'Akibat dari'}</span></div>
            <div className="kt-line-b"><CondList value={l.conditions} onChange={v => setLine(i, v)} withInterval names={r?.names || {}} placeholder="Cari kode ICD-10…" /></div></div>)}
        </section>
        <section className="card kt-sec"><h3>Bagian II</h3><CondList value={c.part2} onChange={v => setC(x => ({ ...x, part2: v }))} max={6} names={r?.names || {}} placeholder="Cari kondisi lain…" />
          <label className="kt-lbl">Kode penyebab eksternal (opsional, V01–Y98)<input value={c.external.code} maxLength={8} onChange={e => setC(v => ({ ...v, external: { ...v.external, code: e.target.value.toUpperCase() } }))} placeholder="mis. V89.2" /></label></section>
      </div>
      <aside className="kt-side"><EnginePanel result={r?.result} names={r?.names} rules={r?.rules} busy={busy} /></aside>
    </div>
  );
}

/* ---------- Master aturan ---------- */
const pat = a => (a || []).join(', ');
function summary(r) {
  const d = r.data;
  switch (r.kind) {
    case 'causal': return <><b>{pat(d.cause)}</b> → <b>{pat(d.effect)}</b> <span className={`badge ${d.verdict === 'yes' ? 'ok' : 'bad'}`}>{d.verdict === 'yes' ? 'diterima' : 'ditolak'}</span></>;
    case 'linkage': return <><b>{pat(d.base)}</b> + {d.all ? d.all.map(g => pat(g)).join(' dan ') : `${d.links.length} keterkaitan`} → <b>{d.result || (d.links ? d.links.map(l => l.result).join(', ') : '')}</b></>;
    case 'specific': return <><b>{pat(d.general)}</b> → <b>{pat(d.specific)}</b></>;
    case 'early_late': return <><b>{pat(d.early)}</b> → <b>{pat(d.late)}</b></>;
    case 'sequela': return <><b>{pat(d.from)}</b> → <b>{d.to.map(x => x[1]).join(', ')}</b>{d.minIntervalDays ? ` (≥ ${d.minIntervalDays} hari)` : ' (bila dinyatakan sekuele)'}</>;
    default: return <b>{pat(d.codes)}</b>;
  }
}
const TEMPLATE = { causal: { cause: ['K29'], effect: ['J18'], verdict: 'yes' }, specific: { general: ['I64'], specific: ['I60-I63'] }, early_late: { early: ['I00-I02'], late: ['I05-I09'] },
  sequela: { from: ['I60-I64'], minIntervalDays: 365, to: [['*', 'I69.4']] }, linkage: { order: 50, base: ['I10'], all: [['I50']], result: 'I11.0' }, trivial: { codes: ['L84'] }, illdefined: { codes: ['R54'] }, mode: { codes: ['I46'] }, unlikely: { codes: ['Z51'] } };

function Rules() {
  const toast = useToast();
  const write = useCan('svc.kematian.daftar.rules').write;
  const [d, setD] = useState(null), [kind, setKind] = useState(''), [s, setS] = useState(''), [edit, setEdit] = useState(null);
  const load = useCallback(() => api('/api/ucod/rules').then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  const rows = useMemo(() => (d?.rows || []).filter(r => (!kind || r.kind === kind) && (!s || norm(`${r.key} ${r.note} ${JSON.stringify(r.data)}`).includes(norm(s)))), [d, kind, s]);
  const act = async (fn, ok) => { try { setD(await fn()); if (ok) toast(ok, '', 'ok'); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return (
    <div className="kt-rules">
      <div className="nc-callout warn"><ShieldAlert size={16} aria-hidden="true" /><span><b>Tabel aturan masih benih kerja.</b> Aturan seleksi & modifikasi mengikuti ICD-10 WHO Vol. 2, tetapi tabel “apakah A dapat menjadi sebab B” belum divalidasi koder/komite rekam medis dan jauh lebih kecil daripada tabel resmi WHO (Iris/MUSE). Pasangan yang tidak ada di tabel diperlakukan <i>tidak diketahui</i> → hasil masuk antrean koder. Tambahkan atau nonaktifkan aturan sesuai hasil validasi.</span></div>
      <div className="kt-tools"><span className="kt-meta">{d ? `${d.enabled} aktif dari ${d.total} aturan · versi tabel ${d.hash?.slice(0, 8)}` : 'Memuat…'}</span>
        {write && <button className="btn primary" onClick={() => setEdit({ kind: 'causal', data: TEMPLATE.causal, note: '' })}><Plus size={15} aria-hidden="true" /> Tambah aturan</button>}</div>
      <div className="kt-tools"><select value={kind} onChange={e => setKind(e.target.value)} aria-label="Jenis aturan"><option value="">Semua jenis</option>{Object.entries(RULE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <span className="field kp-search"><Search size={16} aria-hidden="true" /><input type="search" value={s} onChange={e => setS(e.target.value)} placeholder="Cari kode atau catatan" aria-label="Cari aturan" /></span></div>
      <div className="kt-rows">{rows.map(r => (
        <div key={r.key} className={`card kt-rule${r.enabled ? '' : ' off'}`}>
          <div className="kt-rule-h"><span className="badge gray">{RULE_KINDS[r.kind]}</span>{!r.builtin && <span className="badge warn">buatan admin</span>}{!r.enabled && <span className="badge bad">nonaktif</span>}</div>
          <p className="kt-rule-s">{summary(r)}</p>
          {r.note && <small className="kt-dim">{r.note}</small>}
          <small className="kt-dim kt-src">{r.source}</small>
          {write && <div className="kt-btns">
            <button className="btn sm" onClick={() => act(() => api(`/api/ucod/rules/${encodeURIComponent(r.key)}`, 'PATCH', { enabled: !r.enabled }), r.enabled ? 'Aturan dinonaktifkan' : 'Aturan diaktifkan')}>{r.enabled ? 'Nonaktifkan' : 'Aktifkan'}</button>
            <button className="btn sm" onClick={() => setEdit(r)}>Ubah</button>
            {!r.builtin && <button className="btn sm danger" onClick={() => window.confirm('Hapus aturan ini?') && act(() => api(`/api/ucod/rules/${encodeURIComponent(r.key)}`, 'DELETE'), 'Aturan dihapus')} aria-label="Hapus aturan"><Trash2 size={14} /></button>}
          </div>}
        </div>))}</div>
      {edit && <RuleModal rule={edit} onClose={() => setEdit(null)} onSaved={r => { setD(r); setEdit(null); }} />}
    </div>
  );
}

function RuleModal({ rule, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !rule.key;
  const [kind, setKind] = useState(rule.kind);
  const [text, setText] = useState(JSON.stringify(rule.data, null, 1));
  const [note, setNote] = useState(rule.note || '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    let data; try { data = JSON.parse(text); } catch { toast('JSON tidak valid', 'Periksa tanda kutip dan koma.', 'danger'); return; }
    setBusy(true);
    try { onSaved(isNew ? await api('/api/ucod/rules', 'POST', { kind, data, note }) : await api(`/api/ucod/rules/${encodeURIComponent(rule.key)}`, 'PATCH', { data, note })); toast('Aturan disimpan', 'Berlaku untuk perhitungan berikutnya.', 'ok'); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  };
  return (
    <Modal title={isNew ? 'Tambah aturan engine' : 'Ubah aturan'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}>Simpan</button></>}>
      {isNew && <label className="kt-lbl">Jenis<select value={kind} onChange={e => { setKind(e.target.value); setText(JSON.stringify(TEMPLATE[e.target.value], null, 1)); }}>{Object.entries(RULE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
      <label className="kt-lbl">Isi aturan (JSON)<textarea className="kt-json" rows={10} value={text} onChange={e => setText(e.target.value)} spellCheck={false} /></label>
      <p className="kt-dim">Pola kode: <code>I10</code> (awalan), <code>I20-I25</code> (rentang), <code>*</code> (semua), <code>@INFEKSI</code> (grup), <code>!I46</code> (kecuali). Aturan buatan admin mengalahkan aturan bawaan. Untuk “sebab-akibat”: <code>verdict</code> = <code>yes</code> (diterima) atau <code>no</code> (ditolak).</p>
      <label className="kt-lbl">Catatan / sumber<input value={note} maxLength={300} onChange={e => setNote(e.target.value)} placeholder="Dasar aturan, mis. hasil validasi koder tanggal …" /></label>
    </Modal>
  );
}
