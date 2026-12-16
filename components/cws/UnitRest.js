'use client';
import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Globe, KeyRound, Plus, Send, Trash2, Wand2, XCircle } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { METHODS, AUTH, MAP_TARGETS, LIMITS } from '@/lib/alkes-rest-const';

/* REST client unit alat (v0.100.0) — di form "Tambah unit alat".
   Mengatur endpoint API alat/gateway/vendor (metode, URL, parameter, header, autentikasi), menguji koneksi dari server RME,
   dan memetakan respons JSON ke isian unit (nomor seri, UDI, kalibrasi) yang bisa diterapkan ke form sebelum disimpan.
   Kredensial tidak pernah dikirim balik dari server: kolom dikosongkan, isi hanya bila ingin mengganti. */
export const REST_EMPTY = { enabled: true, base_url: '', method: 'GET', path: '/', query: [], headers: [], body: '', auth_type: 'NONE', auth_name: '', auth_in: 'header', auth_secret: '', timeout_ms: LIMITS.timeoutDefault, field_map: [] };
const guess = p => /serial|\bsn\b|_sn$/i.test(p) ? 'serial_number' : /udi/i.test(p) ? 'udi' : /(last|prev|terakhir).*(calib|kalib)|(calib|kalib).*(last|prev|date|tanggal)/i.test(p) ? 'last_calibration'
  : /(next|due|berikut).*(calib|kalib)|(calib|kalib).*(next|due)/i.test(p) ? 'next_calibration' : /cert|sertifikat/i.test(p) ? 'calibration_cert' : /(calib|kalib).*(by|lab|lembaga)/i.test(p) ? 'calibration_by'
    : /acquire|purchase|install|perolehan/i.test(p) ? 'acquired_on' : /location|lokasi|room|ruang/i.test(p) ? 'location' : '';
const bytes = n => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);
const ago = t => { const m = Math.round((Date.now() - new Date(t).getTime()) / 60000); return m < 1 ? 'baru saja' : m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.round(m / 60)} jam lalu` : `${Math.round(m / 1440)} hari lalu`; };
export function restPreview(c) {
  const qs = (c.query || []).filter(r => r.key).map(r => `${encodeURIComponent(r.key)}=${encodeURIComponent(r.value)}`).join('&');
  return `${(c.base_url || 'https://…').replace(/\/+$/, '')}${c.path?.startsWith('/') ? c.path : `/${c.path || ''}`}${qs ? `?${qs}` : ''}${c.auth_type === 'APIKEY' && c.auth_in === 'query' && c.auth_name ? `${qs ? '&' : '?'}${c.auth_name}=••••` : ''}`;
}
/* Status ringkas untuk tabel inventaris */
export function RestPill({ rest }) {
  if (!rest) return null;
  const t = rest.last_test_at; const ok = rest.last_test_ok;
  const cls = !rest.enabled ? '' : t ? (ok ? 'ok' : 'bad') : 'warn';
  const label = !rest.enabled ? 'REST nonaktif' : t ? (ok ? `REST OK · ${rest.last_test_status}` : `REST gagal${rest.last_test_status ? ` · ${rest.last_test_status}` : ''}`) : 'REST belum diuji';
  return <span className={`pill-mini ${cls}`} title={t ? `Uji terakhir ${fmtTime(t)}${rest.last_test_ms != null ? ` · ${rest.last_test_ms} ms` : ''}${rest.last_test_error ? ` · ${rest.last_test_error}` : ''}` : 'Belum pernah diuji'}><Globe size={10} aria-hidden="true" /> {label}</span>;
}

function KV({ rows, onChange, kp, vp, disabled, add }) {
  const upd = (i, k, v) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return <div className="ur-kv">
    {rows.map((r, i) => <div key={i} className="ur-kv-row">
      <input aria-label={`${add} — nama ${i + 1}`} value={r.key} onChange={e => upd(i, 'key', e.target.value)} placeholder={kp} disabled={disabled} autoCapitalize="off" spellCheck={false} />
      <input aria-label={`${add} — nilai ${i + 1}`} value={r.value} onChange={e => upd(i, 'value', e.target.value)} placeholder={vp} disabled={disabled} autoCapitalize="off" spellCheck={false} />
      {!disabled && <button type="button" className="icon-btn" title="Hapus baris" aria-label="Hapus baris" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button>}
    </div>)}
    {!disabled && rows.length < LIMITS.rows && <button type="button" className="btn sm" onClick={() => onChange([...rows, { key: '', value: '' }])}><Plus size={14} /> {add}</button>}
  </div>;
}

export default function UnitRest({ value, onChange, unitId, canWrite, toast, onApply }) {
  const c = value || REST_EMPTY;
  const [sub, setSub] = useState('auth'); const [res, setRes] = useState(null); const [busy, setBusy] = useState(false); const [rtab, setRtab] = useState('data');
  const upd = (k, v) => { onChange({ ...c, [k]: v }); if (!['field_map', 'enabled'].includes(k)) setRes(null); };
  const hasBody = ['POST', 'PUT', 'PATCH'].includes(c.method);
  const tabs = [['auth', 'Autentikasi', c.auth_type !== 'NONE' ? 1 : 0], ['query', 'Parameter', c.query.filter(r => r.key).length], ['headers', 'Header', c.headers.filter(r => r.key).length],
    ...(hasBody ? [['body', 'Body', c.body ? 1 : 0]] : []), ['map', 'Pemetaan respons', c.field_map.length]];
  const cur = tabs.some(t => t[0] === sub) ? sub : 'auth';
  const configured = !!c.base_url?.trim();
  const mapRows = c.field_map;
  const setMap = list => upd('field_map', list);

  async function test() {
    setBusy(true);
    try { setRes(await api('/api/alkes/units/rest', 'POST', { action: 'test', unit_id: unitId || undefined, rest: c })); setRtab('data'); }
    catch (e) { setRes(null); toast('Tidak dapat menguji', e.message, 'danger'); } finally { setBusy(false); }
  }
  function apply() {
    const vals = Object.fromEntries((res?.mapped || []).filter(m => m.found).map(m => [m.target, m.value]));
    if (!Object.keys(vals).length) return;
    onApply(vals); toast('Isian diterapkan', `${Object.keys(vals).length} isian unit diisi dari respons. Periksa lalu klik Simpan.`);
  }
  const addPath = p => { if (mapRows.some(m => m.path === p)) return; setMap([...mapRows, { target: guess(p) || '', path: p }].slice(0, LIMITS.maps)); setSub('map'); };
  const paths = useMemo(() => res?.paths || [], [res]);
  const found = (res?.mapped || []).filter(m => m.found).length;

  return <div className="ur">
    <div className="ur-intro"><Globe size={18} aria-hidden="true" />
      <p>Hubungkan unit ini ke <b>API REST</b> alat, gateway RS, atau portal vendor untuk <b>menguji koneksi</b> dan <b>mengambil data unit</b> (nomor seri, UDI, kalibrasi). Server RME yang memanggil endpoint ini, jadi alamatnya harus <b>HTTPS yang dapat dijangkau dari internet</b>; alat di jaringan lokal RS dijembatani gateway (lihat tab Konektivitas Alat).</p></div>
    <fieldset disabled={!canWrite} className="ur-body">
      <div className="ur-req">
        <label className="ur-m">Metode<select value={c.method} onChange={e => upd('method', e.target.value)}>{METHODS.map(m => <option key={m}>{m}</option>)}</select></label>
        <label className="ur-base">Alamat dasar (base URL)<input value={c.base_url} onChange={e => upd('base_url', e.target.value)} placeholder="https://gateway.rs/api/v1" inputMode="url" autoCapitalize="off" spellCheck={false} /></label>
        <label className="ur-path">Path<input value={c.path} onChange={e => upd('path', e.target.value)} placeholder="/devices/SN-001" autoCapitalize="off" spellCheck={false} /></label>
        <button type="button" className="btn primary ur-send" onClick={test} disabled={busy || !canWrite || !configured} title={!canWrite ? 'Perlu hak ubah untuk menguji' : !configured ? 'Isi alamat dasar terlebih dahulu' : 'Kirim permintaan dari server RME'}><Send size={15} /> {busy ? 'Menguji…' : 'Uji koneksi'}</button>
      </div>
      <p className="ur-prev" title="Pratinjau permintaan (kredensial disembunyikan)"><b>{c.method}</b> <code>{restPreview(c)}</code></p>

      <div className="pm-tabs ur-tabs" role="tablist">{tabs.map(([k, l, n]) => <button type="button" key={k} role="tab" aria-selected={cur === k} className={cur === k ? 'on' : ''} onClick={() => setSub(k)}>{l}{n > 0 && <i className="ur-n">{n}</i>}</button>)}</div>

      {cur === 'auth' && <div className="ur-auth">
        <div className="seg ur-seg" role="group" aria-label="Jenis autentikasi">{Object.entries(AUTH).map(([k, l]) => <button type="button" key={k} className={c.auth_type === k ? 'on' : ''} onClick={() => upd('auth_type', k)}>{l.replace(/ \(.*/, '')}</button>)}</div>
        {c.auth_type === 'NONE' && <p className="muted small">Endpoint dipanggil tanpa kredensial.</p>}
        {c.auth_type !== 'NONE' && <div className="form-grid">
          {c.auth_type === 'BASIC' && <label>Nama pengguna<input value={c.auth_name} onChange={e => upd('auth_name', e.target.value)} autoComplete="off" /></label>}
          {c.auth_type === 'APIKEY' && <>
            <label>Nama header/parameter<input value={c.auth_name} onChange={e => upd('auth_name', e.target.value)} placeholder="X-API-Key" autoComplete="off" spellCheck={false} /></label>
            <label>Dikirim lewat<select value={c.auth_in} onChange={e => upd('auth_in', e.target.value)}><option value="header">Header</option><option value="query">Parameter URL</option></select></label></>}
          <label className={c.auth_type === 'BEARER' ? 'span2' : ''}><span><KeyRound size={13} aria-hidden="true" /> {c.auth_type === 'BEARER' ? 'Token' : c.auth_type === 'BASIC' ? 'Kata sandi' : 'Nilai API key'}</span>
            <input type="password" value={c.auth_secret || ''} onChange={e => upd('auth_secret', e.target.value)} autoComplete="new-password" spellCheck={false}
              placeholder={c.has_secret && c.auth_type === c.saved_auth_type ? '•••••••• (tersimpan — kosongkan bila tidak diganti)' : 'Tempel di sini'} /></label>
        </div>}
        {c.auth_type !== 'NONE' && <p className="muted small">Kredensial <b>disimpan terenkripsi</b> dan tidak pernah ditampilkan kembali. Jangan menaruhnya di Header atau Parameter biasa.</p>}
      </div>}
      {cur === 'query' && <KV rows={c.query} onChange={v => upd('query', v)} kp="nama" vp="nilai" disabled={!canWrite} add="Tambah parameter" />}
      {cur === 'headers' && <><KV rows={c.headers} onChange={v => upd('headers', v)} kp="Accept-Language" vp="id" disabled={!canWrite} add="Tambah header" />
        <p className="muted small">Header autentikasi (Authorization, X-API-Key) diisi di tab Autentikasi.</p></>}
      {cur === 'body' && <label>Body permintaan<textarea rows={6} className="ur-mono" value={c.body} onChange={e => upd('body', e.target.value)} placeholder='{"serial":"SN-001"}' spellCheck={false} maxLength={LIMITS.body} />
        <small className="muted">Content-Type otomatis <code>application/json</code> bila isinya JSON valid.</small></label>}
      {cur === 'map' && <div className="ur-map">
        <p className="muted small">Pilih nilai dari respons JSON yang akan <b>mengisi form unit</b>. Tulis jalurnya (mis. <code>data.serialNumber</code> atau <code>items[0].serial</code>) atau klik jalur terdeteksi setelah menguji koneksi.</p>
        <datalist id="ur-paths">{paths.map(p => <option key={p.path} value={p.path}>{p.preview}</option>)}</datalist>
        {mapRows.map((m, i) => <div key={i} className="ur-map-row">
          <select aria-label="Isian unit" value={m.target} onChange={e => setMap(mapRows.map((x, j) => (j === i ? { ...x, target: e.target.value } : x)))}><option value="">Isi ke…</option>{Object.entries(MAP_TARGETS).map(([k, l]) => <option key={k} value={k} disabled={mapRows.some((x, j) => j !== i && x.target === k)}>{l}</option>)}</select>
          <span aria-hidden="true">←</span>
          <input aria-label="Jalur JSON" list="ur-paths" value={m.path} onChange={e => setMap(mapRows.map((x, j) => (j === i ? { ...x, path: e.target.value } : x)))} placeholder="data.serialNumber" spellCheck={false} autoCapitalize="off" />
          {canWrite && <button type="button" className="icon-btn" aria-label="Hapus pemetaan" title="Hapus pemetaan" onClick={() => setMap(mapRows.filter((_, j) => j !== i))}><Trash2 size={14} /></button>}
        </div>)}
        {canWrite && mapRows.length < LIMITS.maps && <button type="button" className="btn sm" onClick={() => setMap([...mapRows, { target: '', path: '' }])}><Plus size={14} /> Tambah pemetaan</button>}
        {!!paths.length && <details className="ur-paths"><summary>Jalur terdeteksi di respons ({paths.length})</summary>
          <div className="ur-chips">{paths.map(p => <button type="button" key={p.path} className="ur-chip" onClick={() => addPath(p.path)} title={`Petakan ${p.path}`}><code>{p.path}</code><small>{p.preview}</small></button>)}</div></details>}
      </div>}

      <div className="ur-opts">
        <label className="check"><input type="checkbox" checked={c.enabled} onChange={e => upd('enabled', e.target.checked)} /> REST client aktif</label>
        <label className="ur-to">Batas waktu<select value={c.timeout_ms} onChange={e => upd('timeout_ms', Number(e.target.value))}>{[3000, 5000, 8000, 10000, 15000].map(v => <option key={v} value={v}>{v / 1000} detik</option>)}</select></label>
        {configured && <button type="button" className="btn sm danger" onClick={() => { setRes(null); onChange(null); }}><Trash2 size={13} /> Hapus konfigurasi</button>}
      </div>
    </fieldset>

    {!res && value?.last_test_at && <small className="muted ur-last">Uji terakhir: {value.last_test_ok ? <b className="ok-t">berhasil ({value.last_test_status})</b> : <b className="bad-t">gagal{value.last_test_status ? ` (${value.last_test_status})` : ''}</b>} · {ago(value.last_test_at)}{value.last_test_ms != null ? ` · ${value.last_test_ms} ms` : ''}</small>}

    {res && <div className={`ur-res ${res.ok ? 'ok' : 'bad'}`} role="status">
      <div className="ur-res-h">
        {res.ok ? <CheckCircle2 size={18} aria-hidden="true" /> : <XCircle size={18} aria-hidden="true" />}
        <b>{res.error ? 'Gagal terhubung' : `${res.status} ${res.status_text}`.trim()}</b>
        <small>{res.ms} ms{res.content_type ? ` · ${res.content_type}` : ''}{res.bytes ? ` · ${bytes(res.bytes)}` : ''}{res.truncated ? ' (dipotong)' : ''}</small>
      </div>
      {res.error && <p className="ur-err"><AlertTriangle size={14} aria-hidden="true" /> {res.error}</p>}
      {!res.error && !res.ok && <p className="ur-err"><AlertTriangle size={14} aria-hidden="true" /> {res.status === 401 || res.status === 403 ? 'Server menolak kredensial atau akses. Periksa tab Autentikasi.' : res.status === 404 ? 'Path tidak ditemukan di server tujuan.' : res.status >= 500 ? 'Server tujuan mengalami gangguan.' : res.status >= 300 && res.status < 400 ? 'Server mengalihkan permintaan (redirect). Gunakan alamat akhir; pengalihan tidak diikuti.' : 'Permintaan tidak diterima server tujuan.'}</p>}
      {!res.error && <>
        <div className="pm-tabs ur-rtabs" role="tablist">{[['data', `Data unit${res.mapped.length ? ` (${found}/${res.mapped.length})` : ''}`], ['body', 'Respons'], ['headers', 'Header']].map(([k, l]) => <button type="button" key={k} role="tab" aria-selected={rtab === k} className={rtab === k ? 'on' : ''} onClick={() => setRtab(k)}>{l}</button>)}</div>
        {rtab === 'data' && (res.mapped.length ? <>
          <div className="ur-vals">{res.mapped.map(m => <div key={m.target} className={m.found ? '' : 'na'}><span>{m.label}</span><b>{m.found ? m.value : '–'}</b><small>{m.found ? <code>{m.path}</code> : m.note}</small></div>)}</div>
          {canWrite && <button type="button" className="btn primary" onClick={apply} disabled={!found}><Wand2 size={15} /> Terapkan {found} isian ke form</button>}
        </> : <p className="muted small">{res.json ? <>Belum ada pemetaan. Buka tab <b>Pemetaan respons</b> dan pilih jalur dari respons ini{paths.length ? ` (${paths.length} jalur terdeteksi)` : ''} agar nomor seri/kalibrasi dapat mengisi form.</> : 'Respons bukan JSON, jadi tidak dapat dipetakan ke isian unit.'}</p>)}
        {rtab === 'body' && <pre className="ur-pre" tabIndex={0}>{res.body || '(kosong)'}</pre>}
        {rtab === 'headers' && <dl className="ur-hdr">{Object.entries(res.headers).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}{!Object.keys(res.headers).length && <p className="muted small">Tidak ada header yang ditampilkan.</p>}</dl>}
      </>}
    </div>}
  </div>;
}
