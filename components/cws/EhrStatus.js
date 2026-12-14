'use client';
import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Bot, Check, ClipboardCopy, Route, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { api, fmtTime, fmtDate } from '@/lib/client';

/* waktu lokal (WIB perangkat) untuk batas input datetime-local */
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

/* Ringkasan rujukan keluar (v0.84.0) — selaras dengan lib/referral.js */
const REF_FIELDS = [
  ['reason', 'Alasan rujukan', 'mis. butuh PCI primer, ICU penuh'],
  ['condition', 'Kondisi saat dirujuk (kesadaran, TTV)', 'mis. GCS 15, TD 110/70, N 98, RR 20, SpO2 96% O2 3 lpm'],
  ['therapy', 'Terapi/tindakan yang sudah diberikan', 'mis. aspirin 320 mg, clopidogrel 300 mg, O2 nasal'],
  ['escort', 'Pendamping & transportasi', 'mis. perawat IGD + keluarga, ambulans RS'],
];

/* ================= Status Pasien ================= */
export function Discharge({ d, id, reload, toast, can, go }) {
  const cur = d.discharge && !d.discharge.revoked_at ? d.discharge : null;
  const [f, setF] = useState({ disposition: '', note: '', followup_date: '', refer_to: '', death_at: '', death_cause: '', assume_dpjp: false, confirm_final_dx: false, referral: { reason: '', condition: '', therapy: '', escort: '' } });
  const [busy, setBusy] = useState(false);
  const opt = d.dispositions.find(x => x.code === f.disposition);
  const primary = d.diagnoses.find(x => x.rank === 'primary');
  const dpjp = (d.team || []).find(t => t.assignment_role === 'PRIMARY_DPJP' && !t.valid_to);
  const isDoc = /^DOKTER/.test(d.me?.group || '');
  const isRefer = ['dirujuk', 'pindah_rs'].includes(opt?.code);
  const needFinal = !!(opt?.closes && primary && primary.kind !== 'final');
  const refOk = !isRefer || (f.refer_to.trim() && REF_FIELDS.every(([k]) => f.referral[k].trim().length >= 3));
  const setRef = (k, v) => setF(x => ({ ...x, referral: { ...x.referral, [k]: v } }));
  const checks = [
    [!!dpjp, dpjp ? `DPJP utama: ${dpjp.nama}` : 'DPJP utama ditetapkan (wajib untuk menutup episode)', null], [!!primary, 'Diagnosa utama ICD-10', 'dx'], [!d.critical.length, 'Nilai kritis sudah dikonfirmasi', 'pen'],
    [d.notes.some(n => n.status === 'signed'), 'CPPT/asesmen bertanda tangan', 'cppt'],
    [!d.prescriptions.some(p => p.status === 'ordered' && p.kind !== 'pulang'), 'Resep terverifikasi farmasi', 'rx'],
    [!d.orders.some(o => ['ordered', 'accepted', 'in_progress'].includes(o.status)), 'Tidak ada order penunjang berjalan (boleh berlanjut)', 'pen'],
  ];
  async function save() {
    setBusy(true);
    try { const r = await api(`/api/cws/encounters/${id}/discharge`, 'POST', { ...f, death_at: f.death_at ? new Date(f.death_at).toISOString() : '' }); toast('Status pasien disimpan', r.warnings?.join(' · ') || '', r.warnings?.length ? 'warn' : 'ok'); reload(); if (r.next) window.location.href = r.next; }
    catch (e) { toast('Gagal', e.message, 'danger'); if (e.code === 'CWS-DX') go('dx'); } finally { setBusy(false); }
  }
  async function revoke() { const reason = prompt('Alasan membatalkan status pasien:'); if (!reason) return; try { await api(`/api/cws/encounters/${id}/discharge`, 'DELETE', { reason }); toast('Status dibatalkan'); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  return (
    <div className="ehr-stack">
      {cur && <section className="ehr-card done-card">
        <header><h3><Check size={18} /> {d.dispositions.find(x => x.code === cur.disposition)?.label}</h3>{can.discharge && <button className="btn sm danger" onClick={revoke}>Batalkan status</button>}</header>
        <p className="small">Ditetapkan {cur.decided_by_name} · {fmtTime(cur.decided_at)}{cur.followup_date && ` · Kontrol ${fmtDate(cur.followup_date)}`}{cur.refer_to && ` · Tujuan: ${cur.refer_to}`}</p>
        {cur.note && <p>{cur.note}</p>}
        {cur.referral && <dl className="rjk-ref">{REF_FIELDS.map(([k, l]) => cur.referral[k] ? <div key={k}><dt>{l}</dt><dd>{cur.referral[k]}</dd></div> : null)}</dl>}
        {cur.referral && <a className="btn" href={`/cetak/rujukan/${id}`} target="_blank" rel="noreferrer">Cetak surat rujukan</a>}
        {(() => { const x = d.dispositions.find(y => y.code === cur.disposition); return x?.bpjs ? <p className="muted small">Cara pulang e-Klaim: {x.bpjs} – {d.bpjs_cara_pulang[x.bpjs]} · SATUSEHAT dischargeDisposition: <code>{x.hl7}</code></p> : null; })()}
        {cur.disposition === 'mrs' && <Link className="btn primary" href={`/bed/permintaan?encounter=${id}`}>Lanjut ke Permintaan Bed</Link>}
        {d.type === 'RI' && cur.disposition !== 'mrs' && <p className="nc-callout">Pasien rawat inap: keputusan ini menandai <b>Rencana Pulang</b>. Pelepasan bed dilakukan perawat ruangan di Denah Bed.</p>}
      </section>}
      {!cur && <section className="ehr-card">
        <header><h3>Status Pasien</h3><small className="muted">Keputusan DPJP · terhubung ke worklist, SATUSEHAT & cara pulang e-Klaim</small></header>
        <ul className="checklist">{checks.map(([ok, label, tab]) => <li key={label} className={ok ? 'ok' : 'no'}>{ok ? <Check size={14} /> : <AlertTriangle size={14} />}<span>{label}</span>{!ok && tab && <button className="link" onClick={() => go(tab)}>Lengkapi</button>}</li>)}</ul>
        <div className="dispo-grid" role="radiogroup" aria-label="Status pasien">{d.dispositions.map(x => <button key={x.code} role="radio" aria-checked={f.disposition === x.code} disabled={!can.discharge}
          className={`dispo ${f.disposition === x.code ? 'on' : ''} ${x.code === 'meninggal' ? 'dark' : ''}`} onClick={() => setF(v => ({ ...v, disposition: x.code }))}><b>{x.label}</b><small>{x.desc}</small></button>)}</div>
        {opt && <div className="form-grid g3">
          {opt.code === 'kontrol' && <label>Tanggal kontrol<input type="date" value={f.followup_date} onChange={e => setF(v => ({ ...v, followup_date: e.target.value }))} /></label>}
          {opt.code === 'meninggal' && <><label>Waktu kematian<input type="datetime-local" value={f.death_at} max={nowLocal()} onChange={e => setF(v => ({ ...v, death_at: e.target.value }))} required /></label>
            <label className="span2">Sebab kematian (sebab langsung)<input value={f.death_cause} onChange={e => setF(v => ({ ...v, death_cause: e.target.value }))} placeholder="mis. Henti jantung e.c. infark miokard akut" required /></label></>}
          {isRefer && <><label className="span3">Fasilitas tujuan<input value={f.refer_to} onChange={e => setF(v => ({ ...v, refer_to: e.target.value }))} placeholder="Nama RS / FKRTL tujuan" /></label>
            {REF_FIELDS.map(([k, l, ph]) => <label key={k} className="span3">{l}<textarea rows={2} value={f.referral[k]} onChange={e => setRef(k, e.target.value)} placeholder={ph} /></label>)}</>}
          {needFinal && <label className="span3 chk"><input type="checkbox" checked={f.confirm_final_dx} onChange={e => setF(v => ({ ...v, confirm_final_dx: e.target.checked }))} /> Diagnosa utama <b>{primary.code} {primary.display}</b> saya tetapkan sebagai diagnosa akhir (final)</label>}
          {opt.closes && !dpjp && (isDoc ? <label className="span3 chk"><input type="checkbox" checked={f.assume_dpjp} onChange={e => setF(v => ({ ...v, assume_dpjp: e.target.checked }))} /> Saya DPJP utama pasien ini (dicatat di tim asuhan)</label>
            : <p className="span3 nc-callout">DPJP utama belum ditetapkan. Minta DPJP ditetapkan di Worklist › Kolaborasi sebelum menutup episode.</p>)}
          <label className="span3">Catatan<textarea rows={2} value={f.note} onChange={e => setF(v => ({ ...v, note: e.target.value }))} /></label>
        </div>}
        {opt?.code === 'meninggal' && <p className="nc-callout">Status Meninggal menandai data pasien sebagai meninggal dunia; pendaftaran baru untuk pasien ini akan diblokir.</p>}
        {opt?.code === 'mrs' && <p className="nc-callout">MRS tidak menutup episode; setelah disimpan Anda diarahkan ke Permintaan Bed.</p>}
        <div className="row end"><button className="btn primary" disabled={!can.discharge || !opt || busy || (opt.code === 'meninggal' && (!f.death_at || f.death_cause.trim().length < 3)) || (opt.closes && !dpjp && !f.assume_dpjp) || (needFinal && !f.confirm_final_dx) || !refOk} onClick={save}>Simpan status pasien</button></div>
        {!can.discharge && <p className="muted small">Penetapan status pasien hanya oleh dokter/DPJP.</p>}
      </section>}
    </div>
  );
}

/* ================= AI Assistant ================= */
const KIND = [['summary', 'Ringkasan SBAR'], ['cppt', 'Draf CPPT (SOAP)'], ['discharge', 'Draf resume pulang']];
export function AiDrawer({ id, toast, onClose, go }) {
  const [kind, setKind] = useState('summary');
  const [r, setR] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); setR(null); try { setR(await api(`/api/cws/encounters/${id}/ai`, 'POST', { kind })); } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); } };
  const fb = async ok => { try { await api(`/api/cws/ai/${r.id}`, 'POST', { accepted: ok }); toast('Terima kasih', 'Umpan balik tercatat'); } catch { /* abaikan */ } };
  const toCppt = async () => {
    const m = Object.fromEntries(['S', 'O', 'A', 'P'].map(k => [k.toLowerCase(), (r.text.match(new RegExp(`(?:^|\\n)\\s*\\**${k}\\**\\s*[:：]\\s*([\\s\\S]*?)(?=\\n\\s*\\**[SOAP]\\**\\s*[:：]|$)`)) || [])[1]?.trim() || '']));
    try { await api(`/api/cws/encounters/${id}/notes`, 'POST', { ...m, sign: false, ai_assisted: true }); fb(true); toast('Draf CPPT dibuat', 'Tinjau dan tandatangani di tab CPPT'); onClose(); go('cppt'); } catch (e) { toast('Gagal', e.message, 'danger'); }
  };
  return (
    <div className="ai-bg" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <aside className="ai-drawer" role="dialog" aria-label="AI Assistant">
        <header><h3><Bot size={18} /> AI Assistant Klinis</h3><button className="icon-btn" onClick={onClose} aria-label="Tutup"><X size={18} /></button></header>
        <p className="nc-callout warn small">Keluaran AI adalah <b>draf</b> berdasarkan data episode ini. Wajib ditinjau & ditandatangani PPA; tidak menggantikan penilaian klinis. Identitas pasien tidak dikirim.</p>
        <div className="seg">{KIND.map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l}</button>)}</div>
        <button className="btn primary block" onClick={run} disabled={busy}>{busy ? 'Menyusun…' : 'Buat draf'}</button>
        {r && <div className="ai-out"><pre>{r.text}</pre><small className="muted">Mesin: {r.engine}</small>
          <div className="row">{kind === 'cppt' && <button className="btn sm primary" onClick={toCppt}>Jadikan draf CPPT</button>}
            <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(r.text); toast('Disalin'); }}><ClipboardCopy size={14} /> Salin</button>
            <button className="icon-btn" title="Bermanfaat" onClick={() => fb(true)}><ThumbsUp size={15} /></button><button className="icon-btn" title="Tidak sesuai" onClick={() => fb(false)}><ThumbsDown size={15} /></button></div></div>}
      </aside>
    </div>
  );
}
