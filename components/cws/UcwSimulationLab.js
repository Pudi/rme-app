"use client";
import { useMemo, useState } from "react";
import { Activity, AlertTriangle, ArrowRight, BedDouble, CheckCircle2, ClipboardList, Clock3, FileText, FlaskConical, HeartPulse, Plus, Search, ShieldCheck, Stethoscope, UserRound } from "lucide-react";

const CASES = [
 {id:"SIM-RJ-001",name:"Pasien Demo A",age:42,sex:"L",service:"Rawat Jalan",unit:"Poli Penyakit Dalam",diagnosis:"Hipertensi (skenario)",status:"Menunggu pemeriksaan",priority:"Reguler",events:[["08.00","Registrasi rawat jalan","Admisi"],["08.15","Asesmen awal dan TTV","Perawat"],["08.35","Konsultasi dan CPPT SOAP","Dokter"]]},
 {id:"SIM-IGD-002",name:"Pasien Demo B",age:61,sex:"P",service:"IGD",unit:"Instalasi Gawat Darurat",diagnosis:"Sesak napas (skenario)",status:"Dalam observasi",priority:"ESI Level 2",events:[["09.00","Registrasi IGD","Admisi"],["09.04","Triage ESI Level 2","Perawat IGD"],["09.12","Asesmen awal dan TTV","Perawat IGD"],["09.25","CPPT dan instruksi dokter","Dokter IGD"]]},
 {id:"SIM-RJMRS-003",name:"Pasien Demo C",age:55,sex:"L",service:"Rawat Jalan",unit:"Poli Jantung",diagnosis:"Gangguan irama jantung (skenario)",status:"Keputusan MRS",priority:"Perlu tindak lanjut",events:[["10.00","Registrasi rawat jalan","Admisi"],["10.20","Asesmen dan pemeriksaan poli","Perawat"],["10.45","CPPT dan keputusan MRS","Dokter"]]}
];

const fmtTime=()=>new Date().toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"});
export default function UcwSimulationLab(){
 const [caseId,setCaseId]=useState(CASES[0].id);
 const [profession,setProfession]=useState("Perawat");
 const [notes,setNotes]=useState({});
 const [moved,setMoved]=useState({});
 const [handover,setHandover]=useState({});
 const [kind,setKind]=useState("");
 const [draft,setDraft]=useState({});
 const [toast,setToast]=useState("");
 const [filter,setFilter]=useState("Semua");
 const [search,setSearch]=useState("");
 const current=CASES.find(x=>x.id===caseId);
 const inpatient=!!moved[caseId];
 const choices=useMemo(()=>profession==="Ahli Gizi"?["ADIME"]:profession==="Dokter"?["CPPT / SOAP"]:inpatient?["CPPT / SOAP","SBAR"]:["CPPT / SOAP"],[profession,inpatient]);
 const timeline=[...current.events,...(notes[caseId]||[]),...(moved[caseId]?[moved[caseId]]:[]),...(handover[caseId]?[handover[caseId]]:[])].sort((a,b)=>a[0].replace(".",":").localeCompare(b[0].replace(".",":")));
 const visibleCases=CASES.filter(c=>(filter==="Semua"||(filter==="RJ"&&c.service==="Rawat Jalan")||(filter==="IGD"&&c.service==="IGD")||(filter==="RI"&&!!moved[c.id]))&&(c.name+" "+c.id+" "+c.unit).toLowerCase().includes(search.toLowerCase()));
 function addNote(){
  if(!kind)return;
  const summary=Object.entries(draft).filter(([,v])=>String(v||"").trim()).map(([k,v])=>k+": "+v).join(" | ");
  if(!summary){setToast("Isi minimal satu bagian dokumentasi sebelum menyimpan.");return;}
  setNotes(v=>({...v,[caseId]:[...(v[caseId]||[]),[fmtTime(),kind+" — "+summary,profession+" · Draft simulasi"]]}));
  setToast(kind+" ditambahkan ke timeline simulasi.");setDraft({});setKind("");
 }
 function admit(){
  if(inpatient)return;
  setMoved(v=>({...v,[caseId]:[fmtTime(),"Episode baru Rawat Inap · Ruang Demo / Bed D-01","Admisi · Simulasi"]}));
  setToast("Transisi ke episode Rawat Inap berhasil disimulasikan.");
 }
 function receive(){
  if(handover[caseId])return;
  setHandover(v=>({...v,[caseId]:[fmtTime(),"Timbang terima diterima; kondisi dan tugas tertunda telah ditinjau","Perawat penerima · Simulasi"]}));
  setToast("Penerimaan timbang terima ditambahkan ke timeline.");
 }
 const counts={all:CASES.length,rj:CASES.filter(c=>c.service==="Rawat Jalan").length,igd:CASES.filter(c=>c.service==="IGD").length,ri:Object.keys(moved).length};
 return <main className="ucwl ucwl-pro">
  <header className="ucwl-head"><div><div className="ucwl-eyebrow">RSUD R.T. NOTOPURO · REKAM MEDIS ELEKTRONIK</div><h1>Ruang Kerja Klinis</h1><p>Workspace terpadu PPA · data demonstrasi</p></div><span className="ucwl-demo"><ShieldCheck size={15}/> MODE SIMULASI</span></header>
  <div className="ucwl-banner"><AlertTriangle size={18}/><span><b>Lingkungan simulasi.</b> Seluruh pasien dan aktivitas di halaman ini sintetis, tidak terhubung ke database klinis, billing, klaim, atau SATUSEHAT.</span></div>
  <section className="ucwl-kpis">
   <button className={"ucwl-kpi "+(filter==="Semua"?"active":"")} onClick={()=>setFilter("Semua")}><span><UserRound size={17}/> Pasien simulasi</span><b>{counts.all}</b><small>Semua layanan</small></button>
   <button className={"ucwl-kpi "+(filter==="RJ"?"active":"")} onClick={()=>setFilter("RJ")}><span><Stethoscope size={17}/> Rawat Jalan</span><b>{counts.rj}</b><small>Poliklinik</small></button>
   <button className={"ucwl-kpi "+(filter==="IGD"?"active":"")} onClick={()=>setFilter("IGD")}><span><Activity size={17}/> IGD</span><b>{counts.igd}</b><small>Gawat darurat</small></button>
   <button className={"ucwl-kpi "+(filter==="RI"?"active":"")} onClick={()=>setFilter("RI")}><span><BedDouble size={17}/> Rawat Inap</span><b>{counts.ri}</b><small>Episode simulasi</small></button>
  </section>
  <div className="ucwl-workspace">
   <aside className="ucwl-queue">
    <div className="ucwl-queue-head"><div><h2>Worklist pasien</h2><p>Pilih pasien untuk membuka workspace</p></div><span className="ucwl-queue-count">{visibleCases.length}</span></div>
    <div className="ucwl-search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari nama, nomor RM, unit…"/></div>
    <div className="ucwl-filter">{["Semua","RJ","IGD","RI"].map(f=><button key={f} className={filter===f?"on":""} onClick={()=>setFilter(f)}>{f}</button>)}</div>
    <div className="ucwl-queue-list">{visibleCases.map(c=><button key={c.id} className={"ucwl-queue-item "+(caseId===c.id?"selected":"")} onClick={()=>{setCaseId(c.id);setKind("");setDraft({});setToast("");}}>
      <span className={"ucwl-queue-avatar "+(c.service==="IGD"?"emergency":"")}>{c.sex}</span><span className="ucwl-queue-info"><b>{c.name}</b><small>{c.id}</small><small>{moved[c.id]?"Rawat Inap · Bed D-01":c.unit}</small><em>{moved[c.id]?"RAWAT INAP":c.status}</em></span><ArrowRight size={16}/>
     </button>)}{visibleCases.length===0&&<div className="ucwl-empty">Tidak ada pasien pada filter ini.</div>}</div>
    <div className="ucwl-queue-note"><ShieldCheck size={15}/> Data worklist hanya untuk simulasi.</div>
   </aside>
   <section className="ucwl-clinical">
    <div className="ucwl-patient ucwl-patient-hero"><div className="ucwl-avatar">{current.sex}</div><div className="ucwl-patient-main"><div className="ucwl-patient-title">{current.name} <span className="ucwl-chip">DEMO</span></div><div className="ucwl-meta">RM {current.id} · {current.age} tahun · {current.sex==="P"?"Perempuan":"Laki-laki"}</div><div className="ucwl-meta">{inpatient?"Episode Rawat Inap · Ruang Demo / Bed D-01":current.unit}</div></div><div className="ucwl-status"><span>{inpatient?"RAWAT INAP":current.service.toUpperCase()}</span><small>{current.priority}</small></div></div>
    <section className="ucwl-vitals">
     <div><span><HeartPulse size={16}/> Tanda vital</span><b>Belum diinput</b><small>Data demo</small></div>
     <div><span><Activity size={16}/> EWS</span><b>—</b><small>Belum dinilai</small></div>
     <div><span><AlertTriangle size={16}/> Alergi</span><b>Belum diverifikasi</b><small>Wajib validasi</small></div>
     <div><span><FlaskConical size={16}/> Hasil penunjang</span><b>Belum tersedia</b><small>Lab / radiologi</small></div>
    </section>
    <div className="ucwl-grid"><section className="ucwl-main">
     <div className="ucwl-card"><div className="ucwl-section-title"><div><h2>Timeline klinis</h2><p>Aktivitas episode secara kronologis</p></div><span className="ucwl-count">{timeline.length} aktivitas</span></div><div className="ucwl-timeline">{timeline.map((e,i)=><div className="ucwl-event" key={i}><span className="ucwl-dot"/><time>{e[0]}</time><div><b>{e[1]}</b><small>{e[2]}</small></div></div>)}</div></div>
     <div className="ucwl-card"><div className="ucwl-section-title"><div><h2>Dokumentasi profesional</h2><p>Formulir menyesuaikan profesi dan episode pelayanan</p></div><FileText size={19}/></div>
      <div className="ucwl-profession"><label>Profesi aktif<select value={profession} onChange={e=>{setProfession(e.target.value);setKind("");setDraft({});}}>{["Perawat","Dokter","Bidan","Ahli Gizi","Fisioterapis","Apoteker"].map(p=><option key={p}>{p}</option>)}</select></label><div className="ucwl-profession-hint"><ShieldCheck size={15}/> Simulasi tampilan kewenangan profesi</div></div>
      <div className="ucwl-actions">{choices.map(c=><button className="ucwl-action" key={c} onClick={()=>{setKind(c);setDraft({});}}><Plus size={17}/><span><b>{c}</b><small>{c==="SBAR"?"Komunikasi klinis dan instruksi dokter":c==="ADIME"?"Asuhan gizi": "Catatan perkembangan pasien"}</small></span><ArrowRight size={16}/></button>)}</div>
      {kind&&<div className="ucwl-editor"><div className="ucwl-section-title"><div><h3>Draft {kind}</h3><p>Isi bagian yang relevan · belum menjadi rekam medis resmi</p></div><button className="ucwl-textbtn" onClick={()=>setKind("")}>Batal</button></div>
       {(kind==="CPPT / SOAP"?["S · Subjektif","O · Objektif","A · Asesmen","P · Rencana"]:kind==="SBAR"?["S · Situation","B · Background","A · Assessment","R · Recommendation","Instruksi dokter","Read-back / konfirmasi"]:["A · Assessment","D · Diagnosis gizi","I · Intervention","M · Monitoring","E · Evaluation"]).map(field=><label key={field}>{field}<textarea rows="2" value={draft[field]||""} onChange={e=>setDraft(v=>({...v,[field]:e.target.value}))} placeholder={"Isi "+field.toLowerCase()+"..."}/></label>)}
       <div className="ucwl-editor-actions"><span>Draft lokal · tidak tersimpan ke server</span><button className="ucwl-primary" onClick={addNote}>Tambahkan ke timeline</button></div>
      </div>}
     </div>
     {inpatient&&<div className="ucwl-card"><div className="ucwl-section-title"><div><h2>Timbang terima pasien</h2><p>Konfirmasi informasi antarperawat</p></div><ClipboardList size={19}/></div><div className="ucwl-sbar"><b>Ringkasan SBAR</b><p><b>S:</b> {current.diagnosis}</p><p><b>B:</b> Riwayat episode dan catatan sebelumnya tersedia pada timeline.</p><p><b>A:</b> Tinjau kondisi, TTV, alergi, risiko, dan hasil pemeriksaan.</p><p><b>R:</b> Lanjutkan tugas tertunda dan eskalasi perubahan kondisi sesuai prosedur.</p></div><button className="ucwl-primary" disabled={!!handover[caseId]} onClick={receive}>{handover[caseId]?"Timbang terima sudah diterima":"Konfirmasi terima timbang terima"}</button></div>}
    </section><aside className="ucwl-side">
     <div className="ucwl-card"><div className="ucwl-section-title"><div><h2>Ringkasan klinis</h2><p>Konteks pasien terpilih</p></div><HeartPulse size={19}/></div><div className="ucwl-summary-row"><span>Diagnosis skenario</span><b>{current.diagnosis}</b></div><div className="ucwl-summary-row"><span>Status pelayanan</span><b>{inpatient?"Episode Rawat Inap":"Episode "+current.service}</b></div><div className="ucwl-summary-row"><span>Catatan tersimpan di sesi</span><b>{(notes[caseId]||[]).length} draft simulasi</b></div></div>
     <div className="ucwl-card"><div className="ucwl-section-title"><div><h2>Perpindahan episode</h2><p>Keputusan masuk rawat inap</p></div><BedDouble size={19}/></div><p className="ucwl-muted">{inpatient?"Episode Rawat Inap demo telah dibuat dan ditautkan pada pasien.":"Simulasikan kelanjutan pelayanan ke episode Rawat Inap."}</p><button className="ucwl-primary" disabled={inpatient} onClick={admit}>{inpatient?"Sudah MRS":"Simulasikan keputusan MRS"}</button><small className="ucwl-footnote">Bed D-01 hanya label demo, bukan alokasi bed produksi.</small></div>
     <div className="ucwl-card"><div className="ucwl-section-title"><div><h2>Alur dokumentasi</h2><p>Aturan sesuai rancangan UCW</p></div><Stethoscope size={19}/></div><div className="ucwl-rule"><b>Rawat jalan</b><span>Perawat / bidan: CPPT</span></div><div className="ucwl-rule"><b>Rawat inap</b><span>Perawat / bidan: CPPT + SBAR</span></div><div className="ucwl-rule"><b>Ahli gizi</b><span>ADIME sesuai kewenangan</span></div><div className="ucwl-rule"><b>Dokter</b><span>CPPT / SOAP dan instruksi medis</span></div></div>
     <div className="ucwl-card ucwl-task-card"><div className="ucwl-section-title"><div><h2>Tugas klinis</h2><p>Komponen tahap berikutnya</p></div><CheckCircle2 size={19}/></div><div className="ucwl-task"><Clock3 size={16}/><span><b>Order pemeriksaan</b><small>Belum diaktifkan pada demo ini</small></span></div><div className="ucwl-task"><FlaskConical size={16}/><span><b>Hasil penunjang</b><small>Menunggu integrasi simulasi</small></span></div><div className="ucwl-task"><ClipboardList size={16}/><span><b>Task lintas profesi</b><small>Menunggu workflow task</small></span></div></div>
    </aside></div>
   </section>
  </div>
  {toast&&<div className="ucwl-toast" role="status">{toast}<button onClick={()=>setToast("")}>Tutup</button></div>}
  <footer className="ucwl-footer"><Activity size={14}/> UCW Simulation Lab · Seluruh aksi hanya mengubah state halaman demo.</footer>
 </main>;
}
