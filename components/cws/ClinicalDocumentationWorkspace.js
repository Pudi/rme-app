'use client';
import { useEffect, useMemo, useState } from 'react';
import { Activity, Apple, ClipboardList, Clock3, MessageSquareText, Send, ShieldCheck, Stethoscope } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Cppt } from './EhrClinical';

const TYPES = [
  { id: 'CPPT', label: 'CPPT / SOAP', icon: ClipboardList },
  { id: 'SBAR', label: 'SBAR', icon: MessageSquareText },
  { id: 'ADIME', label: 'ADIME / Gizi', icon: Apple },
];
const EMPTY_SBAR = { communication_type: 'Konsultasi', urgency: 'urgent', recipient: '', situation: '', background: '', assessment: '', recommendation: '' };
const EMPTY_ADIME = { assessment: '', diagnosis: '', intervention: '', monitoring: '', evaluation: '' };

function Field({ label, value, onChange, placeholder, rows = 3, required = false }) {
  return <label className="cws-field">
    <span>{label}{required && <b className="cws-required"> *</b>}</span>
    <textarea value={value} onChange={onChange} rows={rows} placeholder={placeholder} />
  </label>;
}

export default function ClinicalDocumentationWorkspace(props) {
  const [active, setActive] = useState('CPPT');
  const [sbar, setSbar] = useState(EMPTY_SBAR);
  const [sbarId, setSbarId] = useState(null);
  const [savingSbar, setSavingSbar] = useState(false);
  const [sendingSbar, setSendingSbar] = useState(false);
  const [sbarStatus, setSbarStatus] = useState('draft');
  const [recipientId, setRecipientId] = useState(null);
  const [providerOptions, setProviderOptions] = useState([]);
  const [searchingProviders, setSearchingProviders] = useState(false);
  const [adimeId, setAdimeId] = useState(null);
  const [savingAdime, setSavingAdime] = useState(false);
  const [signingAdime, setSigningAdime] = useState(false);
  const [adimeStatus, setAdimeStatus] = useState('draft');
  const [adime, setAdime] = useState(EMPTY_ADIME);
  const [filter, setFilter] = useState('ALL');
  const [sbarReplies, setSbarReplies] = useState({});
  const [sbarOutcomes, setSbarOutcomes] = useState({});
  const [busySbarAction, setBusySbarAction] = useState(null);
  const [sbarInbox, setSbarInbox] = useState([]);
  useEffect(() => {
    api('/api/cws/sbar/inbox').then(result=>setSbarInbox(result.items||[])).catch(()=>setSbarInbox([]));
  }, [props.id]);
  const docs = useMemo(() => [...(props.d.notes || []).map(n => ({
    id: n.id, type: 'CPPT', title: n.note_type === 'RESUME' ? 'Resume medis' : 'Catatan perkembangan pasien',
    author: n.author_name || 'Tenaga kesehatan', profession: n.profession || '-', at: n.signed_at || n.created_at,
    status: n.status === 'draft' ? 'Draft' : n.status === 'signed' ? 'Ditandatangani' : n.status,
    preview: [n.s, n.o, n.a, n.p].filter(Boolean).join(' · '),
  })), ...(props.d.sbar || []).map(n => ({ id:n.id, type:'SBAR', title:'Komunikasi klinis — '+n.communication_type, author:n.author_name || 'Tenaga kesehatan', profession:'SBAR', at:n.sent_at || n.created_at, status:n.status, recipient:n.recipient_user_name || n.recipient_name, recipientId:n.recipient_user_id, response:n.recipient_response, outcome:n.follow_up_outcome, preview:[n.situation,n.recommendation].filter(Boolean).join(' · ') })), ...(props.d.adime || []).map(n => ({ id:n.id, type:'ADIME', title:'Asuhan gizi', author:n.author_name || 'Ahli gizi', profession:'Gizi', at:n.signed_at || n.created_at, status:n.status, preview:[n.diagnosis?.text,n.intervention?.text].filter(Boolean).join(' · ') }))], [props.d.notes, props.d.sbar, props.d.adime]);
  const visibleDocs = filter === 'ALL' ? docs : docs.filter(x => x.type === filter);
  const updateSbar = key => e => { const value=e.target.value; setSbar(x => ({ ...x, [key]: value })); if(key==='recipient') { setRecipientId(null); searchProviders(value); } };
  async function searchProviders(value) {
    if (!value.trim()) { setProviderOptions([]); return; }
    setSearchingProviders(true);
    try { const result=await api('/api/cws/providers?q='+encodeURIComponent(value)); setProviderOptions(result.items || []); }
    catch(e) { props.toast('Direktori tenaga kesehatan tidak dapat dimuat',e.message,'danger'); }
    finally { setSearchingProviders(false); }
  }
  function chooseRecipient(person) { setRecipientId(person.id); setSbar(x=>({...x,recipient:person.nama})); setProviderOptions([]); }
  const updateAdime = key => e => setAdime(x => ({ ...x, [key]: e.target.value }));
  const sbarValid = recipientId && sbar.recipient.trim() && sbar.situation.trim() && sbar.background.trim() && sbar.assessment.trim() && sbar.recommendation.trim();
  const adimeValid = Object.values(adime).every(v => v.trim());
  async function sbarAction(item, action) {
    const key=item.id+':'+action; setBusySbarAction(key);
    try {
      const url='/api/cws/encounters/'+(item.encounter_id||props.id)+'/sbar/'+item.id+'/'+action;
      const body=action==='acknowledge'?{response:sbarReplies[item.id]||''}:action==='complete'?{outcome:sbarOutcomes[item.id]||''}:{};
      const result=await api(url,'POST',body);
      props.toast('Status SBAR diperbarui','Status komunikasi sekarang: '+result.status+'.');
      props.reload();
      if(result.status==='completed') setSbarInbox(x=>x.filter(row=>row.id!==item.id));
      else setSbarInbox(x=>x.map(row=>row.id===item.id?{...row,status:result.status}:row));
    } catch(e) { props.toast('Aksi SBAR gagal',e.message,'danger'); }
    finally { setBusySbarAction(null); }
  }
  async function saveAdime() {
    setSavingAdime(true);
    try { const result = await api('/api/cws/encounters/'+props.id+'/adime','POST',{ ...(adimeId ? {id:adimeId} : {}), ...adime }); setAdimeId(result.id); setAdimeStatus('draft'); props.toast('Draft ADIME tersimpan','Dokumentasi asuhan gizi tersimpan sebagai draft.'); props.reload(); }
    catch(e) { props.toast('Gagal menyimpan ADIME',e.message,'danger'); } finally { setSavingAdime(false); }
  }
  async function signAdimeNow() {
    if (!adimeId) return;
    setSigningAdime(true);
    try {
      const result=await api('/api/cws/encounters/'+props.id+'/adime/'+adimeId+'/sign','POST',{});
      setAdimeStatus(result.status); props.toast('ADIME ditandatangani','Tanda tangan tercatat pada akun ahli gizi.'); props.reload();
    } catch(e) { props.toast('Tanda tangan ADIME gagal',e.message,'danger'); }
    finally { setSigningAdime(false); }
  }
  async function sendSbarNow() {
    if (!sbarId) return;
    setSendingSbar(true);
    try {
      const result=await api('/api/cws/encounters/'+props.id+'/sbar/'+sbarId+'/send','POST',{});
      setSbarStatus(result.status); props.toast('SBAR berhasil dikirim','Penerima telah diberi notifikasi untuk meninjau komunikasi klinis.'); props.reload();
    } catch(e) { props.toast('SBAR belum dapat dikirim',e.message,'danger'); }
    finally { setSendingSbar(false); }
  }
  async function saveSbar() {
    setSavingSbar(true);
    try {
      const result = await api('/api/cws/encounters/'+props.id+'/sbar','POST',{ ...(sbarId ? {id:sbarId} : {}), communication_type:({Konsultasi:'consultation','Eskalasi kondisi':'escalation','Serah terima':'handover','Kondisi kritis':'critical'})[sbar.communication_type], urgency:sbar.urgency, recipient_name:sbar.recipient, recipient_user_id:recipientId, situation:sbar.situation, background:sbar.background, assessment:sbar.assessment, recommendation:sbar.recommendation });
      setSbarId(result.id); setSbarStatus('draft'); props.toast('Draft SBAR tersimpan','Dokumentasi tersimpan sebagai draft.'); props.reload();
    } catch(e) { props.toast('Gagal menyimpan SBAR',e.message,'danger'); } finally { setSavingSbar(false); }
  }

  return <div className="cws-workspace">
    <div className="cws-heading">
      <div><div className="cws-eyebrow"><Activity size={14} /> DOKUMENTASI KLINIS TERPADU</div><h2>Clinical Workspace</h2>
        <p>Dokumentasi per episode pelayanan dengan format dan kewenangan masing-masing profesi.</p></div>
      <div className="cws-episode"><span>Episode</span><b>{props.d.encounter.encounter_number}</b></div>
    </div>

    {sbarInbox.length>0 && <section className="cws-inbox">
      <div className="cws-panel-title"><div><MessageSquareText size={16}/><b>Inbox SBAR Saya</b></div><span>{sbarInbox.length} komunikasi aktif</span></div>
      {sbarInbox.map(item=><article className="cws-inbox-item" key={item.id}>
        <div><b>{item.patient_name || 'Pasien'} · {item.encounter_number}</b><small>{item.communication_type} · {item.urgency} · dari {item.author_name || 'Tenaga kesehatan'}</small><p>{item.situation}</p></div>
        {item.status==='sent' && <><textarea rows={2} value={sbarReplies[item.id]||''} onChange={e=>setSbarReplies(x=>({...x,[item.id]:e.target.value}))} placeholder="Respons acknowledgement..." /><button className="btn sm primary" disabled={!!busySbarAction} onClick={()=>sbarAction(item,'acknowledge')}>Acknowledge</button></>}
        {item.status==='acknowledged' && <button className="btn sm primary" disabled={!!busySbarAction} onClick={()=>sbarAction(item,'start')}>Mulai tindak lanjut</button>}
        {item.status==='in_progress' && <><textarea rows={2} value={sbarOutcomes[item.id]||''} onChange={e=>setSbarOutcomes(x=>({...x,[item.id]:e.target.value}))} placeholder="Hasil tindak lanjut..." /><button className="btn sm primary" disabled={!!busySbarAction || !(sbarOutcomes[item.id]||'').trim()} onClick={()=>sbarAction(item,'complete')}>Selesaikan</button></>}
      </article>)}
    </section>}
    <div className="cws-layout">
      <aside className="cws-timeline">
        <div className="cws-panel-title"><div><Clock3 size={16} /> <b>Timeline Klinis</b></div><span>{docs.length} catatan</span></div>
        <div className="cws-filters">
          {['ALL', 'CPPT', 'SBAR', 'ADIME'].map(k => <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>{k === 'ALL' ? 'Semua' : k}</button>)}
        </div>
        {visibleDocs.length ? <ol className="cws-doc-list">{visibleDocs.map(item => <li key={item.id}>
          <span className="cws-dot" />
          <article><div className="cws-doc-meta"><b>{item.type}</b><span>{item.status}</span></div>
            <h4>{item.title}</h4><p>{item.preview || 'Tidak ada ringkasan teks.'}</p>
            <small>{item.author} · {item.profession}{item.type==='SBAR' && item.recipient ? ' · Tujuan: '+item.recipient : ''}</small><time>{item.at ? fmtTime(item.at) : '-'}</time>
            {item.type==='SBAR' && <div className="cws-sbar-actions">
              {item.status==='sent' && <><textarea rows={2} value={sbarReplies[item.id]||''} onChange={e=>setSbarReplies(x=>({...x,[item.id]:e.target.value}))} placeholder="Respons penerima / acknowledgement..." /><button className="btn sm primary" disabled={!!busySbarAction} onClick={()=>sbarAction(item,'acknowledge')}>{busySbarAction===item.id+':acknowledge'?'Memproses…':'Acknowledge'}</button></>}
              {item.status==='acknowledged' && <button className="btn sm primary" disabled={!!busySbarAction} onClick={()=>sbarAction(item,'start')}>Mulai tindak lanjut</button>}
              {item.status==='in_progress' && <><textarea rows={2} value={sbarOutcomes[item.id]||''} onChange={e=>setSbarOutcomes(x=>({...x,[item.id]:e.target.value}))} placeholder="Hasil tindak lanjut klinis..." /><button className="btn sm primary" disabled={!!busySbarAction || !(sbarOutcomes[item.id]||'').trim()} onClick={()=>sbarAction(item,'complete')}>{busySbarAction===item.id+':complete'?'Memproses…':'Selesaikan'}</button></>}
              {item.status==='completed' && <small>Hasil: {item.outcome || 'Tindak lanjut selesai'}</small>}
              {item.status==='acknowledged' && item.response && <small>Respons: {item.response}</small>}
            </div>}
          </article>
        </li>)}</ol> : <div className="cws-empty"><Clock3 size={22} /><b>Belum ada dokumentasi {filter === 'ALL' ? 'klinis' : filter}</b><span>Dokumentasi baru akan tampil di sini setelah tersimpan melalui layanan klinis.</span></div>}
      </aside>

      <section className="cws-composer">
        <div className="cws-tabs" role="tablist" aria-label="Jenis dokumentasi klinis">
          {TYPES.map(({ id, label, icon: Icon }) => <button key={id} role="tab" aria-selected={active === id} className={active === id ? 'active' : ''} onClick={() => setActive(id)}>
            <Icon size={17} /> {label}
          </button>)}
        </div>

        {active === 'CPPT' && <div className="cws-existing-cppt"><div className="cws-form-intro"><div><h3>Catatan Perkembangan Pasien Terintegrasi</h3><p>Form CPPT lama tetap digunakan agar riwayat dan proses tanda tangan yang sudah berjalan tidak berubah.</p></div><span className="cws-status-pill"><ShieldCheck size={14} /> Modul aktif</span></div><Cppt {...props} /></div>}

        {active === 'SBAR' && <div className="cws-form">
          <div className="cws-form-intro"><div><h3>SBAR — Komunikasi Klinis</h3><p>Komunikasi terstruktur antarprofesi, konsultasi, eskalasi, dan serah terima.</p></div><span className="cws-status-pill pending">UI + API draft</span></div>
          <div className="cws-form-grid">
            <label className="cws-field"><span>Jenis komunikasi <b className="cws-required">*</b></span><select value={sbar.communication_type} onChange={updateSbar('communication_type')}><option>Konsultasi</option><option>Eskalasi kondisi</option><option>Serah terima</option><option>Kondisi kritis</option></select></label>
            <label className="cws-field"><span>Tingkat urgensi <b className="cws-required">*</b></span><select value={sbar.urgency} onChange={updateSbar('urgency')}><option value="routine">Rutin</option><option value="urgent">Segera</option><option value="high">Tinggi / emergensi</option></select></label>
            <div className="cws-field cws-span-2 cws-recipient-picker"><label><span>Penerima / tenaga kesehatan tujuan <b className="cws-required">*</b></span><input value={sbar.recipient} onChange={updateSbar('recipient')} placeholder="Cari nama tenaga kesehatan aktif..." autoComplete="off" /></label>
              {searchingProviders && <small>Mencari direktori tenaga kesehatan…</small>}
              {providerOptions.length > 0 && <div className="cws-provider-options" role="listbox">{providerOptions.map(person=><button type="button" role="option" aria-selected={recipientId===person.id} key={person.id} onClick={()=>chooseRecipient(person)}><b>{person.nama}</b><small>{person.group_name || person.group_kode}</small></button>)}</div>}
              <small>{recipientId ? 'Penerima terpilih dan terhubung ke akun RME.' : 'Pilih satu tenaga kesehatan aktif dari hasil pencarian; nama bebas tidak dapat dikirimi SBAR.'}</small>
            </div>
            <Field label="S — Situation (kondisi saat ini)" value={sbar.situation} onChange={updateSbar('situation')} placeholder="Alasan komunikasi, kondisi akut, perubahan klinis..." required />
            <Field label="B — Background (latar belakang)" value={sbar.background} onChange={updateSbar('background')} placeholder="Diagnosis, riwayat relevan, terapi, alergi..." required />
            <Field label="A — Assessment (penilaian)" value={sbar.assessment} onChange={updateSbar('assessment')} placeholder="Hasil pengkajian dan interpretasi klinis pengirim..." required />
            <Field label="R — Recommendation (rekomendasi)" value={sbar.recommendation} onChange={updateSbar('recommendation')} placeholder="Tindakan atau respons yang diminta..." required />
          </div>
          <div className="cws-workflow"><b>Alur komunikasi</b><div><span className="current">Draft</span><i>→</i><span>Sent</span><i>→</i><span>Acknowledged</span><i>→</i><span>In Progress</span><i>→</i><span>Completed</span></div></div>
          <div className="cws-actions"><span>{sbarStatus==='sent' ? 'SBAR sudah dikirim; penerima harus melakukan acknowledgement.' : sbarValid ? 'Penerima terverifikasi dan seluruh kolom wajib terisi.' : 'Pilih penerima dari direktori dan lengkapi seluruh kolom wajib.'}</span><div className="cws-action-buttons"><button className="btn" onClick={saveSbar} disabled={!sbarValid || savingSbar || sbarStatus==='sent'}>{savingSbar ? "Menyimpan…" : "Simpan draft"}</button><button className="btn primary" onClick={sendSbarNow} disabled={!sbarId || sbarStatus!=='draft' || sendingSbar}><Send size={15} /> {sendingSbar ? "Mengirim…" : "Kirim SBAR"}</button></div></div>
        </div>}

        {active === 'ADIME' && <div className="cws-form">
          <div className="cws-form-intro"><div><h3>ADIME — Asuhan Gizi</h3><p>Dokumentasi proses asuhan gizi oleh ahli gizi sesuai kewenangan klinis.</p></div><span className="cws-status-pill pending">UI + API draft</span></div>
          <div className="cws-adime-list">
            <Field label="A — Assessment (pengkajian gizi)" value={adime.assessment} onChange={updateAdime('assessment')} placeholder="Antropometri, riwayat asupan, pemeriksaan fisik, laboratorium, kondisi klinis..." required rows={4} />
            <Field label="D — Diagnosis gizi" value={adime.diagnosis} onChange={updateAdime('diagnosis')} placeholder="Pilih/masukkan diagnosis gizi dan etiologi serta tanda/gejala..." required />
            <Field label="I — Intervention (intervensi gizi)" value={adime.intervention} onChange={updateAdime('intervention')} placeholder="Preskripsi diet, target energi/protein/cairan, edukasi, koordinasi..." required rows={4} />
            <Field label="M — Monitoring" value={adime.monitoring} onChange={updateAdime('monitoring')} placeholder="Parameter, target, frekuensi pemantauan, toleransi asupan..." required />
            <Field label="E — Evaluation (evaluasi)" value={adime.evaluation} onChange={updateAdime('evaluation')} placeholder="Capaian target, respons pasien, revisi rencana asuhan..." required />
          </div>
          <div className="cws-actions"><span>{adimeStatus==='signed' ? 'ADIME sudah ditandatangani dan tidak dapat diubah.' : adimeValid ? 'Lengkapi dan simpan draft sebelum tanda tangan ahli gizi.' : 'A–D–I–M–E wajib dilengkapi sebelum tanda tangan.'}</span><div className="cws-action-buttons"><button className="btn" onClick={saveAdime} disabled={!adimeValid || savingAdime || adimeStatus==='signed'}>{savingAdime ? "Menyimpan…" : "Simpan draft ADIME"}</button><button className="btn primary" onClick={signAdimeNow} disabled={!adimeId || !adimeValid || signingAdime || adimeStatus==='signed'}><ShieldCheck size={15} /> {signingAdime ? "Menandatangani…" : "Tanda tangani"}</button></div></div>
        </div>}
      </section>
    </div>
  </div>;
}
