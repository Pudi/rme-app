'use client';
import { useState } from 'react';
import { api } from '@/lib/client';
import { Modal } from './ui';
import Notice from './Notice';

/* Pemulihan/aktivasi melalui Helpdesk (blueprint IV.B):
   petugas memverifikasi identitas sesuai SOP, sistem mengirim tautan/kode — user membuat password sendiri. */
export default function RecoveryCaseModal({ user, onClose, onDone }) {
  const activation = !user.activated;
  const [delivery, setDelivery] = useState(user.email_verified ? 'email' : user.phone_verified ? 'phone' : 'in_person');
  const [note, setNote] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true); setError('');
    try { setResult(await api('/api/recovery-cases', 'POST', { user_id: user.id, delivery, verification_note: note })); }
    catch (e) { setError(e.message); }
    setBusy(false);
  }

  if (result) {
    return (
      <Modal title={activation ? 'Aktivasi diterbitkan' : 'Pemulihan diterbitkan'} onClose={() => { onDone?.(); onClose(); }}
        footer={<button className="btn primary" onClick={() => { onDone?.(); onClose(); }}>Selesai</button>}>
        {result.pendingApproval ? (
          <Notice type="warning" title="Menunggu persetujuan petugas kedua" message="Akun ini memiliki hak administrator. Kasus harus disetujui petugas lain di menu Pemulihan Akun sebelum diterbitkan." />
        ) : result.code ? (<>
          <Notice type="info" title="Serahkan kode ini langsung kepada pemilik akun" message={`Hanya ditampilkan sekali. Berlaku ${result.hours} jam dan sekali pakai. Pemilik akun membuka halaman /reset-password, memasukkan kode, lalu membuat password sendiri.`} />
          <div className="code-box" style={{ marginTop: 12 }} aria-label="Kode aktivasi">{result.code}</div>
          <p className="muted small">Jangan mengirim kode melalui pesan pribadi atau menyimpannya. Jangan membantu membuatkan password.</p>
        </>) : result.devEcho ? (
          <Notice type="warning" title="MODE UJI LOKAL — tautan tidak benar-benar dikirim" message={result.devEcho} />
        ) : (
          <Notice type={result.sent ? 'success' : 'error'} title={result.sent ? 'Tautan dikirim' : 'Pengiriman gagal'}
            message={result.sent ? `Tautan ${activation ? 'aktivasi' : 'pemulihan'} dikirim ke ${delivery === 'email' ? 'email' : 'nomor HP'} terverifikasi, berlaku ${result.hours} jam.` : 'Coba lagi atau gunakan serah langsung.'} />
        )}
      </Modal>
    );
  }

  return (
    <Modal title={`${activation ? 'Aktivasi akun' : 'Pemulihan akun'}: ${user.nama}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || note.trim().length < 15} onClick={submit}>Terbitkan</button></>}>
      <p className="muted small">Petugas tidak menentukan atau mengetahui password. Pemilik akun membuat password sendiri melalui tautan/kode yang diterbitkan.</p>
      <label>Metode penyampaian</label>
      <div className="row col" role="radiogroup">
        {[['email', `Tautan ke email${user.email ? ` (${user.email})` : ''}`, user.email_verified],
          ['phone', `Tautan ke HP${user.phone ? ` (${user.phone})` : ''}`, user.phone_verified],
          ['in_person', 'Kode serah langsung (tatap muka di Helpdesk)', true]].map(([k, label, ok]) => (
          <label key={k} className="row" style={{ fontWeight: 400, margin: 0, opacity: ok ? 1 : .5 }}>
            <input type="radio" name="dlv" value={k} checked={delivery === k} disabled={!ok} onChange={() => setDelivery(k)} />
            {label}{!ok && ' — belum terverifikasi'}
          </label>
        ))}
      </div>
      <label htmlFor="vn">Catatan verifikasi identitas (wajib)</label>
      <textarea id="vn" rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="Mis.: Hadir langsung, dicocokkan dengan KTP dan ID card pegawai no. ..." />
      <p className="muted small">Akun dengan hak administrator memerlukan persetujuan petugas kedua.</p>
      {error && <div className="alert">{error}</div>}
    </Modal>
  );
}
