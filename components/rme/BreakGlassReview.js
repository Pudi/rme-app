'use client';
import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { BG_REASON, hm, dmy } from './common';

const RS = { pending: ['Menunggu review', 'st-wait'], appropriate: ['Sesuai', 'st-done'], flagged: ['Ditandai', 'st-cancel'] };
const ACT = { BG_START: 'Sesi dimulai', VIEW_ENCOUNTER_BG: 'Membuka episode', STATUS_CHANGE: 'Mengubah status', ASSIGN: 'Mengubah penugasan', BG_REVOKE: 'Sesi diakhiri', BG_REVIEW: 'Direview' };
/* Review akses darurat (BR-08, 11): daftar sesi, jejak aktivitas, hasil review — reviewer ≠ pemilik sesi */
export default function BreakGlassReview() {
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [d, setD] = useState(null);
  const [sel, setSel] = useState(null);
  const load = useCallback(() => api(`/api/rme/break-glass?status=${status}`).then(setD).catch(e => setD({ error: e.message })), [status]);
  useEffect(() => { load(); }, [load]);
  async function open(s) { setSel({ ...s, actions: await api(`/api/rme/break-glass/${s.session_id}`).catch(() => []), review_status: s.review_status === 'pending' ? '' : s.review_status, note: s.review_note || '' }); }
  async function save() {
    try { await api(`/api/rme/break-glass/${sel.session_id}`, 'POST', { action: 'review', review_status: sel.review_status, note: sel.note }); toast('Review disimpan'); setSel(null); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <div className="wl">
      <div className="rg-head"><div><h2>Review Akses Darurat</h2><p className="muted">Sesi Emergency Break Glass: siapa, pasien, alasan, durasi, dan aktivitas yang dilakukan.</p></div>
        <div className="seg">{[['pending', 'Menunggu'], ['flagged', 'Ditandai'], ['appropriate', 'Sesuai'], ['all', 'Semua']].map(([k, l]) => <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}</div></div>
      {!d ? <p className="muted">Memuat…</p> : d.error ? <p className="nc-callout warn">{d.error}</p> : !d.items.length ? <section className="bm-empty"><ShieldAlert size={34} /><h3>Tidak ada sesi</h3><p>Tidak ada sesi akses darurat pada kategori ini.</p></section> : (
        <div className="wl-list">
          <div className="wl-tr wl-th c-BG"><span>Waktu</span><span>Pengguna</span><span>Pasien</span><span>Alasan</span><span>Durasi</span><span>Review</span></div>
          {d.items.map(s => (
            <button key={s.session_id} type="button" className="wl-tr c-BG" onClick={() => open(s)}>
              <span data-label="Waktu">{dmy(s.started_at)} {hm(s.started_at)}</span>
              <span data-label="Pengguna"><b>{s.user_name}</b><small className="muted"> {s.user_group}</small></span>
              <span data-label="Pasien">{s.full_name}<small className="muted"> {s.mrn ? `RM ${s.mrn}` : ''}{s.encounter_number ? ` • ${s.encounter_number}` : ' • seluruh episode'}</small></span>
              <span data-label="Alasan">{BG_REASON[s.reason_code]}<small className="muted"> — {s.reason_text}</small></span>
              <span data-label="Durasi">{hm(s.started_at)}–{hm(s.revoked_at || s.expires_at)}{s.revoked_at ? ' (diakhiri)' : new Date(s.expires_at) > new Date() ? ' (aktif)' : ''} · {s.actions} aksi</span>
              <span data-label="Review"><span className={`wl-st ${RS[s.review_status][1]}`}>{RS[s.review_status][0]}</span>{s.reviewer_name && <small className="muted"> {s.reviewer_name}</small>}</span>
            </button>))}
        </div>)}
      {sel && <Modal title={`Review sesi ${sel.user_name}`} onClose={() => setSel(null)} footer={d.can?.review ? <><button className="btn" onClick={() => setSel(null)}>Tutup</button><button className="btn primary" disabled={!sel.review_status} onClick={save}>Simpan review</button></> : <button className="btn" onClick={() => setSel(null)}>Tutup</button>}>
        <dl className="wl-dl"><dt>Pasien</dt><dd>{sel.full_name} {sel.mrn ? `(RM ${sel.mrn})` : ''}</dd><dt>Alasan</dt><dd>{BG_REASON[sel.reason_code]} — {sel.reason_text}</dd>
          <dt>Waktu</dt><dd>{dmy(sel.started_at)} {hm(sel.started_at)} → {hm(sel.revoked_at || sel.expires_at)}</dd><dt>IP</dt><dd>{sel.client_ip || '-'}</dd></dl>
        <h4 className="wl-sec">Aktivitas</h4>
        <ol className="nc-timeline">{sel.actions.map((a, i) => <li key={i}><span className="dot" aria-hidden="true" /><div><b>{ACT[a.action] || a.action}</b>{a.encounter_number ? ` • ${a.encounter_number}` : ''}<div className="muted small">{hm(a.occurred_at)} WIB • {a.outcome}</div></div></li>)}</ol>
        {d.can?.review && <>
          <h4 className="wl-sec">Hasil review</h4>
          <div className="bm-choices"><button type="button" className={sel.review_status === 'appropriate' ? 'on' : ''} onClick={() => setSel({ ...sel, review_status: 'appropriate' })}>Sesuai kebutuhan darurat</button>
            <button type="button" className={sel.review_status === 'flagged' ? 'on' : ''} onClick={() => setSel({ ...sel, review_status: 'flagged' })}>Tandai untuk tindak lanjut</button></div>
          <label htmlFor="rv-n">Catatan{sel.review_status === 'flagged' ? ' *' : ''}</label><textarea id="rv-n" rows={3} value={sel.note} onChange={e => setSel({ ...sel, note: e.target.value })} /></>}
      </Modal>}
    </div>
  );
}
