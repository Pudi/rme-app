'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, CheckCircle2, Copy, FlaskConical, HeartPulse, KeyRound, ListChecks, Plug, PlugZap, Plus, RefreshCw, ScanLine, Search, Trash2, Unplug, Wand2, XCircle } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal } from '../ui';
import { locParts } from '../cws/UnitLocation';
import { LINK, DOMAINS, PROTOCOLS, TRANSPORTS, DOMAIN_PROTOCOLS, VITAL_TARGETS, presetMapping } from '@/lib/mdc-parse';

/* Konektivitas Alat (MDC v0.90.0) — tab di Master Alat Kesehatan.
   Setiap UNIT alat (aset) dapat dihubungkan: fungsi (TTV/Lab/Radiologi/EKG) → protokol → pemetaan kode → token gateway.
   Status koneksi dihitung dari detak (heartbeat) gateway: Terhubung ≤ 2 mnt, Tidak aktif sesaat ≤ 30 mnt, Terputus > 30 mnt. */
export const DOMAIN_ICON = { VITAL: HeartPulse, LAB: FlaskConical, RAD: ScanLine, EKG: Activity };
export const ago = t => { if (!t) return 'belum pernah'; const m = Math.round((Date.now() - new Date(t).getTime()) / 60000); return m < 1 ? 'baru saja' : m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.round(m / 60)} jam lalu` : `${Math.round(m / 1440)} hari lalu`; };
export function LinkPill({ link }) { const [l, tone] = LINK[link] || LINK.none; return <span className={`dvc-pill dvc-${tone}`}><i aria-hidden="true" />{l}</span>; }
export const MSG = { applied: ['Tersimpan', 'ok'], review: ['Perlu ditinjau', 'warn'], rejected: ['Ditolak', 'muted'], error: ['Gagal dibaca', 'bad'], received: ['Diproses', 'muted'] };

export default function DeviceConnect({ canWrite, toast }) {
  const [f, setF] = useState({ q: '', domain: '', link: '' });
  const [data, setData] = useState(null); const [ed, setEd] = useState(null); const [inbox, setInbox] = useState(false);
  const load = useCallback(bg => api(`/api/mdc?${new URLSearchParams(f)}`, 'GET', undefined, { background: !!bg }).then(setData).catch(e => toast('Gagal', e.message, 'danger')), [f, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => { const t = setInterval(() => !document.hidden && load(true), 20000); return () => clearInterval(t); }, [load]);
  const s = data?.stats;
  return <div className="dvc">
    <div className="dvc-intro">
      <PlugZap size={20} aria-hidden="true" />
      <p>Hubungkan unit alat ke rekam medis. Setelah terhubung, petugas cukup <b>memilih alat di EHR pasien</b> dan hasil alat masuk otomatis ke <b>TTV & EWS</b>, <b>hasil laboratorium/EKG</b>, atau <b>studi citra radiologi</b>. Alat berkomunikasi lewat gateway RS dengan standar <b>HL7 v2</b>, <b>ASTM</b>, <b>FHIR</b>, atau <b>DICOM</b>.</p>
    </div>
    <div className="wl-stats dvc-stats">
      <button type="button" className={`wl-stat st-done${f.link === 'online' ? ' on' : ''}`} onClick={() => setF(x => ({ ...x, link: x.link === 'online' ? '' : 'online' }))}><span>Terhubung</span><b>{s?.online ?? '–'}</b></button>
      <button type="button" className={`wl-stat st-serve${f.link === 'simulator' ? ' on' : ''}`} onClick={() => setF(x => ({ ...x, link: x.link === 'simulator' ? '' : 'simulator' }))}><span>Simulator</span><b>{s?.simulator ?? '–'}</b></button>
      <button type="button" className={`wl-stat st-cancel${f.link === 'offline' ? ' on' : ''}`} onClick={() => setF(x => ({ ...x, link: x.link === 'offline' ? '' : 'offline' }))}><span>Terputus</span><b>{s ? s.offline + s.idle : '–'}</b></button>
      <button type="button" className={`wl-stat st-wait${f.link === 'never' ? ' on' : ''}`} onClick={() => setF(x => ({ ...x, link: x.link === 'never' ? '' : 'never' }))}><span>Belum terhubung</span><b>{s ? `${s.never}` : '–'}</b></button>
      <button type="button" className="wl-stat st-mon" onClick={() => setInbox(true)}><span>Perlu ditinjau (7 hr)</span><b>{s?.review ?? '–'}</b></button>
      <div className="wl-stat"><span>Pesan 24 jam</span><b>{s?.msg24 ?? '–'}</b></div>
    </div>
    <div className="row wl-filters">
      <div className="search-box grow"><Search size={15} /><input value={f.q} onChange={e => setF(x => ({ ...x, q: e.target.value }))} placeholder="Cari alat, nomor aset, ID stasiun, lokasi…" /></div>
      <div className="seg dvc-seg" role="group" aria-label="Fungsi alat">
        <button type="button" className={!f.domain ? 'on' : ''} onClick={() => setF(x => ({ ...x, domain: '' }))}>Semua</button>
        {Object.entries(DOMAINS).map(([k, v]) => { const I = DOMAIN_ICON[k]; return <button type="button" key={k} className={f.domain === k ? 'on' : ''} onClick={() => setF(x => ({ ...x, domain: k }))}><I size={14} /> {v.label.split(' ')[0]}</button>; })}
      </div>
      <button className="btn" onClick={() => load()}><RefreshCw size={15} /> Muat ulang</button>
    </div>
    {data && !data.rows.length && <div className="dvc-empty"><Unplug size={28} /><b>Belum ada unit alat</b><span>Tambahkan unit alat elektromedik di tab <b>Inventaris & Kalibrasi</b>, lalu hubungkan di sini.</span></div>}
    <div className="dvc-list">{data?.rows.map(r => { const I = DOMAIN_ICON[r.domain] || Plug; return (
      <button type="button" key={r.unit_id} className={`dvc-row${r.configured ? '' : ' off'}`} onClick={() => setEd(r)} disabled={!canWrite && !r.configured}>
        <span className={`dvc-ic d-${r.domain || 'none'}`}><I size={18} /></span>
        <span className="dvc-main"><b>{r.name}</b><small>{[r.asset_code, locParts(r).main, locParts(r).sub].filter(Boolean).join(' · ')}</small>
          <small>{r.configured ? <>{DOMAINS[r.domain]?.label} · {PROTOCOLS[r.protocol]}{r.station_id ? ` · ${r.station_id}` : ''}{r.mode === 'REVIEW' ? ' · mode tinjau' : ''}</> : <i>Belum dihubungkan — klik untuk mengatur</i>}</small>
          {r.session && <small className="dvc-sess">Dipakai: {r.session.patient} ({r.session.mrn})</small>}</span>
        <span className="dvc-side"><LinkPill link={r.link} />
          <small className="muted">{r.configured && !r.simulator ? `Detak ${ago(r.last_seen_at)}` : r.configured ? `${r.msg24 || 0} pesan/24 jam` : ''}</small>
          {r.cal_days_left != null && r.cal_days_left < 0 && <span className="pill-mini bad">Kalibrasi lewat</span>}
          {r.review > 0 && <span className="pill-mini warn">{r.review} perlu ditinjau</span>}</span>
      </button>); })}</div>
    {ed && <ConfigModal row={ed} canWrite={canWrite} toast={toast} meta={data?.meta} onClose={() => setEd(null)} onSaved={() => load(true)} />}
    {inbox && <Inbox toast={toast} canWrite={canWrite} onClose={() => { setInbox(false); load(true); }} />}
  </div>;
}

function ConfigModal({ row, canWrite, toast, onClose, onSaved }) {
  const [tab, setTab] = useState('atur');
  const [c, setC] = useState(() => ({ domain: row.domain || 'VITAL', protocol: row.protocol || 'HL7V2', transport: row.transport || 'GATEWAY', station_id: row.station_id || '', host: row.host || '', port: row.port ?? '',
    mode: row.mode || 'AUTO', simulator: !!row.simulator, enabled: row.enabled !== false, mapping: row.mapping || [], viewer_url: row.viewer_url || '', session_minutes: row.session_minutes || 120, notes: row.notes || '' }));
  const [conf, setConf] = useState(row); const [msgs, setMsgs] = useState(null); const [token, setToken] = useState(null); const [busy, setBusy] = useState(false);
  const reload = useCallback(() => api(`/api/mdc/units/${row.unit_id}`, 'GET', undefined, { background: true }).then(x => { setConf(x.connection); setMsgs(x.messages); }).catch(() => {}), [row.unit_id]);
  useEffect(() => { reload(); }, [reload]);
  const set = (k, v) => setC(x => ({ ...x, [k]: v }));
  const pickDomain = k => setC(x => ({ ...x, domain: k, protocol: DOMAIN_PROTOCOLS[k].includes(x.protocol) ? x.protocol : DOMAIN_PROTOCOLS[k][0], transport: k === 'RAD' ? 'DICOM' : x.transport === 'DICOM' ? 'GATEWAY' : x.transport, mapping: k === x.domain ? x.mapping : [] }));
  async function save() {
    setBusy(true);
    try { await api(`/api/mdc/units/${row.unit_id}`, 'POST', { action: 'save', ...c }); toast('Tersimpan', `Koneksi ${row.asset_code} diperbarui`); onSaved(); reload(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  async function tok(action) {
    if (action === 'revoke' && !confirm('Cabut token? Gateway alat ini tidak bisa mengirim data sampai token baru dipasang.')) return;
    try { const r = await api(`/api/mdc/units/${row.unit_id}`, 'POST', { action }); setToken(r.token || null); reload(); onSaved(); toast(action === 'revoke' ? 'Token dicabut' : 'Token baru dibuat', action === 'revoke' ? '' : 'Salin sekarang — token hanya ditampilkan sekali.'); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const I = DOMAIN_ICON[c.domain];
  const configured = !!conf?.configured;
  return <Modal wide title={<><I size={18} /> {row.name} <small className="muted">{row.asset_code}</small></>} onClose={onClose}
    footer={canWrite && tab !== 'log' && tab !== 'uji' ? <><button className="btn" onClick={onClose}>Tutup</button><button className="btn primary" onClick={save} disabled={busy}><CheckCircle2 size={15} /> Simpan koneksi</button></> : undefined}>
    <div className="dvc-head"><LinkPill link={conf?.link || 'none'} /><small className="muted">{conf?.last_seen_at ? `Detak terakhir ${fmtTime(conf.last_seen_at)}` : 'Belum ada detak dari gateway'}{conf?.msg_count ? ` · ${conf.msg_count} pesan` : ''}</small>
      {conf?.last_error && <small className="dvc-err" title={fmtTime(conf.last_error_at)}><XCircle size={13} /> {conf.last_error}</small>}</div>
    <div className="pm-tabs dvc-tabs" role="tablist">{[['atur', 'Pengaturan'], ['map', 'Pemetaan kode'], ['token', 'Gateway & token'], ['uji', 'Uji pesan'], ['log', 'Log pesan']].map(([k, l]) =>
      <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)} disabled={!configured && (k === 'token' || k === 'uji')}>{l}</button>)}</div>
    {tab === 'atur' && <div className="dvc-form">
      <fieldset disabled={!canWrite}>
        <legend>1. Fungsi alat — hasil akan masuk ke</legend>
        <div className="dvc-domains">{Object.entries(DOMAINS).map(([k, v]) => { const DI = DOMAIN_ICON[k]; return <button type="button" key={k} className={c.domain === k ? 'on' : ''} onClick={() => pickDomain(k)} aria-pressed={c.domain === k}>
          <DI size={20} /><b>{v.label}</b><small>{v.hint}</small><em>→ {v.target}</em></button>; })}</div>
        <legend>2. Cara alat berkomunikasi</legend>
        <div className="dvc-grid">
          <label>Protokol<select value={c.protocol} onChange={e => set('protocol', e.target.value)}>{DOMAIN_PROTOCOLS[c.domain].map(p => <option key={p} value={p}>{PROTOCOLS[p]}</option>)}</select></label>
          <label>Jalur koneksi<select value={c.transport} onChange={e => set('transport', e.target.value)}>{Object.entries(TRANSPORTS).filter(([k]) => (c.domain === 'RAD') === (k === 'DICOM') || k === 'GATEWAY').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>{c.domain === 'RAD' ? 'AE Title modalitas' : 'ID stasiun (MSH-3 / pengirim ASTM)'}<input value={c.station_id} onChange={e => set('station_id', e.target.value.toUpperCase())} placeholder={c.domain === 'RAD' ? 'mis. CT_IGD' : 'mis. MON-ICU-01'} maxLength={c.domain === 'RAD' ? 16 : 64} /></label>
          <label>Alamat alat/gateway (catatan)<input value={c.host} onChange={e => set('host', e.target.value)} placeholder="mis. 10.10.5.21 / COM3" /></label>
          <label>Port<input value={c.port} onChange={e => set('port', e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder={c.protocol === 'HL7V2' ? '2575' : c.protocol === 'DICOM' ? '104' : ''} /></label>
          {c.domain === 'RAD' && <label className="span2">Tautan viewer PACS<input value={c.viewer_url} onChange={e => set('viewer_url', e.target.value)} placeholder="https://pacs.rs/viewer?StudyInstanceUIDs={study_uid}" /><small className="muted">Gunakan {'{study_uid}'} atau {'{accession}'}.</small></label>}
        </div>
        <legend>3. Perilaku saat data masuk</legend>
        <div className="dvc-grid">
          <div className="dvc-opt"><span>Penyimpanan</span><div className="seg">
            <button type="button" className={c.mode === 'AUTO' ? 'on' : ''} onClick={() => set('mode', 'AUTO')}>Otomatis</button>
            <button type="button" className={c.mode === 'REVIEW' ? 'on' : ''} onClick={() => set('mode', 'REVIEW')}>Tinjau dulu</button></div>
            <small className="muted">{c.mode === 'AUTO' ? 'Langsung masuk rekam medis pasien yang dipilih. Hasil lab tetap berstatus sementara sampai divalidasi.' : 'Data ditahan; petugas menekan "Simpan ke pasien ini" di EHR.'}</small></div>
          <label>Lama alat terikat ke pasien (menit)<input type="number" min={10} max={1440} value={c.session_minutes} onChange={e => set('session_minutes', e.target.value)} /><small className="muted">Setelah itu alat otomatis dilepas dari pasien.</small></label>
          <label className="check"><input type="checkbox" checked={c.simulator} onChange={e => set('simulator', e.target.checked)} /> Mode simulator (uji coba tanpa perangkat; data ditandai [SIMULASI])</label>
          <label className="check"><input type="checkbox" checked={c.enabled} onChange={e => set('enabled', e.target.checked)} /> Koneksi aktif</label>
        </div>
        <label>Catatan<textarea rows={2} value={c.notes} onChange={e => set('notes', e.target.value)} placeholder="Vendor, nomor kontrak integrasi, kontak teknisi…" /></label>
      </fieldset>
    </div>}
    {tab === 'map' && <Mapping c={c} set={set} canWrite={canWrite} />}
    {tab === 'token' && <TokenTab conf={conf} token={token} canWrite={canWrite} onRotate={() => tok('token')} onRevoke={() => tok('revoke')} />}
    {tab === 'uji' && <DryRun unitId={row.unit_id} conf={conf} mapping={c.mapping} toast={toast} />}
    {tab === 'log' && <MessageList rows={msgs} canWrite={canWrite} toast={toast} onChanged={reload} />}
  </Modal>;
}

function Mapping({ c, set, canWrite }) {
  const preset = useMemo(() => presetMapping(c.domain), [c.domain]);
  const rows = c.mapping;
  const upd = (i, k, v) => set('mapping', rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  if (c.domain === 'RAD') return <p className="dvc-note">Radiologi tidak memerlukan pemetaan kode: studi dicocokkan lewat <b>Accession Number</b> (= nomor order RME) yang dikirim ke modalitas melalui <b>Modality Worklist</b>.</p>;
  return <div className="dvc-map">
    <p className="dvc-note">Pemetaan menerjemahkan kode dari alat ke parameter RME. {preset.length ? <>Sudah ada <b>{preset.length} pemetaan bawaan</b> ({c.domain === 'VITAL' ? 'LOINC, IEEE 11073 MDC, nama singkat' : c.domain === 'LAB' ? 'kode analyzer umum seperti HGB, GLU, CREA' : 'LOINC EKG'}). </> : null}
      Tambahkan baris di sini bila alat memakai kode lain. {c.domain === 'LAB' && <>Kode yang sama dengan kode layanan atau LOINC di katalog penunjang dicocokkan otomatis.</>} Cocokkan dengan dokumen integrasi vendor.</p>
    <div className="dvc-maprows">
      {rows.map((r, i) => <div key={i} className="dvc-maprow">
        <input aria-label="Kode dari alat" value={r.code} onChange={e => upd(i, 'code', e.target.value)} placeholder="Kode dari alat" disabled={!canWrite} />
        <span aria-hidden="true">→</span>
        {c.domain === 'VITAL' ? <select aria-label="Parameter RME" value={r.target} onChange={e => upd(i, 'target', e.target.value)} disabled={!canWrite}><option value="">Pilih parameter…</option>{Object.entries(VITAL_TARGETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          : <input aria-label="Target RME" value={r.target} onChange={e => upd(i, 'target', e.target.value)} placeholder={c.domain === 'LAB' ? 'svc:PK-HB' : 'ekg:Label|satuan'} disabled={!canWrite} />}
        <input aria-label="Faktor" className="dvc-fac" value={r.factor ?? ''} onChange={e => upd(i, 'factor', e.target.value)} placeholder="× 1" inputMode="decimal" disabled={!canWrite} />
        {canWrite && <button type="button" className="icon-btn" title="Hapus baris" onClick={() => set('mapping', rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button>}
      </div>)}
      {canWrite && <button type="button" className="btn" onClick={() => set('mapping', [...rows, { code: '', target: '' }])}><Plus size={15} /> Tambah pemetaan</button>}
    </div>
    {!!preset.length && <details className="dvc-preset"><summary>Lihat pemetaan bawaan ({preset.length})</summary>
      <div className="dvc-chips">{preset.map(p => <span key={p.code} className="pill-mini">{p.code} → {c.domain === 'VITAL' ? (VITAL_TARGETS[p.target] || p.target).replace(/ \(.*/, '') : p.target.replace(/^(svc|ekg):/, '').split('|')[0]}</span>)}</div></details>}
  </div>;
}

function TokenTab({ conf, token, canWrite, onRotate, onRevoke }) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const copy = t => { try { navigator.clipboard.writeText(t); } catch { /* abaikan */ } };
  const tk = token || '<TOKEN>';
  const ex = `curl -X POST ${origin}/api/mdc/ingest \\\n  -H "Authorization: Bearer ${tk}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"protocol":"${conf.protocol}","payload":"MSH|^~\\\\&|…"}'`;
  return <div className="dvc-token">
    <div className="dvc-tk"><KeyRound size={18} /><div><b>Token gateway</b><small className="muted">{conf.has_token ? `Aktif ${conf.token_hint} · dibuat ${fmtTime(conf.token_at)}` : 'Belum ada token — gateway belum bisa mengirim data.'}</small></div>
      {canWrite && <div className="row"><button className="btn" onClick={onRotate}><RefreshCw size={15} /> {conf.has_token ? 'Ganti token' : 'Buat token'}</button>{conf.has_token && <button className="btn danger" onClick={onRevoke}>Cabut</button>}</div>}</div>
    {token && <div className="dvc-secret"><b>Salin sekarang — token hanya ditampilkan sekali.</b><code>{token}</code><button className="btn" onClick={() => copy(token)}><Copy size={15} /> Salin</button></div>}
    <h4>Cara menyambungkan</h4>
    <ol className="dvc-steps">
      <li>Pasang <b>gateway/middleware</b> di jaringan RS yang tersambung ke alat ({TRANSPORTS[conf.transport] || conf.transport}{conf.host ? `, ${conf.host}${conf.port ? `:${conf.port}` : ''}` : ''}). Gateway menerima pesan {PROTOCOLS[conf.protocol]} dari alat.</li>
      <li>Gateway meneruskan setiap pesan ke <code>{origin}/api/mdc/ingest</code> lewat HTTPS dengan header <code>Authorization: Bearer &lt;token&gt;</code>.</li>
      <li>Kirim detak tiap ≤ 60 detik: <code>{'{"type":"heartbeat","info":{"agent":"nama-gateway"}}'}</code> agar status <b>Terhubung</b>.</li>
      {conf.protocol === 'HL7V2' && <li>Respons berisi <code>ack</code> (HL7 ACK MSA|AA) untuk diteruskan ke alat melalui MLLP.</li>}
      {conf.domain === 'RAD' && <li>Modality Worklist: gateway/PACS mengambil <code>GET {origin}/api/mdc/worklist</code> (DICOM JSON) lalu melayani C-FIND modalitas. Saat studi selesai, kirim atribut studi (DICOM JSON) ke /api/mdc/ingest.</li>}
      <li>Uji tanpa alat: <code>node scripts/tools/mdc-gateway-sim.mjs --url {origin} --token &lt;token&gt; --kind {conf.domain.toLowerCase()}</code></li>
    </ol>
    <details><summary>Contoh perintah</summary><pre className="dvc-pre">{ex}</pre></details>
  </div>;
}

function DryRun({ unitId, conf, mapping, toast }) {
  const [raw, setRaw] = useState(''); const [r, setR] = useState(null);
  const sample = { VITAL: 'MSH|^~\\&|MON-ICU-01|RS|RME|RS|20261214101500+0700||ORU^R01|MSG0001|P|2.6\rPID|||00123456^^^RME^MR||SANTOSO^BUDI\rOBX|1|NM|150021^MDC_PRESS_BLD_NONINV_SYS^MDC||128|mm[Hg]|||||F\rOBX|2|NM|150022^MDC_PRESS_BLD_NONINV_DIA^MDC||82|mm[Hg]|||||F\rOBX|3|NM|147842^MDC_ECG_HEART_RATE^MDC||88|/min|||||F\rOBX|4|NM|150456^MDC_PULS_OXIM_SAT_O2^MDC||97|%|||||F',
    LAB: 'H|\\^&|||HEMA-01^1.0|||||||P|1|20261214101500\rP|1||00123456||SANTOSO^BUDI\rO|1|LAB-261214-00001||^^^ALL\rR|1|^^^HGB|13.4|g/dL|12-18||||F\rR|2|^^^WBC|8.2|10^3/uL|4-11||||F\rR|3|^^^PLT|245|10^3/uL|150-450||||F\rL|1|N',
    EKG: 'MSH|^~\\&|EKG-01|RS|RME|RS|20261214101500||ORU^R01|E1|P|2.5.1\rPID|||00123456\rOBX|1|NM|8867-4^Heart rate^LN||76|/min\rOBX|2|NM|8636-3^QTc^LN||412|ms\rOBX|3|TX|18844-1^EKG impression^LN||Irama sinus normal',
    RAD: '{"0020000D":{"vr":"UI","Value":["1.2.826.0.1.3680043.10.1088.1"]},"00080050":{"vr":"SH","Value":["RAD-261214-00001"]},"00100020":{"vr":"LO","Value":["00123456"]},"00080061":{"vr":"CS","Value":["CT"]},"00081030":{"vr":"LO","Value":["CT Kepala"]},"00201206":{"vr":"IS","Value":[3]},"00201208":{"vr":"IS","Value":[120]}}' };
  async function run() { try { setR(await api(`/api/mdc/units/${unitId}`, 'POST', { action: 'dry_run', payload: raw.replace(/\\r/g, '\r'), mapping })); } catch (e) { setR(null); toast('Tidak terbaca', e.message, 'danger'); } }
  return <div className="dvc-dry">
    <p className="dvc-note">Tempel contoh pesan dari dokumen vendor atau log alat untuk melihat parameter yang dikenali. <b>Tidak ada data yang disimpan.</b> Pemetaan yang belum disimpan ikut diuji.</p>
    <textarea rows={7} value={raw} onChange={e => setRaw(e.target.value)} placeholder="MSH|^~\&|…  atau  H|\^&|…  atau JSON FHIR/DICOM" spellCheck={false} className="dvc-mono" />
    <div className="row"><button className="btn" onClick={() => setRaw(sample[conf.domain] || '')}><Wand2 size={15} /> Isi contoh</button><button className="btn primary" onClick={run} disabled={!raw.trim()}><ListChecks size={15} /> Uji pembacaan</button></div>
    {r && <div className="dvc-res">
      <small className="muted">{r.parsed.protocol} · {r.parsed.items.length} observasi{r.parsed.accession ? ` · order/sampel ${r.parsed.accession}` : ''}{r.parsed.patient_ids.length ? ` · ID pasien ${r.parsed.patient_ids.join(', ')}` : ''}</small>
      {r.vital && <div className="dvc-chips">{r.used.map(u => <span key={u.code + u.target} className="pill-mini ok">{(VITAL_TARGETS[u.target] || u.target).replace(/ \(.*/, '')} = {u.value}</span>)}{r.skipped.map(x => <span key={x} className="pill-mini warn">Tidak dikenali: {x}</span>)}</div>}
      {r.results && <div className="dvc-chips">{r.results.map(x => <span key={x.item_id} className="pill-mini ok">{x.service || x.item_id} = {x.value || (x.report_text || '').slice(0, 40)}</span>)}{r.unmatched.map(x => <span key={x} className="pill-mini warn">Tidak cocok: {x}</span>)}</div>}
      {r.parsed.study && <div className="dvc-chips"><span className="pill-mini ok">Studi {r.parsed.study.modality} · {r.parsed.study.series ?? '?'} seri · {r.parsed.study.instances ?? '?'} citra</span></div>}
    </div>}
  </div>;
}

export function MessageList({ rows, canWrite, toast, onChanged, compact }) {
  const [raw, setRaw] = useState(null);
  async function reject(m) { const reason = prompt('Alasan menolak pesan alat ini:'); if (!reason) return; try { await api('/api/mdc/messages', 'POST', { action: 'reject', id: m.id, reason }); onChanged?.(); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  async function show(m) { try { setRaw(await api(`/api/mdc/messages/${m.id}`)); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  if (!rows) return <p className="muted">Memuat…</p>;
  if (!rows.length) return <p className="muted dvc-note">Belum ada pesan dari alat ini.</p>;
  return <>
    <div className="dvc-msgs">{rows.map(m => { const [l, tone] = MSG[m.status] || MSG.received; return <div key={m.id} className={`dvc-msg t-${tone}`}>
      <span className={`dvc-pill dvc-${tone}`}><i aria-hidden="true" />{l}</span>
      <div className="dvc-msg-b"><b>{m.patient ? `${m.patient} (${m.mrn})` : 'Pasien belum ditentukan'}{m.simulated && <em className="dvc-sim">SIMULASI</em>}</b>
        <small className="muted">{fmtTime(m.received_at)} · {m.protocol}{compact ? '' : ` · ${m.device_name || ''} ${m.asset_code || ''}`}{m.accession ? ` · ${m.accession}` : ''}</small>
        {m.note && <small className={tone === 'ok' ? 'muted' : 'dvc-why'}>{m.note}</small>}
        {m.target?.type === 'vital_sign' && <small>{m.target.values?.map(v => `${(VITAL_TARGETS[v.target] || v.target).replace(/ \(.*/, '')} ${v.value}`).join(' · ')}</small>}
        {m.target?.type === 'result' && <small>{m.target.count} hasil → order {m.target.number}</small>}
        {m.target?.type === 'imaging_study' && <small>Studi {m.target.modality} → order {m.target.number}</small>}</div>
      <div className="dvc-msg-a"><button className="btn sm" onClick={() => show(m)}>Pesan mentah</button>{canWrite && ['review', 'error'].includes(m.status) && <button className="btn sm" onClick={() => reject(m)}>Tolak</button>}</div>
    </div>; })}</div>
    {raw && <Modal title={`Pesan #${raw.id} · ${raw.protocol}`} onClose={() => setRaw(null)}><pre className="dvc-pre">{String(raw.raw || '').replace(/\r/g, '\n')}</pre></Modal>}
  </>;
}

function Inbox({ toast, canWrite, onClose }) {
  const [rows, setRows] = useState(null);
  const load = useCallback(() => api('/api/mdc/messages?status=review&limit=100').then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  return <Modal wide title="Pesan alat yang perlu ditinjau" onClose={onClose}>
    <p className="dvc-note">Pesan ditahan bila identitas pasien di alat berbeda dengan pasien yang dipilih, nomor order tidak dikenali, atau alat belum dipilih untuk pasien. Petugas menyimpan pesan dari <b>EHR pasien › Alat Medis</b> setelah mencocokkan identitas, atau menolaknya di sini.</p>
    <MessageList rows={rows} canWrite={canWrite} toast={toast} onChanged={load} />
  </Modal>;
}
