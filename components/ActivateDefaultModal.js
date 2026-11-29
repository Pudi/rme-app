'use client';
import { useState } from 'react';
import { api } from '@/lib/client';
import { Modal, useToast } from './ui';
import Notice from './Notice';

/* Aktivasi / reset ke password default. Password default tidak ditampilkan di layar
   (disampaikan sesuai SOP); user wajib menggantinya saat login pertama. */
export default function ActivateDefaultModal({ user, onClose, onDone }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const reset = user.activated;

  async function go() {
    setBusy(true);
    try { setDone(await api(`/api/users/${user.id}/activate-default`, 'POST')); onDone?.(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
    setBusy(false);
  }

  if (done) {
    return (
      <Modal title={done.activation ? 'Akun diaktivasi' : 'Password direset'} onClose={onClose}
        footer={<button className="btn primary" onClick={onClose}>Selesai</button>}>
        <Notice type="success" title={`${user.nama} (${user.username})`}
          message={`User sekarang dapat login dengan password default. Saat login pertama user wajib membuat password baru. Password default berlaku ${done.validDays} hari.`} />
        <p className="muted small" style={{ marginTop: 10 }}>
          {user.email ? `Setelah itu, lupa password dapat diverifikasi lewat email ${user.email}.` : 'User belum memiliki email — tambahkan email agar fitur lupa password dapat dipakai.'}
        </p>
      </Modal>
    );
  }
  return (
    <Modal title={reset ? `Reset password: ${user.nama}` : `Aktivasi akun: ${user.nama}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={go}>{reset ? 'Reset ke password default' : 'Aktivasi'}</button></>}>
      <p>{reset ? 'Password user saat ini akan diganti dengan password default dan semua sesinya diakhiri.' : 'Akun akan diaktifkan dengan password default.'}</p>
      <ul className="small" style={{ paddingLeft: 18 }}>
        <li>User login dengan username/NIP dan password default rumah sakit.</li>
        <li>Saat login pertama, user <b>wajib</b> mengganti password.</li>
        <li>Password default kedaluwarsa dalam 7 hari bila belum diganti.</li>
      </ul>
    </Modal>
  );
}
