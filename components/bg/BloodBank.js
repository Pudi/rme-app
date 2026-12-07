'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertOctagon, CheckCircle2, ClipboardCheck, Droplet, ExternalLink, FlaskConical, PackageCheck, Plus, RefreshCw, Search, Send, Undo2, XCircle } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useRealtime } from '@/lib/realtime-client';
import { COMPONENT, BLOOD_PRIORITY, BLOOD_STATUS, UNIT_STATUS, REGULATIONS } from '@/lib/bg-const';
import { Pill, Steps, Field, Empty, bloodType, fmt, fmtD, ago, ageSex, loc, useBusy } from './common';

/* Worklist Bank Darah (TTD): terima sampel → periksa golongan → uji silang per kantong → serah terima ke ruangan. Hasil langsung tampil di EHR peminta. */
const PRIO_MAP = Object.fromEntries(Object.entries(BLOOD_PRIORITY).map(([k, v]) => [k, [v[0], v[2]]]));
const STEP = ['Permintaan', 'Sampel', 'Uji silang', 'Siap', 'Di ruangan', 'Transfusi', 'Selesai'];
const stepOf = r => ({ requested: r.sample_taken_at ? 1 : 0, received: 2, processing: 2, ready: 3, issued: 4, transfusing: 5, completed: 7, rejected: 1, cancelled: 0 }[r.status] ?? 0);
const SEG = [['open', 'Perlu diproses'], ['ward', 'Di ruangan'], ['done', 'Selesai (14 hr)'], ['all', 'Semua']];

export default function BloodBank() {
  const toast = useToast();
  const [status, setStatus] = useState('open');
  const [term, setTerm] = useState('');
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => api(`/api/bg/blood?status=${status}&q=${encodeURIComponent(term)}`, 'GET', undefined, { background: true }).then(setD).catch(e => setD({ rows: [], counts: {}, error: e.message })), [status, term]);
  useEffect(() => { const t = setTimeout(load, term ? 300 : 0); return () => clearTimeout(t); }, [load, term]);
  useRealtime(['orders'], () => { if (!document.hidden) load(); }, { wait: 800 });
  const row = useMemo(() => d?.rows?.find(r => r.id === open), [d, open]);
  const c = d?.counts || {};
  const urgent = (d?.rows || []).filter(r => ['cito', 'darurat'].includes(r.priority) && ['requested', 'received', 'processing'].includes(r.status)).length;
  return (
    <div className="wl bg-desk">
      <div className="rg-head"><div><h2><Droplet size={22} /> Bank Darah</h2><p className="muted">Permintaan darah dari EHR masuk real-time. Hasil uji silang & serah terima langsung tampil di EHR ruangan; monitoring transfusi dicatat perawat di EHR.</p></div>
        <button className="btn" onClick={load}><RefreshCw size={15} /> Perbarui</button></div>
      {d?.error && <p className="bg-note warn">{d.error}</p>}
      <div className="um-kpi bg-kpi">
        <div className={`um-k${urgent ? ' bad pulse' : ''}`}><span>Cito / darurat</span><b>{urgent}</b></div>
        <div className="um-k warn"><span>Permintaan baru</span><b>{c.requested || 0}</b></div>
        <div className="um-k"><span>Uji silang</span><b>{(c.received || 0) + (c.processing || 0)}</b></div>
        <div className="um-k ok"><span>Siap diambil</span><b>{c.ready || 0}</b></div>
        <div className="um-k"><span>Di ruangan</span><b>{(c.issued || 0) + (c.transfusing || 0)}</b></div>
        <div className={`um-k${d?.reactions_30d ? ' bad' : ''}`}><span>Reaksi 30 hari</span><b>{d?.reactions_30d ?? 0}</b></div>
      </div>
      <div className="row wl-filters">
        <div className="seg">{SEG.map(([k, l]) => <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}</div>
        <div className="search-box grow"><Search size={15} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari nama, No. RM, No. permintaan…" /></div>
      </div>
      {!d ? <div className="bg-skel"><span /><span /><span /></div> : !d.rows.length ? <Empty icon={Droplet} title="Tidak ada permintaan">Permintaan baru dari dokter akan muncul otomatis.</Empty>
        : <ul className="bg-wl">{d.rows.map((r, i) => <li key={r.id} style={{ '--i': i }}>
          <button type="button" className={`bg-wl-c p-${r.priority} s-${r.status}`} onClick={() => setOpen(r.id)}>
            <div className="bg-wl-h"><span className="bg-wl-pt"><b>{r.full_name}</b><small>{r.mrn || '-'} · {ageSex(r)} · {loc(r)}</small></span>
              <span className="bg-req-p"><Pill map={PRIO_MAP} v={r.priority} /><Pill map={BLOOD_STATUS} v={r.status} /></span></div>
            <div className="bg-wl-m"><span className="bg-abo-b">{bloodType(r.lab_abo || r.abo, r.lab_rh || r.rh)}</span>
              <b>{r.components.map(x => `${COMPONENT[x.code]?.short} ${x.units}`).join(' + ')} kantong</b>
              <small>{r.number} · {r.requester_name} · {ago(r.created_at)}{r.needed_at ? ` · dibutuhkan ${fmt(r.needed_at)}` : ''}</small></div>
            {!['cancelled'].includes(r.status) && <Steps steps={STEP} at={stepOf(r)} bad={r.status === 'rejected'} />}
            {r.units.some(u => u.reaction && u.reaction !== 'none') && <p className="bg-note bad small"><AlertOctagon size={14} /> Reaksi transfusi dilaporkan</p>}
          </button></li>)}</ul>}
      <p className="bg-reg"><FlaskConical size={13} /> {REGULATIONS.blood.join(' · ')}</p>
      {row && <BankPanel r={row} canWrite={d.can_write} toast={toast} onClose={() => setOpen(null)} onDone={load} />}
    </div>
  );
}

function BankPanel({ r, canWrite, toast, onClose, onDone }) {
  const [mode, setMode] = useState(null); // receive | reject | unit | issue | return
  const [busy, run] = useBusy();
  const act = (body, msg) => run(async () => {
    try { const res = await api(`/api/bg/blood/${r.id}`, 'POST', body); toast('Tersimpan', msg, 'ok'); if (res?.warning) toast('Perhatian', res.warning, 'warn'); setMode(null); onDone(); return true; }
    catch (e) { if (e.data?.code === 'BG-FULL' && confirm(`${e.message}\nTetap tambahkan kantong cadangan?`)) return act({ ...body, confirm_extra: true }, msg); toast('Belum tersimpan', e.message, 'warn'); return false; }
  });
  const closed = ['completed', 'cancelled', 'rejected'].includes(r.status);
  const ready = r.units.filter(u => u.status === 'ready');
  const canXm = r.status !== 'requested' || r.priority === 'darurat';
  const pending = r.components.map(c => ({ ...c, have: r.units.filter(u => u.component === c.code && !['returned', 'discarded'].includes(u.status)).length }));
  return (
    <Modal wide title={<span className="bg-mt"><span className="bg-mt-ic blood"><Droplet size={18} /></span>{r.number}</span>} onClose={onClose}
      footer={canWrite && !closed ? <div className="bg-bank-a">
        {r.status === 'requested' && <><button className="btn dc-ghost-d" onClick={() => setMode('reject')}><XCircle size={15} /> Tolak sampel</button>
          <button className="btn primary" onClick={() => setMode('receive')}><ClipboardCheck size={15} /> Terima sampel</button></>}
        {r.status === 'received' && <button className="btn dc-ghost-d" onClick={() => setMode('reject')}><XCircle size={15} /> Tolak sampel</button>}
        {canXm && ['requested', 'received', 'processing', 'ready', 'issued', 'transfusing'].includes(r.status) && <button className={`btn${r.status === 'requested' ? '' : ' primary'}`} onClick={() => setMode('unit')}><Plus size={15} /> Uji silang kantong</button>}
        {ready.length > 0 && <button className="btn primary bg-go blood" onClick={() => setMode('issue')}><Send size={15} /> Serahkan {ready.length} kantong</button>}
      </div> : undefined}>
      <div className="bg-form">
        <div className="bg-pt"><div><b>{r.full_name}</b><small>{r.mrn || '-'} · {ageSex(r)} · {r.encounter_number} · {loc(r)}</small></div>
          <Link className="btn sm" href={`/rme/ehr/${r.encounter_id}#bg`} target="_blank"><ExternalLink size={14} /> EHR</Link></div>
        <Steps steps={STEP} at={stepOf(r)} bad={r.status === 'rejected'} />
        <div className="bg-facts">
          <div className="bg-fact"><Droplet size={16} /><span><small>Golongan pasien</small><b className="bg-abo-b">{bloodType(r.lab_abo || r.abo, r.lab_rh || r.rh)}</b> {r.lab_abo ? 'hasil Bank Darah' : r.abo ? 'dari peminta (belum diperiksa)' : 'belum diketahui'}</span></div>
          <div className={`bg-fact ${['cito', 'darurat'].includes(r.priority) ? 'bad' : 'mute'}`}><AlertOctagon size={16} /><span><small>Prioritas</small>{BLOOD_PRIORITY[r.priority][0]} — {BLOOD_PRIORITY[r.priority][1]}{r.needed_at ? ` · ${fmt(r.needed_at)}` : ''}</span></div>
          <div className={`bg-fact ${r.consent_ref?.ok ? 'ok' : 'warn'}`}><CheckCircle2 size={16} /><span><small>Persetujuan transfusi</small>{r.consent_ref?.ok ? 'Valid (DCMS)' : 'Belum valid — diingatkan saat serah terima'}</span></div>
        </div>
        {r.emergency_reason && <p className="bg-note bad small">Darurat: {r.emergency_reason}</p>}
        <dl className="bg-dl">
          <dt>Indikasi</dt><dd>{r.indication}</dd>
          {r.diagnosis && <><dt>Diagnosis</dt><dd>{r.diagnosis}</dd></>}
          <dt>Lab pra-transfusi</dt><dd>{Object.entries(r.pre_lab || {}).filter(([, x]) => x?.v != null).map(([k, x]) => `${k.toUpperCase()} ${x.v}${x.src === 'manual' ? ' (manual)' : ''}`).join(' · ') || '—'}</dd>
          <dt>Riwayat</dt><dd>{[r.history?.prev_transfusion ? 'pernah transfusi' : 'belum pernah transfusi', r.history?.prev_reaction ? `pernah reaksi${r.history.reaction_note ? ` (${r.history.reaction_note})` : ''}` : null, r.history?.pregnancy ? `kehamilan: ${r.history.pregnancy}` : null].filter(Boolean).join(' · ')}</dd>
          <dt>Peminta</dt><dd>{r.requester_name} · {fmt(r.created_at)}</dd>
          {r.sample_taken_at && <><dt>Sampel</dt><dd>Diambil {fmt(r.sample_taken_at)}{r.sample_taken_by_name ? ` oleh ${r.sample_taken_by_name}` : ''}{r.received_by_name ? ` · diterima ${r.received_by_name}` : ''}</dd></>}
          {r.lab_note && <><dt>Catatan lab</dt><dd className="warn">{r.lab_note}</dd></>}
          {r.reject_reason && <><dt>Ditolak</dt><dd className="bad">{r.reject_reason}</dd></>}
        </dl>
        <h5 className="bg-sub">Kantong <small>{pending.map(p => `${COMPONENT[p.code]?.short} ${p.have}/${p.units}`).join(' · ')}</small></h5>
        {!r.units.length ? <p className="small muted">Belum ada kantong. {r.status === 'requested' && r.priority !== 'darurat' ? 'Terima sampel & periksa golongan darah terlebih dahulu.' : ''}</p>
          : <ul className="bg-units">{r.units.map(u => <li key={u.id} className={`u-${u.status}${u.reaction && u.reaction !== 'none' ? ' rx' : ''}`}>
            <div className="bg-unit-h"><span className="bg-bag" aria-hidden="true"><Droplet size={15} /></span>
              <div><b>{COMPONENT[u.component]?.short} · {u.bag_no}</b><small>{bloodType(u.abo, u.rh)} · {u.volume_ml || '-'} ml · ED {fmtD(u.expiry_date)} · {u.crossmatch === 'compatible' ? 'kompatibel' : u.crossmatch === 'not_done' ? 'tanpa uji silang (darurat)' : 'INKOMPATIBEL'}{u.crossmatch_by_name ? ` · ${u.crossmatch_by_name}` : ''}</small>
                {u.ward_receiver && <small>Diserahkan {fmt(u.issued_at)} ke {u.ward_receiver}</small>}
                {u.return_reason && <small className="muted">{u.return_reason}</small>}
                {u.reaction && u.reaction !== 'none' && <small className="bad">Reaksi {u.reaction === 'severe' ? 'berat' : 'ringan'}: {u.reaction_signs.join(', ')}</small>}</div>
              <Pill map={UNIT_STATUS} v={u.status} /></div>
            {canWrite && ['ready', 'issued'].includes(u.status) && <div className="bg-req-a"><button className="btn sm dc-ghost-d" onClick={() => setMode({ ret: u })}><Undo2 size={14} /> Kembalikan / musnahkan</button></div>}
          </li>)}</ul>}
      </div>
      {mode === 'receive' && <Receive r={r} busy={busy} onClose={() => setMode(null)} onSave={b => act({ action: 'receive', ...b }, 'Sampel diterima & golongan darah tercatat.')} />}
      {mode === 'reject' && <Reason title="Tolak sampel" label="Alasan penolakan" ph="Mis. label tidak lengkap, hemolisis, volume kurang" busy={busy} onClose={() => setMode(null)} onSave={reason => act({ action: 'reject', reason }, 'Peminta diberi notifikasi untuk sampel ulang.')} danger />}
      {mode === 'unit' && <UnitForm r={r} busy={busy} onClose={() => setMode(null)} onSave={b => act({ action: 'crossmatch', ...b }, `Kantong ${b.bag_no} tercatat.`)} />}
      {mode === 'issue' && <Issue units={ready} busy={busy} onClose={() => setMode(null)} onSave={b => act({ action: 'issue', ...b }, 'Serah terima tercatat — ruangan diberi notifikasi.')} />}
      {mode?.ret && <Reason title={`Kembalikan ${mode.ret.bag_no}`} label="Alasan" ph="Mis. transfusi ditunda > 30 menit, kantong rusak" busy={busy} onClose={() => setMode(null)} discard
        onSave={(reason, discard) => act({ action: 'return', unit_id: mode.ret.id, reason, discard }, discard ? 'Kantong dimusnahkan.' : 'Kantong dikembalikan ke stok.')} />}
    </Modal>
  );
}

const AboPick = ({ abo, rh, onChange }) => (
  <div className="bg-abo">{['A', 'B', 'AB', 'O'].map(a => <button key={a} type="button" className={abo === a ? 'on' : ''} onClick={() => onChange(a, rh)}>{a}</button>)}
    <span className="bg-abo-sep" />{[['POS', 'Rh +'], ['NEG', 'Rh −']].map(([k, l]) => <button key={k} type="button" className={rh === k ? 'on' : ''} onClick={() => onChange(abo, k)}>{l}</button>)}</div>
);

function Receive({ r, busy, onClose, onSave }) {
  const [f, setF] = useState({ identity_ok: false, lab_abo: '', lab_rh: '', note: '' });
  const diff = r.abo && f.lab_abo && (r.abo !== f.lab_abo || (r.rh && f.lab_rh && r.rh !== f.lab_rh));
  return <Modal title="Terima sampel" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={!f.identity_ok || !f.lab_abo || !f.lab_rh || busy} onClick={() => onSave(f)}>Terima</button></>}>
    <div className="bg-form">
      <label className="bg-chk big"><input type="checkbox" checked={f.identity_ok} onChange={e => setF({ ...f, identity_ok: e.target.checked })} /><span><b>Identitas sampel = formulir</b><small>Nama, tanggal lahir/No. RM, tanggal & paraf pengambil sampel sesuai</small></span></label>
      <Field label="Golongan darah pasien (hasil periksa)" req><AboPick abo={f.lab_abo} rh={f.lab_rh} onChange={(a, h) => setF({ ...f, lab_abo: a, lab_rh: h })} /></Field>
      {diff && <p className="bg-note bad small"><AlertOctagon size={14} /> Berbeda dengan golongan yang ditulis peminta ({bloodType(r.abo, r.rh)}). Periksa ulang; peminta akan diberi notifikasi.</p>}
      <Field label="Catatan"><input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="opsional" /></Field>
    </div></Modal>;
}

function UnitForm({ r, busy, onClose, onSave }) {
  const left = r.components.find(c => r.units.filter(u => u.component === c.code && !['returned', 'discarded'].includes(u.status)).length < c.units) || r.components[0];
  const pAbo = r.lab_abo || r.abo; const pRh = r.lab_rh || r.rh;
  const [f, setF] = useState({ component: left.code, bag_no: '', abo: pAbo || (r.priority === 'darurat' ? 'O' : ''), rh: pRh || (r.priority === 'darurat' ? 'NEG' : ''), volume_ml: COMPONENT[left.code]?.vol || '', expiry_date: '', source: 'UTD PMI', crossmatch: 'compatible', method: 'Gel', rh_reason: '' });
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const rhWarn = pRh === 'NEG' && f.rh === 'POS' && ['PRC', 'PRC_LD', 'WE', 'WB'].includes(f.component);
  const ok = f.bag_no.trim() && f.abo && f.rh && f.expiry_date && (!rhWarn || f.rh_reason.trim());
  return <Modal title="Uji silang kantong" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={!ok || busy} onClick={() => onSave(f)}><PackageCheck size={15} /> Simpan kantong</button></>}>
    <div className="bg-form">
      {!pAbo && <p className="bg-note warn small">Golongan pasien belum diperiksa — untuk darurat hanya sel darah merah golongan O yang dapat dikeluarkan.</p>}
      <Field label="Komponen"><div className="seg bg-seg">{r.components.map(c => <button key={c.code} type="button" className={f.component === c.code ? 'on' : ''} onClick={() => { set('component', c.code); set('volume_ml', COMPONENT[c.code]?.vol || ''); }}>{COMPONENT[c.code]?.short}</button>)}</div></Field>
      <div className="bg-grid2">
        <Field label="No. kantong" req><input value={f.bag_no} onChange={e => set('bag_no', e.target.value.toUpperCase())} placeholder="Pindai / ketik" autoFocus /></Field>
        <Field label="Kedaluwarsa" req><input type="date" value={f.expiry_date} onChange={e => set('expiry_date', e.target.value)} /></Field>
      </div>
      <Field label="Golongan kantong" req><AboPick abo={f.abo} rh={f.rh} onChange={(a, h) => setF(x => ({ ...x, abo: a, rh: h }))} /></Field>
      {rhWarn && <Field label="Alasan Rh+ untuk pasien Rh− (persetujuan dokter)" req><input value={f.rh_reason} onChange={e => set('rh_reason', e.target.value)} /></Field>}
      <div className="bg-grid3">
        <Field label="Volume (ml)"><input inputMode="numeric" value={f.volume_ml} onChange={e => set('volume_ml', e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Asal"><input value={f.source} onChange={e => set('source', e.target.value)} /></Field>
        <Field label="Metode"><select value={f.method} onChange={e => set('method', e.target.value)}>{['Gel', 'Tabung', 'Mikroplat'].map(m => <option key={m}>{m}</option>)}</select></Field>
      </div>
      <Field label="Hasil uji silang"><div className="seg bg-seg">{[['compatible', 'Kompatibel'], ['incompatible', 'Inkompatibel'], ...(r.priority === 'darurat' ? [['not_done', 'Tanpa uji silang (darurat)']] : [])].map(([k, l]) => <button key={k} type="button" className={f.crossmatch === k ? 'on' : ''} onClick={() => set('crossmatch', k)}>{l}</button>)}</div></Field>
      {f.crossmatch === 'incompatible' && <p className="small muted">Kantong inkompatibel dicatat & otomatis dikembalikan (tidak dikeluarkan).</p>}
    </div></Modal>;
}

function Issue({ units, busy, onClose, onSave }) {
  const [sel, setSel] = useState(units.map(u => u.id)); const [recv, setRecv] = useState(''); const [chk, setChk] = useState(false);
  return <Modal title="Serah terima ke ruangan" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={!sel.length || !recv.trim() || !chk || busy} onClick={() => onSave({ unit_ids: sel, ward_receiver: recv })}><Send size={15} /> Serahkan</button></>}>
    <div className="bg-form">
      {units.map(u => <label key={u.id} className="bg-chk"><input type="checkbox" checked={sel.includes(u.id)} onChange={e => setSel(e.target.checked ? [...sel, u.id] : sel.filter(x => x !== u.id))} /><span><b>{COMPONENT[u.component]?.short} · {u.bag_no}</b><small>{bloodType(u.abo, u.rh)} · ED {fmtD(u.expiry_date)}</small></span></label>)}
      <Field label="Petugas ruangan penerima" req><input value={recv} onChange={e => setRecv(e.target.value)} placeholder="Nama perawat/bidan penerima" /></Field>
      <label className="bg-chk big"><input type="checkbox" checked={chk} onChange={e => setChk(e.target.checked)} /><span><b>Cek bersama penerima</b><small>Identitas pasien, nomor kantong, golongan, kedaluwarsa & kondisi kantong; kotak pendingin sesuai suhu</small></span></label>
      <p className="small muted">Transfusi sebaiknya dimulai ≤ 30 menit setelah kantong keluar dari Bank Darah.</p>
    </div></Modal>;
}

function Reason({ title, label, ph, busy, onClose, onSave, danger, discard }) {
  const [v, setV] = useState(''); const [ds, setDs] = useState(false);
  return <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className={`btn ${danger || ds ? 'danger' : 'primary'}`} disabled={!v.trim() || busy} onClick={() => onSave(v, ds)}>Simpan</button></>}>
    <div className="bg-form"><Field label={label} req><input value={v} onChange={e => setV(e.target.value)} placeholder={ph} autoFocus /></Field>
      {discard && <label className="bg-chk"><input type="checkbox" checked={ds} onChange={e => setDs(e.target.checked)} /> Musnahkan (tidak kembali ke stok)</label>}</div></Modal>;
}
