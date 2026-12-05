'use client';
import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Bot, Check, ClipboardCopy, Route, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { api, fmtTime, fmtDate } from '@/lib/client';

/* ================= Status Pasien ================= */
export function Discharge({ d, id, reload, toast, can, go }) {
  const cur = d.discharge && !d.discharge.revoked_at ? d.discharge : null;
  const [f, setF] = useState({ disposition: '', note: '', followup_date: '', refer_to: '' });
  const [busy, setBusy] = useState(false);
  const opt = d.dispositions.find(x => x.code === f.disposition);
  const primary = d.diagnoses.find(x => x.rank === 'primary');
  const checks = [
    [!!primary, 'Diagnosa utama ICD-10', 'dx'], [!d.critical.length, 'Nilai kritis sudah dikonfirmasi', 'pen'],
    [d.notes.some(n => n.status === 'signed'), 'CPPT/asesmen bertanda tangan', 'cppt'],
    [!d.prescriptions.some(p => p.status === 'ordered' && p.kind !== 'pulang'), 'Resep terverifikasi farmasi', 'rx'],
    [!d.orders.some(o => ['ordered', 'accepted', 'in_progress'].includes(o.status)), 'Tidak ada order penunjang berjalan (boleh berlanjut)', 'pen'],
  ];
  async function save() {
    setBusy(true);
    try { const r = await api(`/api/cws/encounters/${id}/discharge`, 'POST', f); toast('Status pasien disimpan', r.warnings?.join(' · ') || '', r.warnings?.length ? 'warn' : 'ok'); reload(); if (r.next) window.location.href = r.next; }
    catch (e) { toast('Gagal', e.message, 'danger'); if (e.code === 'CWS-DX') go('dx'); } finally { setBusy(false); }
  }
  async function revoke() { const reason = prompt('Alasan membatalkan status pasien:'); if (!reason) return; try { await api(`/api/cws/encounters/${id}/discharge`, 'DELETE', { reason }); toast('Status dibatalkan'); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  return (
    <div className="ehr-stack">
      {cur && <section className="ehr-card done-card">
        <header><h3><Check size={18} /> {d.dispositions.find(x => x.code === cur.disposition)?.label}</h3>{can.discharge && <button className="btn sm danger" onClick={revoke}>Batalkan status</button>}</header>
        <p className="small">Ditetapkan {cur.decided_by_name} · {fmtTime(cur.decided_at)}{cur.followup_date && ` · Kontrol ${fmtDate(cur.followup_date)}`}{cur.refer_to && ` · Tujuan: ${cur.refer_to}`}</p>
        {cur.note && <p>{cur.note}</p>}
        {(() => { const x = d.dispositions.find(y => y.code === cur.disposition); return x?.bpjs ? <p className="muted small">Cara pulang e-Klaim: {x.bpjs} – {d.bpjs_cara_pulang[x.bpjs]} · SATUSEHAT dischargeDisposition: <code>{x.hl7}</code></p> : null; })()}
        {cur.disposition === 'mrs' && <Link className="btn primary" href="/bed/permintaan">Lanjut ke Permintaan Bed</Link>}
        {d.type === 'RI' && cur.disposition !== 'mrs' && <p className="nc-callout">Pasien rawat inap: keputusan ini menandai <b>Rencana Pulang</b>. Pelepasan bed dilakukan perawat ruangan di Denah Bed.</p>}
      </section>}
      {!cur && <section className="ehr-card">
        <header><h3>Status Pasien</h3><small className="muted">Keputusan DPJP · terhubung ke worklist, SATUSEHAT & cara pulang e-Klaim</small></header>
        <ul className="checklist">{checks.map(([ok, label, tab]) => <li key={label} className={ok ? 'ok' : 'no'}>{ok ? <Check size={14} /> : <AlertTriangle size={14} />}<span>{label}</span>{!ok && <button className="link" onClick={() => go(tab)}>Lengkapi</button>}</li>)}</ul>
        <div className="dispo-grid" role="radiogroup" aria-label="Status pasien">{d.dispositions.map(x => <button key={x.code} role="radio" aria-checked={f.disposition === x.code} disabled={!can.discharge}
          className={`dispo ${f.disposition === x.code ? 'on' : ''} ${x.code === 'meninggal' ? 'dark' : ''}`} onClick={() => setF(v => ({ ...v, disposition: x.code }))}><b>{x.label}</b><small>{x.desc}</small></button>)}</div>
        {opt && <div className="form-grid g3">
          {opt.code === 'kontrol' && <label>Tanggal kontrol<input type="date" value={f.followup_date} onChange={e => setF(v => ({ ...v, followup_date: e.target.value }))} /></label>}
          {['dirujuk', 'pindah_rs'].includes(opt.code) && <label className="span2">Fasilitas tujuan<input value={f.refer_to} onChange={e => setF(v => ({ ...v, refer_to: e.target.value }))} placeholder="Nama RS / FKRTL tujuan" /></label>}
          <label className="span3">Catatan<textarea rows={2} value={f.note} onChange={e => setF(v => ({ ...v, note: e.target.value }))} /></label>
        </div>}
        {opt?.code === 'mrs' && <p className="nc-callout">MRS tidak menutup episode; setelah disimpan Anda diarahkan ke Permintaan Bed.</p>}
        <div className="row end"><button className="btn primary" disabled={!can.discharge || !opt || busy} onClick={save}>Simpan status pasien</button></div>
        {!can.discharge && <p className="muted small">Penetapan status pasien hanya oleh dokter/DPJP.</p>}
      </section>}
    </div>
  );
}

/* ================= Clinical Pathway ================= */
const PROF = { dokter: 'Dokter', perawat: 'Perawat', gizi: 'Gizi', fisio: 'Fisioterapi', farmasi: 'Farmasi', bidan: 'Bidan' };
export function Pathways({ d, id, reload, toast, can }) {
  const [vr, setVr] = useState(null);
  const start = async p => { try { await api(`/api/cws/encounters/${id}/pathways`, 'POST', { pathway_id: p.id }); toast('Clinical pathway dimulai', p.name); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const check = async (ep, a, body) => { try { await api(`/api/cws/encounter-pathways/${ep.id}`, 'POST', { activity_id: a.id, ...body }); setVr(null); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const end = async (ep, action) => { const reason = action === 'stop' ? prompt('Alasan keluar dari pathway (variance):') : ''; if (action === 'stop' && !reason) return; try { await api(`/api/cws/encounter-pathways/${ep.id}`, 'POST', { action, reason }); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const arrival = d.encounter.arrival_at ? new Date(d.encounter.arrival_at) : new Date();
  const today = Math.max(1, Math.floor((Date.now() - arrival) / 864e5) + 1);
  return (
    <div className="ehr-stack">
      {d.pathway_suggestions.length > 0 && <section className="ehr-card"><header><h3>Pathway sesuai diagnosa utama</h3></header>
        {d.pathway_suggestions.map(p => <div key={p.id} className="row between"><span><Route size={15} /> <b>{p.name}</b> <small className="muted">v{p.version} · LOS {p.target_los} hari</small></span>
          {can.cppt && <button className="btn sm primary" onClick={() => start(p)}>Mulai pathway</button>}</div>)}</section>}
      {d.pathways.map(ep => {
        const days = [...new Set(ep.activities.map(a => a.day_no))].sort((a, b) => a - b);
        const done = ep.activities.filter(a => a.done).length, varc = ep.activities.filter(a => a.variance).length;
        return <section key={ep.id} className="ehr-card">
          <header><h3>{ep.name} <small className="muted">v{ep.version}</small></h3><span className={`wl-st ${ep.status === 'active' ? 'st-serve' : 'st-done'}`}>{{ active: 'Berjalan', completed: 'Tuntas', stopped: 'Dihentikan' }[ep.status]}</span></header>
          <div className="prog"><i style={{ width: `${(done / Math.max(1, ep.activities.length)) * 100}%` }} /></div>
          <p className="small muted">{done}/{ep.activities.length} aktivitas · {varc} variance · hari rawat ke-{today} dari target {ep.target_los}{today > ep.target_los && <b className="bad-txt"> · melewati LOS target</b>}{ep.stop_reason && ` · ${ep.stop_reason}`}</p>
          <div className="cp-days">{days.map(day => <div key={day} className={`cp-day ${day === today ? 'today' : ''}`}><h4>Hari {day}</h4>
            {ep.activities.filter(a => a.day_no === day).map(a => <div key={a.id} className={`cp-act ${a.done ? 'done' : ''} ${a.variance ? 'var' : ''}`}>
              <label className="check"><input type="checkbox" checked={!!a.done} disabled={!can.cppt || ep.status !== 'active'} onChange={e => check(ep, a, { done: e.target.checked })} />
                <span><small className="pill-mini">{PROF[a.profession] || a.profession}</small> {a.activity}</span></label>
              {a.variance && <small className="warn-txt">Variance: {a.variance_reason}</small>}
              {can.cppt && ep.status === 'active' && !a.done && !a.variance && <button className="link" onClick={() => setVr({ ep, a, reason: '' })}>Variance</button>}
            </div>)}</div>)}</div>
          {can.cppt && ep.status === 'active' && <div className="row end"><button className="btn sm" onClick={() => end(ep, 'stop')}>Keluar dari pathway</button><button className="btn sm primary" onClick={() => end(ep, 'complete')}>Tandai tuntas</button></div>}
        </section>;
      })}
      {!d.pathways.length && !d.pathway_suggestions.length && <section className="ehr-card"><p className="muted">Tidak ada clinical pathway aktif yang cocok dengan diagnosa utama. Pathway disusun & disahkan di menu <b>Clinical Pathway</b>.</p></section>}
      {vr && <div className="modal-bg" onMouseDown={e => e.target === e.currentTarget && setVr(null)}><div className="modal" role="dialog" aria-label="Variance"><h3>Catat variance</h3><p className="small">{vr.a.activity}</p>
        <label>Alasan (pasien/klinisi/sistem)<textarea rows={3} value={vr.reason} onChange={e => setVr(v => ({ ...v, reason: e.target.value }))} /></label>
        <div className="row end"><button className="btn" onClick={() => setVr(null)}>Batal</button><button className="btn primary" onClick={() => check(vr.ep, vr.a, { variance: true, variance_reason: vr.reason })}>Simpan</button></div></div></div>}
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
