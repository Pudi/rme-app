'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtTime } from '@/lib/client';
import { Badge, Modal, useToast } from './ui';
import { useMe, useCan, ReadOnlyBadge } from './Shell';
import Notice from './Notice';

const STATUS = {
  PENDING_APPROVAL: ['warn', 'Menunggu persetujuan'], ISSUED: ['', 'Diterbitkan'], COMPLETED: ['ok', 'Selesai'],
  REJECTED: ['bad', 'Ditolak'], EXPIRED: ['gray', 'Kedaluwarsa'],
};
const DELIVERY = { email: 'Tautan email', phone: 'Tautan HP', in_person: 'Serah langsung' };

export default function RecoveryView() {
  const me = useMe();
  const { write: canWrite } = useCan('master.iam.recovery');
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [issued, setIssued] = useState(null);
  const load = useCallback(() => api('/api/recovery-cases').then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);

  async function act(c, action) {
    if (action === 'reject' && !confirm(`Tolak kasus #${c.id}?`)) return;
    try { const r = await api(`/api/recovery-cases/${c.id}/${action}`, 'POST'); if (action === 'approve') setIssued(r); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }

  return (
    <>
      <div className="top"><div>
        <h2 style={{ margin: 0 }}>Pemulihan Akun (Helpdesk)</h2>
        <div className="muted small">Kasus aktivasi/pemulihan yang diterbitkan petugas. Untuk membuat kasus baru, buka Pengguna → Aksi.</div>
      </div><ReadOnlyBadge code="master.iam.recovery" /></div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Kasus</th><th>Jenis</th><th>Penyampaian</th><th>Verifikasi identitas</th><th>Petugas</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={7} className="muted">Memuat…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={7} className="muted">Belum ada kasus.</td></tr>}
            {rows?.map(c => {
              const [kind, label] = STATUS[c.status] || ['gray', c.status];
              const canApprove = canWrite && c.status === 'PENDING_APPROVAL' && c.requested_by !== me.id && c.user_id !== me.id;
              return (
                <tr key={c.id}>
                  <td className="main-cell"><b>#{c.id} · {c.nama}</b> <span className="muted small">{c.username} · {fmtTime(c.created_at)}</span></td>
                  <td data-label="Jenis">{c.kind === 'ACTIVATION' ? 'Aktivasi' : 'Reset password'}</td>
                  <td data-label="Penyampaian">{DELIVERY[c.delivery]}</td>
                  <td data-label="Verifikasi" className="small wrap"><span>{c.verification_note}</span></td>
                  <td data-label="Petugas" className="small">{c.requested_by_nama}{c.approved_by_nama ? ` / disetujui ${c.approved_by_nama}` : ''}</td>
                  <td data-label="Status"><Badge kind={kind}>{label}</Badge></td>
                  <td className="actions">
                    {canApprove && <><button className="btn sm primary" onClick={() => act(c, 'approve')}>Setujui</button>{' '}<button className="btn sm danger" onClick={() => act(c, 'reject')}>Tolak</button></>}
                    {c.status === 'PENDING_APPROVAL' && !canApprove && <span className="muted small">Perlu petugas lain</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {issued && (
        <Modal title="Pemulihan diterbitkan" onClose={() => setIssued(null)} footer={<button className="btn primary" onClick={() => setIssued(null)}>Selesai</button>}>
          {issued.code ? <>
            <Notice type="info" title="Serahkan kode langsung kepada pemilik akun" message={`Hanya ditampilkan sekali. Berlaku ${issued.hours} jam.`} />
            <div className="code-box" style={{ marginTop: 12 }}>{issued.code}</div>
          </> : issued.devEcho ? <Notice type="warning" title="MODE UJI LOKAL" message={issued.devEcho} />
            : <Notice type={issued.sent ? 'success' : 'error'} title={issued.sent ? 'Tautan dikirim ke kanal terverifikasi' : 'Pengiriman gagal'} />}
        </Modal>
      )}
    </>
  );
}
