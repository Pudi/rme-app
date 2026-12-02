'use client';
import { useEffect, useRef, useState } from 'react';
import { Ambulance, Ban, CalendarClock, CircleCheck, Info, Link2, Printer, RefreshCw, ScanSearch, Settings2, ShieldCheck, TriangleAlert } from 'lucide-react';
import { api } from '@/lib/client';
import { detectPrinters, getWorkstation, printDoc, setWorkstation, suggestMapping } from '@/lib/print-router';
import { Modal, useToast } from '../ui';

const ESI_LABEL = { 1: 'Resusitasi', 2: 'Emergensi', 3: 'Urgen', 4: 'Kurang urgen', 5: 'Tidak urgen' };
export const LINE_LABEL = { reguler: 'Spesialis', eksekutif: 'Eksekutif', igd: 'IGD' };
const LV = { block: [Ban, 'Diblokir'], warn: [TriangleAlert, 'Perlu konfirmasi'], info: [Info, 'Info'], ok: [CircleCheck, 'Lolos'] };

/* Cek proteksi klaim langsung saat isian kunjungan berubah (debounce 400 ms). Server tetap menegakkan ulang saat simpan. */
export function useGuard(body, enabled) {
  const [g, setG] = useState(null); const [busy, setBusy] = useState(false);
  const key = JSON.stringify(body); const seq = useRef(0);
  useEffect(() => {
    if (!enabled) { setG(null); return undefined; }
    const my = ++seq.current;
    const t = setTimeout(async () => {
      setBusy(true);
      try { const r = await api('/api/reg/guard', 'POST', JSON.parse(key), { background: true }); if (my === seq.current) setG(r); }
      catch { if (my === seq.current) setG(null); }
      if (my === seq.current) setBusy(false);
    }, 400);
    return () => clearTimeout(t);
  }, [key, enabled]);
  return [g, busy, setG];
}

export function ackMissing(g, ack) {
  return (g?.checks || []).filter(c => c.level === 'warn' && !(ack[c.code] && (!c.reason || String(ack[c.code]).trim().length >= 5)));
}

/* Panel "Proteksi Klaim & Readmisi" — daftar cek berwarna + konfirmasi petugas (centang / alasan) */
export function GuardPanel({ g, busy, ack, setAck, onUseParent, onUseLetter }) {
  if (!g) return busy ? <div className="ag-panel"><p className="muted small"><RefreshCw size={14} className="spin" /> Memeriksa proteksi klaim…</p></div> : null;
  const n = { block: 0, warn: 0 }; g.checks.forEach(c => { if (n[c.level] !== undefined) n[c.level]++; });
  const state = n.block ? 'block' : ackMissing(g, ack).length ? 'warn' : 'ok';
  return (
    <div className={`ag-panel s-${state}`} aria-live="polite">
      <header><ShieldCheck size={18} aria-hidden="true" /><b>Proteksi Klaim JKN &amp; Readmisi</b>
        <span className="ag-sum">{n.block ? `${n.block} blokir` : n.warn ? `${n.warn - ackMissing(g, ack).length}/${n.warn} dikonfirmasi` : 'semua lolos'}</span>
        {busy && <RefreshCw size={14} className="spin" aria-label="memeriksa" />}</header>
      {!g.checks.length && <p className="muted small">Tidak ada aturan khusus untuk penjamin ini.</p>}
      <ul>
        {g.checks.map(c => {
          const [I, l] = LV[c.level];
          return (
            <li key={c.code + c.title} className={`ag-${c.level}`}>
              <I size={16} aria-label={l} />
              <div>
                <b>{c.title}</b>{c.detail && <p>{c.detail}</p>}
                {c.code === 'SAME_DAY' && c.level === 'block' && c.data?.parent && onUseParent &&
                  <button type="button" className="btn sm" onClick={() => onUseParent(c.data.parent)}><Link2 size={14} /> Jadikan rujukan internal dari {c.data.parent.registration_number}</button>}
                {c.code === 'CONTROL_LETTER' && c.data?.letter && onUseLetter &&
                  <button type="button" className="btn sm" onClick={() => onUseLetter(c.data.letter)}><CalendarClock size={14} /> Pakai {c.data.letter.letter_number}</button>}
                {c.level === 'warn' && (c.reason
                  ? <input className="ag-reason" placeholder="Alasan/indikasi (wajib, min. 5 karakter)" value={ack[c.code] || ''} onChange={e => setAck({ ...ack, [c.code]: e.target.value })} aria-label={`Alasan: ${c.title}`} />
                  : <label className="ag-ack"><input type="checkbox" checked={!!ack[c.code]} onChange={e => setAck({ ...ack, [c.code]: e.target.checked ? 'ya' : '' })} /> Sudah saya periksa</label>)}
              </div>
            </li>);
        })}
      </ul>
    </div>
  );
}

export async function printWithNotice(toast, kind, id) {
  const r = await printDoc(kind, id);
  if (r.via === 'qz') toast('Dikirim ke printer', `${r.printer}${kind === 'gelang' ? ` · ${r.purpose === 'gelang_p' ? 'gelang pink' : r.purpose === 'gelang_l' ? 'gelang biru' : 'gelang anak'}` : ''}`);
  else if (r.error) toast('Cetak langsung gagal', `${r.error} Dialog cetak dibuka — pilih "${r.printer}".`, 'warn');
  else if (kind === 'gelang' && r.unmapped) toast('Printer gelang belum dipetakan', 'Atur di "Perangkat cetak" agar gelang otomatis ke printer biru/pink.', 'warn');
}

/* SEP: bridging V-Claim (bila aktif) atau catat nomor SEP dari aplikasi V-Claim */
export function SepDialog({ reg, vclaim, onClose, onDone }) {
  const toast = useToast();
  const [no, setNo] = useState(''); const [busy, setBusy] = useState(false); const [errMsg, setErr] = useState('');
  async function go(mode) {
    setBusy(true); setErr('');
    try { const r = await api(`/api/reg/registrations/${reg.registration_id}`, 'POST', { action: 'sep', mode, sep_number: no }); toast('SEP tercatat', r.sep_number); onDone?.(r); onClose(); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  }
  return (
    <Modal title={`SEP — ${reg.full_name || reg.patient?.full_name || ''}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Tutup</button>
        {vclaim?.configured && <button className="btn" disabled={busy} onClick={() => go('bridge')}>Terbitkan via V-Claim</button>}
        <button className="btn primary" disabled={busy || no.replace(/\s/g, '').length !== 19} onClick={() => go('manual')}>Simpan nomor SEP</button></>}>
      <p className="muted small">{vclaim?.configured ? `Bridging V-Claim aktif (${vclaim.env}). Terbitkan langsung, atau catat nomor bila SEP dibuat di aplikasi V-Claim.`
        : 'Bridging V-Claim belum dikonfigurasi. Buat SEP di aplikasi V-Claim, lalu catat nomornya di sini agar tercetak dan terhubung ke klaim.'}</p>
      <label htmlFor="sep-no">Nomor SEP (19 karakter)</label>
      <input id="sep-no" className="mono" value={no} onChange={e => setNo(e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 19))} placeholder="mis. 1301R0010125V000123" autoFocus />
      {errMsg && <p className="field-err">{errMsg}</p>}
    </Modal>
  );
}

/* Surat kontrol / SKDP — dibuat di loket atas instruksi DPJP; langsung dicetak */
export function SkdpDialog({ reg, master, onClose, onDone }) {
  const toast = useToast();
  const base = reg.service_date || master?.today;
  const plus = n => new Date(Date.parse(`${base}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const clinics = (master?.clinics || []).filter(c => c.service_type === 'outpatient');
  const [f, setF] = useState({ kind: 'kontrol', control_date: plus(14), clinic_code: clinics.some(c => c.code === reg.clinic_code) ? reg.clinic_code : clinics[0]?.code || '', practitioner_name: '', diagnosis: '', reason: '', bpjs_number: '' });
  const [busy, setBusy] = useState(false); const [errMsg, setErr] = useState('');
  const set = p => setF({ ...f, ...p });
  async function save() {
    setBusy(true); setErr('');
    try {
      const r = await api(`/api/reg/registrations/${reg.registration_id}`, 'POST', { action: 'skdp', ...f });
      toast('Surat kontrol dibuat', `${r.letter_number} · ${r.clinic}`); onDone?.(r); onClose();
      await printWithNotice(toast, 'skdp', r.letter_id);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  return (
    <Modal title="Surat Kontrol / SKDP" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}><Printer size={16} /> Simpan &amp; cetak</button></>}>
      <div className="ag-form">
        <div className="seg" role="tablist" aria-label="Jenis surat">{[['kontrol', 'Surat kontrol'], ['spri', 'SPRI (rawat inap)']].map(([k, l]) =>
          <button key={k} type="button" role="tab" aria-selected={f.kind === k} className={f.kind === k ? 'on' : ''} onClick={() => set({ kind: k })}>{l}</button>)}</div>
        <label>Tanggal {f.kind === 'spri' ? 'rencana rawat' : 'kontrol'}<input type="date" min={plus(1)} max={plus(90)} value={f.control_date} onChange={e => set({ control_date: e.target.value })} /></label>
        <div className="ag-quick">{[7, 14, 30].map(n => <button key={n} type="button" className="btn sm" onClick={() => set({ control_date: plus(n) })}>+{n} hari</button>)}</div>
        <label>Poli tujuan<select value={f.clinic_code} onChange={e => set({ clinic_code: e.target.value })}>{clinics.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
        <label>DPJP<input value={f.practitioner_name} onChange={e => set({ practitioner_name: e.target.value })} placeholder="Nama dokter penanggung jawab" /></label>
        <label>Diagnosa<input value={f.diagnosis} onChange={e => set({ diagnosis: e.target.value })} placeholder="mis. I10 Hipertensi esensial" /></label>
        <label>No. surat kontrol V-Claim <small className="muted">(opsional, bila dibuat di V-Claim)</small><input value={f.bpjs_number} onChange={e => set({ bpjs_number: e.target.value })} /></label>
        <label>Keterangan<input value={f.reason} onChange={e => set({ reason: e.target.value })} /></label>
      </div>
      {errMsg && <p className="field-err">{errMsg}</p>}
    </Modal>
  );
}

/* Alih ke IGD (pasien poli perlu MRS): tutup episode poli dengan penjamin asal, buka registrasi IGD tertaut dengan penjamin baru */
export function SwitchIgdDialog({ reg, master, onClose, onDone }) {
  const toast = useToast();
  const jknPayer = master?.payers.find(p => p.payer_group === 'jkn');
  const [payer, setPayer] = useState(jknPayer?.code || reg.payer_code);
  const [reason, setReason] = useState(''); const [triage, setTriage] = useState(null);
  const [busy, setBusy] = useState(false); const [errMsg, setErr] = useState('');
  async function go() {
    setBusy(true); setErr('');
    try {
      const r = await api(`/api/reg/registrations/${reg.registration_id}`, 'POST', { action: 'switch_igd', payer_code: payer, reason, triage_level: triage });
      toast('Pasien dialihkan ke IGD', `${r.encounter_number} · ${master.payers.find(p => p.code === payer)?.name}`); onDone?.(r); onClose();
      await printWithNotice(toast, 'gelang', r.registration_id);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  const from = master?.payers.find(p => p.code === reg.payer_code)?.name || reg.payer_name;
  return (
    <Modal title="Alih ke IGD (rencana MRS)" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn danger" disabled={busy || reason.trim().length < 5} onClick={go}><Ambulance size={16} /> Alihkan ke IGD</button></>}>
      <ol className="ag-flow">
        <li><b>Tutup episode poli</b><span>{reg.registration_number} · {reg.clinic_name} — tagihan tetap <b>{from}</b></span></li>
        <li><b>Registrasi IGD tertaut</b><span>penjamin baru, triase IGD, gelang dicetak otomatis</span></li>
        <li><b>SEP IGD → SEP Rawat Inap</b><span>{payer === jknPayer?.code ? 'diterbitkan dari IGD (IGD + RI hari yang sama = 1 episode)' : 'sesuai penjamin'}</span></li>
      </ol>
      <div className="ag-form">
        <label>Penjamin di IGD<select value={payer} onChange={e => setPayer(e.target.value)}>{master?.payers.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}</select></label>
        <label>Indikasi / alasan alih<input value={reason} onChange={e => setReason(e.target.value)} placeholder="mis. Dokter memutuskan MRS — sesak memberat" autoFocus /></label>
        <div><span className="small muted">Triase awal (opsional — dapat diisi petugas triase IGD)</span>
          <div className="ag-esi">{[1, 2, 3, 4, 5].map(k => <button key={k} type="button" className={`esi-opt esi-${k}${triage === k ? ' cur' : ''}`} onClick={() => setTriage(triage === k ? null : k)}><b>ESI {k}</b><small>{ESI_LABEL[k]}</small></button>)}</div></div>
      </div>
      {payer === jknPayer?.code && reg.payer_code !== payer && <p className="rg-warn small">Pastikan kartu JKN pasien aktif dan No. kartu tercatat. Kunjungan poli sebelumnya tidak diklaimkan ke BPJS.</p>}
      {errMsg && <p className="field-err">{errMsg}</p>}
    </Modal>
  );
}

const PURPOSE = [['gelang_l', 'Gelang laki-laki', 'printer gelang BIRU', 'zpl'], ['gelang_p', 'Gelang perempuan', 'printer gelang PINK', 'zpl'],
  ['gelang_anak', 'Gelang anak (<12 th)', 'opsional', 'zpl'], ['bukti', 'Bukti/antrean', 'printer struk', 'html'], ['sep', 'SEP', 'printer A5/dot-matrix', 'html'], ['skdp', 'Surat kontrol', 'printer A5', 'html']];

/* Perangkat cetak per workstation: deteksi printer (QZ Tray) + usulan pemetaan otomatis dari nama printer */
export function PrintSetup({ onClose }) {
  const toast = useToast();
  const [ws, setWs] = useState(getWorkstation());
  const [rows, setRows] = useState({}); const [found, setFound] = useState(null); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!ws) return;
    api(`/api/reg/print-devices?ws=${encodeURIComponent(ws)}`, 'GET', undefined, { background: true })
      .then(r => setRows(Object.fromEntries(r.devices.map(d => [d.purpose, d])))).catch(() => {});
  }, [ws]);
  async function detect() {
    setBusy(true);
    try {
      const list = await detectPrinters(); setFound(list);
      const s = suggestMapping(list);
      setRows(r => { const n = { ...r }; for (const [k, v] of Object.entries(s)) if (!n[k]?.printer_name) n[k] = { purpose: k, printer_name: v, method: k.startsWith('gelang') ? 'qz' : 'browser' }; return n; });
      toast('Printer terdeteksi', `${list.length} printer · ${Object.keys(s).length} dipetakan otomatis dari namanya`);
    } catch (e) { toast('Deteksi printer gagal', e.message, 'warn'); }
    setBusy(false);
  }
  async function save() {
    try {
      const r = await api('/api/reg/print-devices', 'PUT', { workstation: ws, devices: Object.values(rows).filter(d => d.printer_name) });
      setWorkstation(r.workstation); toast('Perangkat cetak disimpan', r.workstation); onClose();
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
  }
  const defMethod = k => (k.startsWith('gelang') ? 'qz' : 'browser');
  const set = (k, p) => setRows({ ...rows, [k]: { purpose: k, method: defMethod(k), ...rows[k], ...p } });
  return (
    <Modal title="Perangkat cetak" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={ws.trim().length < 2} onClick={save}>Simpan</button></>}>
      <div className="ag-form">
        <label>Nama workstation (PC ini)<input value={ws} onChange={e => setWs(e.target.value.toUpperCase())} placeholder="mis. LOKET-EKSEKUTIF-1" /></label>
        <button type="button" className="btn" disabled={busy} onClick={detect}><ScanSearch size={16} /> {busy ? 'Mendeteksi…' : 'Deteksi printer (QZ Tray)'}</button>
      </div>
      <datalist id="ag-printers">{found?.map(n => <option key={n} value={n} />)}</datalist>
      <table className="ag-map"><thead><tr><th>Dokumen</th><th>Printer</th><th>Metode</th></tr></thead><tbody>
        {PURPOSE.map(([k, l, hint]) => (
          <tr key={k} className={`p-${k}`}><td><b>{l}</b><small>{hint}</small></td>
            <td><input list="ag-printers" value={rows[k]?.printer_name || ''} onChange={e => set(k, { printer_name: e.target.value })} placeholder="nama printer di Windows" aria-label={`Printer ${l}`} /></td>
            <td><select value={rows[k]?.method || defMethod(k)} onChange={e => set(k, { method: e.target.value })} aria-label={`Metode ${l}`}><option value="qz">Langsung (QZ Tray)</option><option value="browser">Dialog browser</option></select></td></tr>))}
      </tbody></table>
      <p className="muted small">Gelang dikirim sebagai ZPL langsung ke printer thermal (tanpa dialog) melalui QZ Tray yang terpasang di PC loket. Beri nama printer di Windows, mis. <b>GELANG BIRU</b> dan <b>GELANG PINK</b>, agar dipetakan otomatis. Dokumen A5 (SEP, SKDP) dibuka dengan petunjuk printer tujuan.</p>
    </Modal>
  );
}

export function PrintSetupButton() {
  const [open, setOpen] = useState(false); const [ws, setWs] = useState('');
  useEffect(() => { setWs(getWorkstation()); }, [open]);
  return <>
    <button className="btn sm" onClick={() => setOpen(true)} title="Pemetaan printer workstation ini"><Settings2 size={15} /> {ws || 'Perangkat cetak'}</button>
    {open && <PrintSetup onClose={() => setOpen(false)} />}
  </>;
}
