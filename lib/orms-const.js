/* ORMS — konstanta bersama klien & server (label, tahapan journey, item checklist WHO, skor Aldrete). */
export const SOURCE = { RWJ: 'Rawat Jalan', IGD: 'IGD', RWI: 'Rawat Inap' };
export const URGENCY = {
  EMERGENCY: { label: 'Emergensi (Cito)', short: 'Cito', tone: 'bad', target: '≤ 1 jam', rank: 1 },
  URGENT: { label: 'Urgen', short: 'Urgen', tone: 'warn', target: '≤ 24 jam', rank: 2 },
  SEMI: { label: 'Semi-urgen', short: 'Semi', tone: 'info', target: '≤ 72 jam', rank: 3 },
  ELECTIVE: { label: 'Elektif', short: 'Elektif', tone: 'ok', target: 'Terjadwal', rank: 4 },
};
export const PATHWAY = { ODC: 'One Day Care', RWI: 'Rawat Inap', RJ: 'Rawat Jalan (lokal)' };
export const ANESTHESIA = { GENERAL: 'Anestesi umum', REGIONAL: 'Regional', LOCAL: 'Lokal', SEDATION: 'Sedasi', COMBINED: 'Kombinasi', TBD: 'Belum ditentukan' };
export const LATERALITY = { NA: 'Tidak berlaku', RIGHT: 'KANAN', LEFT: 'KIRI', BILATERAL: 'BILATERAL', MIDLINE: 'Garis tengah' };
export const DESTINATION = { PACU: 'PACU → ruang asal', RWI: 'Rawat inap (via PACU)', ICU: 'ICU', HCU: 'HCU', ODC: 'One Day Care', RJ: 'Pulang (rawat jalan)' };
export const REQ_STATUS = {
  DRAFT: ['Draft', 'mute'], SUBMITTED: ['Menunggu verifikasi', 'info'], CLARIFICATION: ['Perlu klarifikasi', 'warn'], ACCEPTED: ['Masuk antrean', 'ok'],
  REJECTED: ['Ditolak', 'bad'], SCHEDULED: ['Terjadwal', 'ok'], DONE: ['Selesai', 'ok'], CANCELLED: ['Dibatalkan', 'mute'],
};
export const CASE_STATUS = {
  PLANNED: ['Direncanakan', 'mute'], CONFIRMED: ['Terjadwal', 'info'], PREPARATION: ['Persiapan', 'info'], IN_OR: ['Di kamar operasi', 'warn'],
  SIGNED_IN: ['Sign In selesai', 'warn'], IN_PROCEDURE: ['Operasi berlangsung', 'bad'], SIGNED_OUT: ['Sign Out selesai', 'warn'], RECOVERY: ['Pemulihan (PACU)', 'info'],
  COMPLETED: ['Selesai', 'ok'], ABORTED: ['Dihentikan', 'bad'], CANCELLED: ['Dibatalkan', 'mute'],
};
export const PROC_STATUS = { PLANNED: ['Rencana', 'mute'], VERIFIED: ['Terverifikasi', 'info'], IN_PROGRESS: ['Berlangsung', 'bad'], COMPLETED: ['Selesai', 'ok'], NOT_PERFORMED: ['Tidak dikerjakan', 'mute'], ABORTED: ['Dihentikan', 'bad'] };
export const ACTIVE_CASE = ['PLANNED', 'CONFIRMED', 'PREPARATION', 'IN_OR', 'SIGNED_IN', 'IN_PROCEDURE', 'SIGNED_OUT', 'RECOVERY'];
export const IN_ROOM = ['IN_OR', 'SIGNED_IN', 'IN_PROCEDURE', 'SIGNED_OUT'];

/* Journey pasien bedah: permintaan → pulih. key = id tahap; dipakai roadmap EHR & command center */
export const STAGES = [
  ['request', 'Permintaan', 'Dokter membuat permintaan dari encounter aktif'],
  ['triage', 'Verifikasi & Triase', 'IBS memverifikasi kelengkapan & prioritas klinis'],
  ['schedule', 'Penjadwalan', 'Kamar, waktu, operator & anestesi ditetapkan'],
  ['prep', 'Persiapan', 'Consent, pra-anestesi, penandaan lokasi, puasa'],
  ['signin', 'Sign In', 'Sebelum induksi anestesi'],
  ['timeout', 'Time Out', 'Sebelum insisi kulit'],
  ['procedure', 'Tindakan', 'Prosedur per operator / KSM'],
  ['signout', 'Sign Out', 'Sebelum pasien meninggalkan kamar'],
  ['recovery', 'Pemulihan', 'PACU — skor Aldrete'],
  ['handover', 'Serah Terima', 'Diterima unit tujuan'],
];

/* Persiapan pra-bedah (blueprint 6.2 "Persiapan operasi"). auto = dihitung dari RME, bukan diisi manual */
export const PREP_ITEMS = [
  ['identity', 'Identitas 2 penanda & gelang terpasang', true],
  ['fasting', 'Puasa sesuai protokol', true],
  ['allergy', 'Alergi dikonfirmasi ulang', true],
  ['skin', 'Persiapan kulit / area operasi', false],
  ['iv', 'Akses intravena terpasang', false],
  ['jewelry', 'Perhiasan, gigi palsu & lensa dilepas', false],
  ['blood', 'Darah tersedia / sudah dipesan', false, 'blood'],
  ['implant', 'Implan / alat khusus dikonfirmasi', false, 'implant'],
  ['bed', 'Bed pascaoperasi (ICU/HCU) dikonfirmasi', false, 'icu'],
];

/* WHO Surgical Safety Checklist — item disahkan RS dapat disesuaikan; req = wajib (hard-stop) */
export const CHECKLIST = {
  SIGN_IN: { label: 'Sign In', when: 'Sebelum induksi anestesi', items: [
    ['identity', 'Pasien mengonfirmasi identitas, lokasi, prosedur & persetujuan', true],
    ['site', 'Lokasi operasi ditandai / tidak berlaku', true],
    ['machine', 'Mesin & obat anestesi telah diperiksa lengkap', true],
    ['oximeter', 'Pulse oximeter terpasang & berfungsi', true],
    ['allergy', 'Riwayat alergi diketahui', true],
    ['airway', 'Risiko jalan napas sulit / aspirasi dinilai (alat & bantuan siap)', true],
    ['bleeding', 'Risiko perdarahan > 500 ml (7 ml/kg anak) dinilai; akses & cairan siap', true],
  ] },
  TIME_OUT: { label: 'Time Out', when: 'Sebelum insisi kulit', items: [
    ['team', 'Semua anggota tim memperkenalkan nama & peran', true],
    ['confirm', 'Konfirmasi nama pasien, prosedur & lokasi insisi (kanan/kiri)', true],
    ['antibiotic', 'Antibiotik profilaksis diberikan ≤ 60 menit / tidak berlaku', true],
    ['surgeon', 'Operator: langkah kritis, durasi, antisipasi perdarahan', true],
    ['anesth', 'Anestesi: perhatian khusus pasien', true],
    ['nurse', 'Perawat: sterilitas terkonfirmasi, masalah alat', true],
    ['imaging', 'Pencitraan penting ditampilkan / tidak berlaku', false],
  ] },
  SIGN_OUT: { label: 'Sign Out', when: 'Sebelum pasien keluar kamar operasi', items: [
    ['procname', 'Nama prosedur yang dilakukan dicatat', true],
    ['count', 'Hitungan instrumen, kassa & jarum lengkap', true],
    ['specimen', 'Spesimen diberi label (termasuk nama pasien) / tidak ada', true],
    ['equipment', 'Masalah peralatan dicatat / tidak ada', true],
    ['recovery', 'Perhatian utama pemulihan & tata laksana disampaikan', true],
  ] },
};
export const PHASES = ['SIGN_IN', 'TIME_OUT', 'SIGN_OUT'];

/* Skor Aldrete modifikasi (0–2 per komponen, total 10). Layak pindah ≥ 9 */
export const ALDRETE = [
  ['activity', 'Aktivitas', ['Tidak dapat menggerakkan ekstremitas', 'Menggerakkan 2 ekstremitas', 'Menggerakkan 4 ekstremitas']],
  ['respiration', 'Pernapasan', ['Apnea', 'Dispnea / napas terbatas', 'Napas dalam & batuk bebas']],
  ['circulation', 'Sirkulasi (TD)', ['± > 50% nilai pra-anestesi', '± 20–50% nilai pra-anestesi', '± ≤ 20% nilai pra-anestesi']],
  ['consciousness', 'Kesadaran', ['Tidak berespons', 'Bangun bila dipanggil', 'Sadar penuh']],
  ['spo2', 'Saturasi O₂', ['< 90% meski dengan O₂', '≥ 90% dengan O₂', '> 92% udara ruang']],
];
export const ALDRETE_OK = 9;

export const EVENT = {
  REQUEST_SUBMITTED: 'Permintaan operasi dibuat', REQUEST_UPDATED: 'Permintaan diperbarui', REQUEST_ACCEPTED: 'Diterima ke antrean IBS', REQUEST_CLARIFICATION: 'Dikembalikan untuk klarifikasi',
  REQUEST_REJECTED: 'Permintaan ditolak', REQUEST_CANCELLED: 'Permintaan dibatalkan', PRIORITY_SET: 'Prioritas klinis diubah',
  CASE_SCHEDULED: 'Dijadwalkan', CASE_RESCHEDULED: 'Jadwal diubah', SCHEDULE_OVERRIDE: 'Override konflik jadwal', CASE_CANCELLED: 'Case dibatalkan', CASE_ABORTED: 'Case dihentikan',
  PREP_SAVED: 'Persiapan diperbarui', PREANESTH_SAVED: 'Asesmen pra-anestesi', MARKING_SAVED: 'Penandaan fisik diperbarui', SITE_PLAN_SAVED: 'Rencana lokasi digital (3D) disimpan', PROCEDURE_ADDED: 'Prosedur ditambahkan',
  PATIENT_IN_OR: 'Pasien masuk kamar operasi', SIGN_IN: 'Sign In selesai', ANESTHESIA_START: 'Induksi anestesi', TIME_OUT: 'Time Out selesai',
  PROCEDURE_START: 'Insisi / prosedur dimulai', PROCEDURE_END: 'Prosedur selesai', PROCEDURE_NOT_PERFORMED: 'Prosedur tidak dikerjakan', SIGN_OUT: 'Sign Out selesai',
  OUT_OF_OR: 'Pasien keluar kamar → PACU', PACU_SCORE: 'Observasi pemulihan', HANDOVER: 'Serah terima ke unit tujuan', REPORT_SIGNED: 'Laporan operasi ditandatangani',
  REPORT_ADDENDUM: 'Addendum laporan', EMERGENCY_EXCEPTION: 'Pengecualian emergensi (consent)', ANESTHESIA_END: 'Anestesi selesai',
  KIT_LINKED: 'Resep / paket operasi ditautkan', KIT_PREPARED: 'Kesiapan instrumen & alat paket diperbarui',
};
export const aldreteTotal = o => ALDRETE.reduce((n, [k]) => n + (Number(o?.[k]) || 0), 0);

/* ---------- Paket operasi dari Resep (v0.104.0) ----------
   Dokter menautkan resep (obat + daftar instrumen/alkes/persiapan di cws.prescription.prep) ke permintaan operasi.
   IBS menandai kesiapan alat per item di orms.surgical_case.prep._kit ({ "<no resep>#<urutan>": { v, by, by_name, at } }); obat diikuti dari status Farmasi.
   KIT_REQUIRED=false: kesiapan paket tampil di daftar kesiapan tetapi TIDAK menjadi hard-stop "pasien masuk kamar operasi" (asumsi kerja; ubah ke true
   bila SOP Instalasi Bedah Sentral mewajibkannya). Hanya instrumen & alkes yang dihitung kesiapan; "persiapan pasien" tetap dicatat lewat Checklist persiapan. */
export const KIT_CATS = { instrumen: 'Instrumen', alkes: 'Alkes / BMHP', persiapan: 'Persiapan pasien' };
export const KIT_GEAR = ['instrumen', 'alkes'];
export const KIT_REQUIRED = false;
export const kitKey = (number, i) => `${number}#${i}`;
/* Tahap Farmasi resep untuk tampilan IBS */
export function rxStage(rx) {
  if (rx.status === 'dispensed') return ['Diserahkan', 'ok'];
  if (rx.status === 'verified') return rx.labeled_at ? ['Siap diserahkan', 'info'] : rx.compounded_at ? ['Etiket', 'info'] : ['Diracik / disiapkan', 'info'];
  return ['Menunggu telaah farmasi', 'warn'];
}
/* rxList: resep tertaut (dengan prep.items & items); ticks: prep._kit milik case (kosong bila belum dijadwalkan) */
export function kitSummary(rxList = [], ticks = {}) {
  const items = [];
  for (const rx of rxList) (rx.prep?.items || []).forEach((x, i) => {
    const key = kitKey(rx.number, i); const t = ticks?.[key];
    items.push({ key, rx: rx.number, cat: x.cat, name: x.name, qty: x.qty ?? null, unit: x.unit || '', note: x.note || '', done: !!t?.v, by_name: t?.v ? t.by_name || '' : '', at: t?.v ? t.at || null : null });
  });
  const gear = items.filter(x => KIT_GEAR.includes(x.cat));
  const done = rxList.filter(r => r.status === 'dispensed').length;
  const stage = rxList.some(r => r.status === 'ordered') ? 'ordered' : rxList.length && done === rxList.length ? 'dispensed' : rxList.length ? 'verified' : null;
  return { rx: rxList.length, list: rxList, items, gear_total: gear.length, gear_done: gear.filter(x => x.done).length, drug_state: stage, drug_done: done, cito: rxList.some(r => r.cito) };
}
