'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BadgeCheck, ClipboardCheck, FilePen, History, Printer, RefreshCw, Save, ScrollText, ShieldCheck, Undo2 } from 'lucide-react';
import { api } from '@/lib/client';
import { MANNER, PREG } from '@/lib/ucod-engine';
import { isIcd10, matchAny } from '@/lib/ucod-codes';
import { Modal, useToast } from '../ui';
import { fmtDT, fromLocal, toLocal } from '../icu/common';
import { CERT_STATUS, CondList, EnginePanel, IcdPick, LINE_LABEL, StatusChip, ageText, emptyContent } from './common';

/* Penyusun Sertifikat Medis Penyebab Kematian (format internasional WHO): Bagian I a–d berantai + selang waktu, Bagian II,
   cara kematian, kehamilan, penyebab eksternal. Dipakai di halaman Sertifikat Kematian dan tab EHR. */
const LINE_HINT = ['Penyakit atau kondisi yang langsung menyebabkan kematian (bukan cara meninggal seperti henti jantung atau gagal napas tanpa sebab).', 'disebabkan oleh (akibat dari)', 'disebabkan oleh (akibat dari)', 'disebabkan oleh — penyebab paling awal yang memulai rangkaian'];
const needsExternal = (m, c) => (m && m !== 'natural' && m !== 'pending') || matchAny(c, ['V01-Y98']);

export default function CertEditor({ encounterId, inEhr = false, onChanged }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [f, setF] = useState(null); // { content, death_at, death_place }
  const [dirty, setDirty] = useState(false);
  const [pv, setPv] = useState(null);
  const [busy, setBusy] = useState('');
  const [modal, setModal] = useState(null); // 'issue' | 'void' | 'override'
  const [m, setM] = useState({ reason: '', amend: true, code: '', ok: false });
  const seq = useRef(0);

  const apply = useCallback((r, keepForm = false) => {
    setD(r); setErr('');
    if (!keepForm) {
      const c = r.certificate;
      setF({ content: c ? { ...emptyContent(), ...c.content, part1: [0, 1, 2, 3].map(i => c.content.part1?.[i] || { conditions: [] }) } : emptyContent(),
        death_at: toLocal(c?.death_at || r.suggest.death_at), death_place: c?.death_place || r.suggest.place || '' });
      setDirty(false); setPv(null);
    }
  }, []);
  const load = useCallback(() => api(`/api/ucod/encounters/${encounterId}`).then(r => apply(r)).catch(e => setErr(e.message)), [encounterId, apply]);
  useEffect(() => { load(); }, [load]);

  const editable = !!d?.can.edit && !!d?.can.write && !!d?.patient.deceased;
  // pratinjau engine (server) saat draf diubah
  useEffect(() => {
    if (!d || !f || !editable) return;
    const my = ++seq.current;
    const h = setTimeout(() => api('/api/ucod/engine', 'POST', { encounter_id: encounterId, content: f.content, death_at: f.death_at ? fromLocal(f.death_at)?.toISOString() : undefined }, { background: true })
      .then(r => { if (my === seq.current) setPv(r); }).catch(() => {}), 450);
    return () => clearTimeout(h);
  }, [f, d, editable, encounterId]);

  const mut = patch => { setF(v => ({ ...v, ...patch })); setDirty(true); };
  const setContent = patch => { setF(v => ({ ...v, content: { ...v.content, ...patch } })); setDirty(true); };
  const setLine = (i, conditions) => setContent({ part1: f.content.part1.map((l, j) => (j === i ? { conditions } : l)) });

  const body = () => ({ content: f.content, death_at: f.death_at ? fromLocal(f.death_at)?.toISOString() : '', death_place: f.death_place });
  const run = async (key, fn, ok) => {
    setBusy(key);
    try { const r = await fn(); apply(r); if (ok) toast(ok, '', 'ok'); onChanged?.(r); return r; }
    catch (e) { toast('Gagal', e.message, 'danger'); if (e.problems) setErr(e.problems.join(' ')); return null; }
    finally { setBusy(''); }
  };
  const save = () => run('save', () => api(`/api/ucod/encounters/${encounterId}`, 'PUT', body()), 'Draf sertifikat disimpan');
  const issue = async () => {
    if (dirty) { try { apply(await api(`/api/ucod/encounters/${encounterId}`, 'PUT', body())); } catch (e) { toast('Gagal menyimpan draf', e.message, 'danger'); return; } }
    const r = await run('issue', () => api(`/api/ucod/certificates/${d.certificate.id}/issue`, 'POST'), 'Sertifikat diterbitkan');
    if (r) setModal(null);
  };
  const doVoid = async () => { const r = await run('void', () => api(`/api/ucod/certificates/${d.certificate.id}/void`, 'POST', { reason: m.reason, amend: m.amend }), m.amend ? 'Sertifikat dibatalkan; draf revisi dibuat' : 'Sertifikat dibatalkan'); if (r) setModal(null); };
  const coding = (action, extra = {}, okMsg) => run(`c-${action}`, () => api(`/api/ucod/certificates/${d.certificate.id}/coding`, 'POST', { action, ...extra }), okMsg);
  const print = () => window.open(`/cetak/kematian/${d.certificate.id}`, '_blank', 'noopener');

  if (err && !d) return <div className="card kt-empty"><AlertTriangle size={18} aria-hidden="true" /> <p>{err}</p></div>;
  if (!d || !f) return <div className="card kt-empty"><RefreshCw size={16} className="spin" aria-hidden="true" /> <p>Memuat sertifikat…</p></div>;

  const c = d.certificate, p = d.patient;
  const names = { ...d.names, ...(pv?.names || {}) };
  const result = editable ? (pv?.result || d.result) : d.result;
  const rules = editable ? (pv?.rules || d.rules) : d.rules;
  const female = p.sex === 'female', adultF = female && p.age_days != null && p.age_days >= 10 * 365.25 && p.age_days <= 55 * 365.25;
  const ext = f.content.external;
  const showExt = needsExternal(ext.manner, ext.code) || result?.ucod?.code?.match(/^[S-Y]/);
  const used = new Set([...f.content.part1.flatMap(l => l.conditions.map(x => x.code)), ...f.content.part2.map(x => x.code)]);
  const addDx = (where, dx) => {
    const cond = { code: dx.code, text: dx.display || '', interval_value: '', interval_unit: 'hari', late_effect: false };
    if (where === 'II') return setContent({ part2: [...f.content.part2, cond].slice(0, 6) });
    const i = LINE_LABEL.indexOf(where);
    setLine(i, [...f.content.part1[i].conditions, cond].slice(0, 4));
  };
  const issueOk = result && result.status !== 'incomplete';

  return (
    <div className="kt-ed">
      <header className="card kt-head">
        <div className="kt-head-id">
          <ScrollText size={20} aria-hidden="true" />
          <div><h2>{p.name}</h2><p className="kt-head-sub">RM {p.mrn || '—'} · {p.sex === 'female' ? 'Perempuan' : p.sex === 'male' ? 'Laki-laki' : '—'} · {ageText(p.age_days)} · {d.encounter.number}</p></div>
        </div>
        <div className="kt-head-st">
          {c ? <><span className={`badge ${CERT_STATUS[c.status][0]}`}>{CERT_STATUS[c.status][1]}{c.revision > 1 ? ` · revisi ${c.revision}` : ''}</span>{c.no && <b className="kt-no">{c.no}</b>}</> : <span className="badge gray">Belum disusun</span>}
          {c?.status === 'issued' && c.ucod_code && <><b className="kt-ucode sm">{c.ucod_code}</b><StatusChip s={c.ucod_status} /></>}
        </div>
      </header>

      {!p.deceased && <div className="nc-callout warn"><AlertTriangle size={16} aria-hidden="true" /><span>Pasien belum ditetapkan <b>Meninggal</b>. Tetapkan lebih dulu di <b>Status Pasien</b> (waktu & sebab kematian), lalu susun sertifikat di sini.</span></div>}
      {err && <div className="nc-callout danger"><AlertTriangle size={16} aria-hidden="true" /><span>{err}</span></div>}
      {c?.status === 'issued' && <div className="nc-callout"><ShieldCheck size={16} aria-hidden="true" /><span>Sertifikat <b>{c.no}</b> diterbitkan {fmtDT(c.issued_at)} oleh {c.certifier}. Isi terkunci; koreksi dilakukan lewat <b>Revisi</b> (sertifikat lama dibatalkan dengan alasan tercatat).</span></div>}

      <div className="kt-grid">
        <div className="kt-main">
          <section className="card kt-sec">
            <h3>Data kematian</h3>
            <div className="kt-row2">
              <label>Waktu kematian<input type="datetime-local" value={f.death_at} max={toLocal(new Date())} disabled={!editable} onChange={e => mut({ death_at: e.target.value })} /></label>
              <label>Tempat kematian<input value={f.death_place} maxLength={160} disabled={!editable} onChange={e => mut({ death_place: e.target.value })} /></label>
              <label>Cara kematian
                <select value={ext.manner || ''} disabled={!editable} onChange={e => setContent({ external: { ...ext, manner: e.target.value || null } })}>
                  <option value="">— pilih —</option>{Object.entries(MANNER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              {adultF && <label>Status kehamilan
                <select value={f.content.pregnancy || ''} disabled={!editable} onChange={e => setContent({ pregnancy: e.target.value || null })}>
                  <option value="">— pilih —</option>{Object.entries(PREG).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
            </div>
            {d.suggest.death_cause && <p className="kt-dim">Catatan Status Pasien: “{d.suggest.death_cause}”. Susun penyebab kematian secara berantai di bawah ini.</p>}
          </section>

          {editable && d.suggest.diagnoses.length > 0 && (
            <section className="card kt-sec kt-sug">
              <h3>Diagnosa episode ini</h3>
              <div className="kt-sug-l">{d.suggest.diagnoses.map(x => (
                <div key={x.code} className={`kt-sug-i${used.has(x.code) ? ' used' : ''}`}><span><b>{x.code}</b> {x.display}</span>
                  <span className="kt-sug-b">{[...LINE_LABEL, 'II'].map(w => <button key={w} type="button" className="btn sm" onClick={() => addDx(w, x)} aria-label={`Tambahkan ${x.code} ke ${w === 'II' ? 'Bagian II' : `baris ${w}`}`}>{w}</button>)}</span></div>))}</div>
            </section>
          )}

          <section className="card kt-sec">
            <h3>Bagian I — rangkaian penyebab kematian</h3>
            <p className="kt-dim">Tulis satu penyakit per baris, dari penyebab langsung (a) turun ke penyebab paling awal. Isi selang waktu antara awitan dan kematian.</p>
            {f.content.part1.map((l, i) => (
              <div key={i} className="kt-line">
                <div className="kt-line-h"><b>{LINE_LABEL[i]}</b><span>{i === 0 ? 'Penyebab langsung' : `Akibat dari (${LINE_LABEL[i]})`}</span></div>
                <div className="kt-line-b">
                  <small className="kt-hint">{LINE_HINT[i]}</small>
                  <CondList value={l.conditions} onChange={v => setLine(i, v)} withInterval names={names} disabled={!editable}
                    empty={i === 0 ? 'Belum diisi.' : '—'} placeholder={i === 0 ? 'Cari penyebab langsung kematian…' : 'Tambah kondisi penyebab di baris ini…'} />
                </div>
              </div>
            ))}
          </section>

          <section className="card kt-sec">
            <h3>Bagian II — kondisi penting lain</h3>
            <p className="kt-dim">Kondisi yang ikut berperan pada kematian tetapi tidak termasuk rangkaian di Bagian I (mis. diabetes, merokok, penyakit kronik lain).</p>
            <CondList value={f.content.part2} onChange={v => setContent({ part2: v })} max={6} names={names} disabled={!editable} empty="Tidak ada." placeholder="Cari kondisi lain yang berkontribusi…" />
          </section>

          {showExt && (
            <section className="card kt-sec">
              <h3>Penyebab eksternal (cedera, keracunan, kekerasan)</h3>
              <p className="kt-dim">Kode V01–Y98: bagaimana cedera terjadi (mis. kecelakaan lalu lintas, jatuh, bunuh diri, pembunuhan). Penyebab dasar kematian akibat cedera adalah penyebab eksternal ini.</p>
              {isIcd10(ext.code) ? <div className="kt-cond"><div className="kt-cond-main"><span className="kt-code" title={names[ext.code] || ''}>{ext.code}</span><span className="kt-extn">{names[ext.code] || ''}</span>
                {editable && <button type="button" className="btn sm" onClick={() => setContent({ external: { ...ext, code: '' } })}>Ganti</button>}</div></div>
                : editable ? <IcdPick placeholder="Cari penyebab eksternal (V01–Y98)…" onPick={r => setContent({ external: { ...ext, code: r.code } })} /> : <p className="kt-dim">Belum diisi.</p>}
              <label className="kt-lbl">Uraian kejadian<input value={ext.text} maxLength={300} disabled={!editable} onChange={e => setContent({ external: { ...ext, text: e.target.value } })} placeholder="Tempat, mekanisme, dan keadaan kejadian" /></label>
            </section>
          )}

          <section className="card kt-sec">
            <h3>Keterangan tambahan</h3>
            <div className="kt-row2">
              <label>Operasi dalam 4 minggu terakhir
                <select value={f.content.surgery.done == null ? '' : f.content.surgery.done ? 'ya' : 'tidak'} disabled={!editable} onChange={e => setContent({ surgery: { ...f.content.surgery, done: e.target.value === '' ? null : e.target.value === 'ya' } })}>
                  <option value="">— tidak diisi —</option><option value="tidak">Tidak</option><option value="ya">Ya</option></select></label>
              {f.content.surgery.done && <label>Tanggal operasi<input type="date" value={f.content.surgery.date} disabled={!editable} onChange={e => setContent({ surgery: { ...f.content.surgery, date: e.target.value } })} /></label>}
              {f.content.surgery.done && <label className="span2">Alasan operasi<input value={f.content.surgery.reason} maxLength={200} disabled={!editable} onChange={e => setContent({ surgery: { ...f.content.surgery, reason: e.target.value } })} /></label>}
              <label>Autopsi
                <select value={f.content.autopsy || ''} disabled={!editable} onChange={e => setContent({ autopsy: e.target.value || null })}>
                  <option value="">— tidak diisi —</option><option value="none">Tidak dilakukan</option><option value="done">Sudah dilakukan</option><option value="planned">Direncanakan</option></select></label>
              <label className="span2">Catatan<input value={f.content.remarks} maxLength={500} disabled={!editable} onChange={e => setContent({ remarks: e.target.value })} /></label>
            </div>
          </section>
        </div>

        <aside className="kt-side">
          <EnginePanel result={result} names={names} rules={rules} status={c?.status === 'issued' ? c.ucod_status : result?.status} source={c?.ucod_source} busy={editable && dirty && !pv} />

          {c?.status === 'issued' && d.can.code && (
            <section className="card kt-sec kt-coder">
              <h3><ClipboardCheck size={16} aria-hidden="true" /> Koder</h3>
              <p className="kt-dim">Verifikasi hasil engine. Konfirmasi bila benar; ubah dengan alasan bila tidak. Semua tercatat di jejak audit.</p>
              <div className="kt-btns">
                <button className="btn primary" disabled={!!busy || !c.ucod_code || ['confirmed'].includes(c.ucod_status)} onClick={() => coding('confirm', {}, 'Penyebab dasar dikonfirmasi')}><BadgeCheck size={15} aria-hidden="true" /> Konfirmasi {c.ucod_code || ''}</button>
                <button className="btn" disabled={!!busy} onClick={() => { setM({ reason: '', amend: true, code: '', ok: false }); setModal('override'); }}><FilePen size={15} aria-hidden="true" /> Ubah (override)</button>
                <button className="btn" disabled={!!busy} onClick={async () => { const r = await coding('rerun'); if (r?.rerun) toast('Engine dijalankan ulang', r.rerun.locked ? `Hasil ${r.rerun.to || '—'}; keputusan koder tidak diubah.` : r.rerun.changed ? `Penyebab dasar menjadi ${r.rerun.to}.` : 'Hasil sama.', 'ok'); }}><RefreshCw size={15} aria-hidden="true" /> Jalankan ulang</button>
              </div>
            </section>
          )}

          {c && (
            <details className="card kt-sec kt-hist">
              <summary><History size={15} aria-hidden="true" /> Riwayat pengodean & jejak audit</summary>
              <h4>Pengodean</h4>
              <ul>{d.coding.map(g => <li key={g.id}><b>{g.ucod_code || '—'}</b> {g.kind === 'engine' ? 'engine' : g.kind === 'confirm' ? 'dikonfirmasi koder' : 'diubah koder'} <small>{fmtDT(g.created_at)} · {g.actor || '—'}{g.reason ? ` · ${g.reason}` : ''}</small></li>)}{!d.coding.length && <li className="kt-dim">Belum ada.</li>}</ul>
              <h4>Audit</h4>
              <ul>{d.audit.map(a => <li key={a.id}><b>{a.action}</b> <small>{fmtDT(a.at)} · {a.actor || '—'}</small></li>)}</ul>
              {d.past.length > 0 && <><h4>Sertifikat sebelumnya (dibatalkan)</h4><ul>{d.past.map(x => <li key={x.id}><b>{x.certificate_no || 'draf'}</b> <small>{x.void_reason}</small></li>)}</ul></>}
            </details>
          )}
        </aside>
      </div>

      <div className="kt-bar" role="toolbar" aria-label="Aksi sertifikat">
        {c?.status === 'issued' ? <>
          <button className="btn primary" onClick={print}><Printer size={15} aria-hidden="true" /> Cetak sertifikat</button>
          {d.can.void && <button className="btn danger" disabled={!!busy} onClick={() => { setM({ reason: '', amend: true, code: '', ok: false }); setModal('void'); }}><Undo2 size={15} aria-hidden="true" /> Revisi / batalkan</button>}
        </> : <>
          <button className="btn" disabled={!editable || !!busy || !dirty && !!c} onClick={save}><Save size={15} aria-hidden="true" /> {busy === 'save' ? 'Menyimpan…' : 'Simpan draf'}</button>
          {c && <button className="btn" onClick={print}><Printer size={15} aria-hidden="true" /> Pratinjau cetak</button>}
          {d.can.issue ? <button className="btn primary" disabled={!editable || !!busy || !issueOk} onClick={() => setModal('issue')}><BadgeCheck size={15} aria-hidden="true" /> Terbitkan sertifikat</button>
            : <span className="kt-dim kt-who">{d.can.certifier ? 'Anda tidak memiliki hak menerbitkan.' : 'Hanya dokter penanda tangan yang dapat menerbitkan sertifikat.'}</span>}
        </>}
        {dirty && <span className="kt-dirty">Perubahan belum disimpan</span>}
      </div>

      {modal === 'issue' && <Modal title="Terbitkan sertifikat kematian" onClose={() => setModal(null)} footer={<>
        <button className="btn" onClick={() => setModal(null)}>Batal</button>
        <button className="btn primary" disabled={!m.ok || busy === 'issue'} onClick={issue}>{busy === 'issue' ? 'Menerbitkan…' : 'Terbitkan'}</button></>}>
        <p>Sertifikat akan diberi nomor, <b>dikunci</b>, dan ditandatangani atas nama Anda. Penyebab dasar dihitung engine: <b>{result?.ucod?.code || '—'}</b>{names[result?.ucod?.code] ? ` (${names[result.ucod.code]})` : ''}{result?.status === 'review' ? ' — akan masuk antrean tinjauan koder.' : '.'}</p>
        {result?.flags?.filter(x => x.level === 'review').length > 0 && <ul className="kt-flags">{result.flags.filter(x => x.level === 'review').map((x, i) => <li key={i} className="warn"><AlertTriangle size={15} aria-hidden="true" /><span>{x.message}</span></li>)}</ul>}
        <label className="kt-chk"><input type="checkbox" checked={m.ok} onChange={e => setM(v => ({ ...v, ok: e.target.checked }))} /> Saya menyatakan isi sertifikat sesuai pemeriksaan dan rekam medis pasien.</label>
      </Modal>}

      {modal === 'void' && <Modal title="Revisi atau batalkan sertifikat" onClose={() => setModal(null)} footer={<>
        <button className="btn" onClick={() => setModal(null)}>Tutup</button>
        <button className="btn danger" disabled={m.reason.trim().length < 10 || busy === 'void'} onClick={doVoid}>{m.amend ? 'Batalkan & buat revisi' : 'Batalkan sertifikat'}</button></>}>
        <p>Sertifikat <b>{c.no}</b> akan dibatalkan dan tidak berlaku. Nomor tidak dipakai ulang.</p>
        <label className="kt-lbl">Alasan (min. 10 huruf)<textarea rows={3} value={m.reason} onChange={e => setM(v => ({ ...v, reason: e.target.value }))} maxLength={400} placeholder="mis. Urutan penyebab keliru; dokter mengoreksi diagnosis" /></label>
        <label className="kt-chk"><input type="checkbox" checked={m.amend} onChange={e => setM(v => ({ ...v, amend: e.target.checked }))} /> Buat draf revisi dari isi sertifikat ini</label>
      </Modal>}

      {modal === 'override' && <Modal title="Ubah penyebab dasar (override koder)" onClose={() => setModal(null)} footer={<>
        <button className="btn" onClick={() => setModal(null)}>Batal</button>
        <button className="btn primary" disabled={!isIcd10(m.code) || m.reason.trim().length < 10 || busy === 'c-override'} onClick={async () => { const r = await coding('override', { code: m.code, reason: m.reason }, 'Penyebab dasar diubah koder'); if (r) setModal(null); }}>Simpan perubahan</button></>}>
        <p>Hasil engine: <b>{c.ucod_code || '—'}</b>. Pilih kode penyebab dasar yang benar menurut pertimbangan koder.</p>
        {isIcd10(m.code) ? <div className="kt-cond"><div className="kt-cond-main"><span className="kt-code">{m.code}</span><span className="kt-extn">{names[m.code] || ''}</span><button type="button" className="btn sm" onClick={() => setM(v => ({ ...v, code: '' }))}>Ganti</button></div></div>
          : <IcdPick autoFocus placeholder="Cari kode ICD-10 penyebab dasar…" onPick={r => { setM(v => ({ ...v, code: r.code })); if (r.display) d.names[r.code] = r.display; }} />}
        <label className="kt-lbl">Alasan (min. 10 huruf)<textarea rows={3} value={m.reason} onChange={e => setM(v => ({ ...v, reason: e.target.value }))} maxLength={500} placeholder="Dasar keputusan, mis. konfirmasi dengan dokter / aturan Vol. 2" /></label>
      </Modal>}
    </div>
  );
}
