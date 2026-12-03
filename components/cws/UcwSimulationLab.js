"use client";
import { useMemo, useState } from "react";
import { Activity, AlertTriangle, ArrowRight, BedDouble, ClipboardList, FileText, HeartPulse, Plus, ShieldCheck, Stethoscope } from "lucide-react";

const CASES = [
 {id:"SIM-RJ-001",name:"Pasien Demo A",age:42,sex:"L",service:"Rawat Jalan",unit:"Poli Penyakit Dalam",diagnosis:"Hipertensi (skenario)",events:[["08.00","Registrasi rawat jalan","Admisi"],["08.15","Asesmen awal dan TTV","Perawat"],["08.35","Konsultasi dan CPPT SOAP","Dokter"]]},
 {id:"SIM-IGD-002",name:"Pasien Demo B",age:61,sex:"P",service:"IGD",unit:"Instalasi Gawat Darurat",diagnosis:"Sesak napas (skenario)",events:[["09.00","Registrasi IGD","Admisi"],["09.04","Triage ESI Level 2","Perawat IGD"],["09.12","Asesmen awal dan TTV","Perawat IGD"],["09.25","CPPT dan instruksi dokter","Dokter IGD"]]},
 {id:"SIM-RJMRS-003",name:"Pasien Demo C",age:55,sex:"L",service:"Rawat Jalan",unit:"Poli Jantung",diagnosis:"Gangguan irama jantung (skenario)",events:[["10.00","Registrasi rawat jalan","Admisi"],["10.20","Asesmen dan pemeriksaan poli","Perawat"],["10.45","CPPT dan keputusan MRS","Dokter"]]}
];

export default function UcwSimulationLab() {
 const [caseId,setCaseId]=useState(CASES[0].id);
 const [profession,setProfession]=useState("Perawat");
 const [notes,setNotes]=useState({});
 const [moved,setMoved]=useState({});
 const [handover,setHandover]=useState({});
 const [kind,setKind]=useState("");
 const [draft,setDraft]=useState({});
 const [toast,setToast]=useState("");
 const current=CASES.find(x=>x.id===caseId);
 const inpatient=!!moved[caseId];
 const choices=useMemo(()=>profession==="Ahli Gizi"?["ADIME"]:profession==="Dokter"?["CPPT / SOAP"]:inpatient?["CPPT / SOAP","SBAR"]:["CPPT / SOAP"],[profession,inpatient]);
 const timeline=[...current.events,...(notes[caseId]||[]),...(moved[caseId]?[moved[caseId]]:[]),...(handover[caseId]?[handover[caseId]]:[])].sort((a,b)=>a[0].localeCompare(b[0]));
 function addNote(){
  if(!kind)return;
  const tm=new Date().toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"});
  const summary=Object.entries(draft).filter(([,value])=>String(value||"").trim()).map(([key,value])=>key+": "+value).join(" | ");
  setNotes(v=>({...v,[caseId]:[...(v[caseId]||[]),[tm,kind+" — "+(summary||"Draft dokumentasi simulasi"),profession+" · Draft"]]}));
  setToast(kind+" ditambahkan ke timeline simulasi.");setDraft("");setKind("");
 }
 function admit(){
  if(inpatient)return;
  const tm=new Date().toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"});
  setMoved(v=>({...v,[caseId]:[tm,"Episode dilanjutkan ke Rawat Inap · Ruang Demo / Bed D-01","Admisi · Simulasi"]}));
  setToast("Transisi MRS berhasil disimulasikan; episode asal tetap tercatat.");
 }
 function receive(){
  const tm=new Date().toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"});
  setHandover(v=>({...v,[caseId]:[tm,"Timbang terima diterima; informasi kondisi dan tugas tertunda dibaca","Perawat penerima · Simulasi"]}));
  setToast("Penerimaan timbang terima ditambahkan ke timeline.");
 }
 return <main className="ucwl">
  <header className="ucwl-head"><div className="ucwl-eyebrow">RME NOTOPURO</div><span className="ucwl-demo"><ShieldCheck size={15}/> MODE SIMULASI</span></header>
  <div className="ucwl-banner"><AlertTriangle size={18}/><span><b>Data sintetis untuk demonstrasi.</b> Tidak terhubung ke database klinis, billing, klaim, atau SATUSEHAT.</span></div>
  <section className="ucwl-toolbar"><label>Skenario pasien<select value={caseId} onChange={e=>{setCaseId(e.target.value);setKind("");setToast("");}}>{CASES.map(c=><option key={c.id} value={c.id}>{c.id} · {c.service}</option>)}</select></label><label>Profesi aktif<select value={profession} onChange={e=>{setProfession(e.target.value);setKind("");}}>{["Perawat","Dokter","Bidan","Ahli Gizi","Fisioterapis","Apoteker"].map(p=><option key={p}>{p}</option>)}</select></label></section>
  <section className="ucwl-patient"><div className="ucwl-avatar">{current.sex}</div><div className="ucwl-patient-main"><div className="ucwl-patient-title">{current.name} <span className="ucwl-chip">DEMO</span></div><div className="ucwl-meta">RM {current.id} · {current.age} tahun · {current.sex==="P"?"Perempuan":"Laki-laki"}</div><div className="ucwl-meta">{inpatient?"Rawat Inap · Ruang Demo / Bed D-01":current.unit}</div></div><div className="ucwl-status"><span>{inpatient?"RAWAT INAP":current.service.toUpperCase()}</span><small>{current.id}</small></div></section>
  <div className="ucwl-grid"><section className="ucwl-main">
   <div className="ucwl-card"><div className="ucwl-section-title"><div><h2>Timeline klinis</h2><p>Urutan aktivitas dalam episode pelayanan</p></div><span>{timeline.length} aktivitas</span></div><div className="ucwl-timeline">{timeline.map((e,i)=><div className="ucwl-event" key={i}><span className="ucwl-dot"/><time>{e[0]}</time><div><b>{e[1]}</b><small>{e[2]}</small></div></div>)}</div></div>
   <div className="ucwl-card"><div className="ucwl-section-title"><div><h2>Buat dokumentasi</h2><p>Jenis dokumentasi mengikuti profesi dan setting pelayanan</p></div><FileText size={19}/></div><div className="ucwl-actions">{choices.map(c=><button className="ucwl-action" key={c} onClick={()=>{setKind(c);setDraft({});}}><Plus size={17}/><span><b>{c}</b><small>{c==="SBAR"?"Komunikasi klinis dan instruksi dokter":c==="ADIME"?"Asuhan gizi": "Catatan perkembangan pasien"}</small></span><ArrowRight size={16}/></button>)}</div>
    {kind&&<div className="ucwl-editor"><div className="ucwl-section-title"><div><h3>Draft {kind}</h3><p>Field terstruktur · tersimpan lokal pada simulasi</p></div><button className="ucwl-textbtn" onClick={()=>setKind("")}>Batal</button></div>
     {(kind==="CPPT / SOAP"?["S · Subjektif","O · Objektif","A · Asesmen","P · Rencana"]:kind==="SBAR"?["S · Situation","B · Background","A · Assessment","R · Recommendation","Instruksi dokter","Read-back / konfirmasi"]:["A · Assessment","D · Diagnosis gizi","I · Intervention","M · Monitoring","E · Evaluation"]).map((field)=><label key={field}>{field}<textarea rows="2" value={draft[field]||""} onChange={e=>setDraft(v=>({...v,[field]:e.target.value}))} placeholder={"Isi "+field.toLowerCase()+"..."} /></label>)}
     <button className="ucwl-primary" onClick={addNote}>Simpan draft simulasi</button></div>}
   </div>
   {inpatient&&<div className="ucwl-card"><div className="ucwl-section-title"><div><h2>Timbang terima per pasien</h2><p>Konfirmasi penerimaan informasi antarperawat</p></div><ClipboardList size={19}/></div><div className="ucwl-sbar"><b>Ringkasan SBAR</b><p><b>S:</b> {current.diagnosis}</p><p><b>B:</b> Riwayat episode dan catatan sebelumnya tersedia pada timeline.</p><p><b>A:</b> Tinjau kondisi, TTV, alergi, risiko, dan hasil pemeriksaan.</p><p><b>R:</b> Lanjutkan tugas tertunda dan eskalasi perubahan kondisi sesuai prosedur.</p></div><button className="ucwl-primary" onClick={receive}>Terima timbang terima</button></div>}
  </section><aside className="ucwl-side">
   <div className="ucwl-card"><div className="ucwl-section-title"><div><h2>Ringkasan klinis</h2><p>Konteks skenario pasien</p></div><HeartPulse size={19}/></div><div className="ucwl-summary-row"><span>Diagnosis skenario</span><b>{current.diagnosis}</b></div><div className="ucwl-summary-row"><span>TTV / EWS</span><b>Belum diinput · demo</b></div><div className="ucwl-summary-row"><span>Alergi / risiko</span><b>Belum diinput · demo</b></div></div>
   <div className="ucwl-card"><div className="ucwl-section-title"><div><h2>Perpindahan layanan</h2><p>Uji keputusan MRS</p></div><BedDouble size={19}/></div><p className="ucwl-muted">{inpatient?"Pasien berada pada episode rawat inap simulasi.":"Simulasikan pasien masuk rawat inap dari IGD atau rawat jalan."}</p><button className="ucwl-primary" disabled={inpatient} onClick={admit}>{inpatient?"Sudah MRS":"Simulasikan MRS"}</button><small className="ucwl-footnote">Tidak membuat admission atau alokasi bed produksi.</small></div>
   <div className="ucwl-card"><div className="ucwl-section-title"><div><h2>Aturan dokumentasi</h2><p>Sesuai kesepakatan alur UCW</p></div><Stethoscope size={19}/></div><div className="ucwl-rule"><b>Rawat jalan</b><span>Perawat/bidan: CPPT</span></div><div className="ucwl-rule"><b>Rawat inap</b><span>Perawat/bidan: CPPT + SBAR</span></div><div className="ucwl-rule"><b>Ahli gizi</b><span>ADIME sesuai kewenangan</span></div><div className="ucwl-rule"><b>Dokter</b><span>CPPT / SOAP</span></div></div>
  </aside></div>
  {toast&&<div className="ucwl-toast" role="status">{toast} <button onClick={()=>setToast("")}>Tutup</button></div>}
  <footer className="ucwl-footer"><Activity size={14}/> UCW Simulation Lab · Seluruh aksi hanya mengubah state halaman demo.</footer>
 </main>;
}
