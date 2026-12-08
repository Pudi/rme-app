'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Check, X, ExternalLink, RefreshCw, FileSearch, AlertTriangle, CheckCheck, Replace, Info, ClipboardList, Stethoscope, Activity, NotebookPen, Users, BedDouble, Keyboard, MinusCircle } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '@/components/ui';
import { Skel, fmtD, fmtDT } from '../common';
import { MachineTag, TypeTag, SessionBadge, MODE, fmtPct, pctOf } from './common';
import { ReasonModal } from './Sessions';

/* Layar evaluasi berkas & validasi auditor (bab 15.2): kiri progres domain · tengah indikator Ya/Tidak · kanan ringkasan sumber RME */
export default function Evaluate({ id, go, back }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(null);
  const [ask, setAsk] = useState(null); // { r, answer }
  const [busy, setBusy] = useState('');
  const [replace, setReplace] = useState(false);
  const load = useCallback(async () => {
    try { setD(await api(`/api/mpp/sak?view=sample&id=${id}`)); } catch (e) { toast('Gagal memuat berkas', e.message, 'danger'); back(); }
  }, [id, toast, back]);
  useEffect(() => { setD(null); setOpen(null); setAsk(null); load(); }, [load]);

  const groups = useMemo(() => {
    const m = [];
    for (const r of d?.results || []) { let g = m.find(x => x.code === r.domain_code); if (!g) m.push(g = { code: r.domain_code, name: r.domain_name, items: [] }); g.items.push(r); }
    return m;
  }, [d]);
  if (!d) return <Skel n={5} h={90} />;
  const editable = d.me.audit && !['FINAL', 'CANCELLED'].includes(d.session.status) && d.sample.status === 'ACTIVE';
  const done = d.results.filter(r => r.final_answer).length; const total = d.results.length;
  const num = d.results.filter(r => r.score === 1).length; const den = d.results.filter(r => r.score != null).length;
  const sug = r => (r.machine_status === 'AUTO_YA' ? 'YA' : r.machine_status === 'AUTO_TIDAK' ? 'TIDAK' : null);

  const save = async (r, answer, reason = '') => {
    setBusy(r.id);
    try {
      const x = await api('/api/mpp/sak', 'POST', { action: 'answer', result_id: r.id, answer, reason });
      setD(p => ({ ...p, results: p.results.map(y => (y.id === r.id ? { ...y, final_answer: answer, score: answer === 'YA' ? 1 : answer === 'TIDAK' ? 0 : null, overridden: x.override, override_reason: reason || null, reviewer: 'Anda' } : y)) }));
      return true;
    } catch (e) {
      if (e.message && /Alasan|alasan|sumber/.test(e.message)) { setAsk({ r, answer, msg: e.message }); return false; }
      toast('Gagal menyimpan', e.message, 'danger'); return false;
    } finally { setBusy(''); }
  };
  const choose = (r, answer) => {
    if (!editable) return;
    if (r.final_answer === answer) return save(r, null);
    const s = sug(r);
    if ((s && s !== answer) || ['NO_DATA', 'CONFLICT'].includes(r.machine_status)) return setAsk({ r, answer });
    return save(r, answer);
  };
  const confirmAll = async () => {
    setBusy('bulk');
    try { const x = await api('/api/mpp/sak', 'POST', { action: 'bulk', session_id: d.session.id, sample_id: d.sample.id }); toast('Dikonfirmasi', `${x.confirmed} indikator otomatis`, 'ok'); await load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(''); }
  };
  const rerun = async () => {
    setBusy('rerun');
    try { await api('/api/mpp/sak', 'POST', { action: 'rerun', sample_id: d.sample.id }); toast('Evaluasi otomatis diperbarui', 'Bukti RME dibaca ulang', 'ok'); await load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(''); }
  };
  const onKey = (e, r) => {
    if (!editable || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
    if (e.key === 'y' || e.key === 'Y') { e.preventDefault(); choose(r, 'YA'); }
    if (e.key === 't' || e.key === 'T') { e.preventDefault(); choose(r, 'TIDAK'); }
    if (e.key === 'Enter') { e.preventDefault(); setOpen(open === r.id ? null : r.id); }
  };
  const smp = d.sample; const sm = d.summary;
  const autoPending = d.results.filter(r => r.mode === 'AUTO' && !r.final_answer && sug(r)).length;
  return (
    <div className="sa-ev">
      <div className="sa-back sa-ev-nav">
        <button className="btn sm" onClick={back}><ArrowLeft size={15} /> {d.session.unit_name}</button>
        <span className="sa-ev-pos">Berkas <b>{d.nav.index}</b> dari {d.nav.total}</span>
        <span className="sa-ev-pn">
          <button className="btn sm" disabled={!d.nav.prev} onClick={() => go({ smp: d.nav.prev }, true)} aria-label="Berkas sebelumnya"><ChevronLeft size={16} /></button>
          <button className="btn sm" disabled={!d.nav.next} onClick={() => go({ smp: d.nav.next }, true)} aria-label="Berkas berikutnya"><ChevronRight size={16} /></button>
        </span>
      </div>
      {d.changed && <p className="sa-note warn"><AlertTriangle size={15} /> Data sumber RME berubah sejak evaluasi otomatis terakhir (FR-022). {editable && <button className="btn sm" onClick={rerun} disabled={!!busy}><RefreshCw size={14} /> Evaluasi ulang</button>}</p>}
      <div className="sa-ev-g">
        <aside className="card sa-ev-l">
          <div className="sa-ev-who">
            <b>{smp.full_name}</b>
            <small>{smp.mrn} · {smp.encounter_number}</small>
            <span className="sa-ev-tags"><TypeTag t={d.session.service_type} /><SessionBadge s={d.session.status} /></span>
          </div>
          <div className="sa-ev-score"><span><b>{done}</b>/{total}<small>tervalidasi</small></span><span><b>{fmtPct(pctOf(num, den))}</b><small>skor berkas</small></span></div>
          <nav className="sa-ev-doms" aria-label="Domain">
            {groups.map(g => { const gd = g.items.filter(r => r.final_answer).length; return (
              <a key={g.code} href={`#dom-${g.code}`} className={gd === g.items.length ? 'done' : ''}>
                <span className="sa-dcode">{g.code}</span><span>{g.name}</span><small>{gd}/{g.items.length}</small>
                <i style={{ '--w': `${(gd / g.items.length) * 100}%` }} aria-hidden="true" />
              </a>); })}
          </nav>
          {editable && <div className="sa-ev-la">
            {autoPending > 0 && <button className="btn" onClick={confirmAll} disabled={!!busy}><CheckCheck size={15} /> Konfirmasi {autoPending} hasil otomatis</button>}
            <button className="btn" onClick={rerun} disabled={!!busy}><RefreshCw size={15} className={busy === 'rerun' ? 'spin' : ''} /> Baca ulang bukti</button>
            <button className="btn sa-danger-t" onClick={() => setReplace(true)}><Replace size={15} /> Ganti sampel</button>
          </div>}
          <p className="sa-kbd muted small"><Keyboard size={13} aria-hidden="true" /> Fokus indikator lalu tekan <kbd>Y</kbd> Ya · <kbd>T</kbd> Tidak · <kbd>Enter</kbd> bukti</p>
        </aside>

        <div className="sa-ev-c">
          {groups.map(g => (
            <section key={g.code} id={`dom-${g.code}`} className="card sa-dom">
              <header><span className="sa-dcode">{g.code}</span><h3>{g.name}</h3></header>
              {g.items.map(r => {
                const s = sug(r); const isOpen = open === r.id;
                return (
                  <article key={r.id} className={`sa-ind${r.final_answer ? ` a-${r.final_answer}` : ''}${busy === r.id ? ' busy' : ''}`} tabIndex={0} onKeyDown={e => onKey(e, r)} aria-label={`${r.code} ${r.text}`}>
                    <div className="sa-ind-h">
                      <span className="sa-ind-code">{r.code}</span>
                      <div className="sa-ind-t"><b>{r.text}</b>
                        <span className="sa-ind-meta"><MachineTag s={r.machine_status} /><span className="sa-mode">{MODE[r.mode]}</span>{r.overridden && <span className="sa-pill sa-ovr">Dikoreksi auditor</span>}</span>
                      </div>
                      <div className="sa-yn" role="group" aria-label={`Jawaban ${r.code}`}>
                        {r.machine_status === 'NOT_APPLICABLE' ? <span className="sa-na"><MinusCircle size={15} /> Tidak berlaku</span> : <>
                          <button className={`ya${r.final_answer === 'YA' ? ' on' : ''}${s === 'YA' && !r.final_answer ? ' sug' : ''}`} aria-pressed={r.final_answer === 'YA'} disabled={!editable || busy === r.id} onClick={() => choose(r, 'YA')}><Check size={16} /> Ya</button>
                          <button className={`no${r.final_answer === 'TIDAK' ? ' on' : ''}${s === 'TIDAK' && !r.final_answer ? ' sug' : ''}`} aria-pressed={r.final_answer === 'TIDAK'} disabled={!editable || busy === r.id} onClick={() => choose(r, 'TIDAK')}><X size={16} /> Tidak</button>
                          {r.na_allowed && <button className={`na${r.final_answer === 'NA' ? ' on' : ''}`} disabled={!editable} onClick={() => choose(r, 'NA')}>N/A</button>}
                        </>}
                      </div>
                    </div>
                    <p className="sa-ind-note">{r.machine_note}</p>
                    {r.override_reason && <p className="sa-ind-why"><Info size={13} /> Alasan auditor: {r.override_reason}</p>}
                    <button className="sa-evbtn" onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen}><FileSearch size={14} /> Bukti RME ({r.evidence?.length || 0}) · definisi</button>
                    {isOpen && <div className="sa-evd">
                      <p><b>Definisi operasional:</b> {r.definition || '—'}</p>
                      {r.guidance && <p className="muted"><b>Petunjuk auditor:</b> {r.guidance}</p>}
                      {r.evidence?.length ? <ul>{r.evidence.map((e, i) => (
                        <li key={i}><span className="sa-evm">{e.module}</span><span className="sa-evl">{e.label}<small>{e.by ? `${e.by} · ` : ''}{e.at ? fmtDT(e.at) : ''}</small></span>
                          {e.link && <a href={e.link} target="_blank" rel="noopener noreferrer" className="btn sm" aria-label="Buka sumber di EHR"><ExternalLink size={14} /></a>}</li>
                      ))}</ul> : <p className="muted small">Tidak ada bukti terstruktur yang ditemukan.</p>}
                      {r.reviewer && <p className="muted small">Divalidasi oleh {r.reviewer}{r.reviewed_at ? ` · ${fmtDT(r.reviewed_at)}` : ''}</p>}
                    </div>}
                  </article>
                );
              })}
            </section>
          ))}
        </div>

        <aside className="card sa-ev-r">
          <h3><ClipboardList size={16} aria-hidden="true" /> Sumber bukti RME</h3>
          <p className="muted small">Dibaca read-only; evaluasi SAK tidak mengubah rekam medis. Perbaikan dokumentasi dilakukan PPA melalui amandemen RME.</p>
          {sm ? <ul className="sa-src">
            <li><ClipboardList size={15} /><span>Pengkajian</span><b>{sm.assessments}</b></li>
            <li><Stethoscope size={15} /><span>Diagnosis keperawatan</span><b>{sm.diagnoses}</b></li>
            <li><NotebookPen size={15} /><span>CPPT perawat / semua</span><b>{sm.nurse_notes}/{sm.notes}</b></li>
            <li><Activity size={15} /><span>Pengukuran TTV</span><b>{sm.vitals}</b></li>
            <li><Users size={15} /><span>Tim PPA</span><b>{sm.team}</b></li>
            {sm.stay && <li><BedDouble size={15} /><span>Rawat {fmtD(sm.stay.start)} – {sm.stay.active ? 'sekarang' : fmtD(sm.stay.end)}</span></li>}
          </ul> : <p className="muted small">Sampel tidak aktif.</p>}
          <a className="btn primary sa-ehr" href={`/rme/ehr/${smp.encounter_id}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> Buka EHR pasien</a>
          <div className="sa-legend">
            {['AUTO_YA', 'AUTO_TIDAK', 'NEEDS_REVIEW', 'NO_DATA'].map(k => <MachineTag key={k} s={k} />)}
            <p className="muted small">Hasil mesin adalah usulan. Skor (Ya = 1, Tidak = 0) baru dihitung setelah auditor memvalidasi. Mengubah hasil mesin wajib disertai alasan.</p>
          </div>
        </aside>
      </div>
      {ask && <ReasonModal title={`${ask.r.code} — ${ask.answer === 'YA' ? 'Ya' : ask.answer === 'TIDAK' ? 'Tidak' : 'N/A'}`} min={5}
        label={ask.msg || (['NO_DATA', 'CONFLICT'].includes(ask.r.machine_status) ? 'Data RME tidak tersedia: tuliskan sumber yang Anda verifikasi (mis. berkas fisik, modul lain).' : `Anda mengubah hasil mesin (${sug(ask.r) === 'YA' ? 'Ya' : 'Tidak'}). Tuliskan alasannya.`)}
        onClose={() => setAsk(null)} onSave={async reason => (await save(ask.r, ask.answer, reason)) ? true : null} />}
      {replace && <ReasonModal danger title="Ganti sampel dari daftar cadangan" min={10} label="Alasan (episode terbukti tidak eligible / tidak dapat diakses). Hasil berkas ini tidak dihitung."
        onClose={() => setReplace(false)} onSave={async reason => { try { const r = await api('/api/mpp/sak', 'POST', { action: 'replace', sample_id: smp.id, reason }); toast('Sampel diganti', 'Cadangan berikutnya dievaluasi otomatis', 'ok'); go({ smp: r.replaced_by }, true); return true; } catch (e) { toast('Gagal', e.message, 'danger'); return null; } }} />}
    </div>
  );
}
