/* Konstanta Clinical Pathway Engine — dipakai server & klien. */
export const PROFS = { dokter: 'Dokter', perawat: 'Perawat', bidan: 'Bidan', gizi: 'Ahli gizi', farmasi: 'Farmasi', fisio: 'Fisioterapi', lab: 'Laboratorium', rad: 'Radiologi', tim: 'Tim PPA' };
export const KINDS = { required: ['Wajib', 'brand'], conditional: ['Kondisional', 'warn'], optional: ['Opsional', 'mute'] };
export const ANCHORS = {
  admission: ['Waktu masuk', 'Dihitung dari jam pasien masuk/datang'],
  activation: ['Aktivasi pathway', 'Dihitung dari jam DPJP mengaktifkan pathway'],
  discharge: ['Target pulang', 'Dihitung mundur dari target lama rawat (LOS)'],
  manual: ['Sesuai kondisi', 'Tanpa jadwal tetap — dikerjakan bila ada indikasi'],
};
/* Sumber bukti: aktivitas otomatis dianggap terlaksana bila data ini ada di RME (tanpa input ulang). tab = menu EHR tujuan. */
export const EVIDENCE = {
  manual: { label: 'Konfirmasi manual', tab: null, hint: 'Petugas menandai selesai' },
  note_doctor: { label: 'CPPT dokter ditandatangani', tab: 'soap' },
  note_nurse: { label: 'CPPT perawat/bidan ditandatangani', tab: 'soap' },
  note_gizi: { label: 'CPPT ahli gizi ditandatangani', tab: 'soap' },
  note_farmasi: { label: 'CPPT farmasi ditandatangani', tab: 'soap' },
  note_fisio: { label: 'CPPT fisioterapi ditandatangani', tab: 'soap' },
  note_any: { label: 'CPPT PPA mana pun', tab: 'soap' },
  education: { label: 'CPPT berisi rencana Promotif/edukasi', tab: 'soap' },
  assessment: { label: 'Pengkajian final', tab: 'asm', code: 'form' },
  vital: { label: 'TTV tercatat', tab: 'ttv' },
  order: { label: 'Order penunjang dibuat', tab: 'pen', code: 'service' },
  result: { label: 'Hasil penunjang tervalidasi', tab: 'pen', code: 'service' },
  rx: { label: 'Resep dibuat', tab: 'rx' },
  rx_pulang: { label: 'Resep pulang dibuat', tab: 'rx' },
  diet: { label: 'Order diet dibuat', tab: 'bg' },
  blood: { label: 'Permintaan darah dibuat', tab: 'bg' },
  nursing: { label: 'Rencana asuhan keperawatan', tab: 'soap' },
  diagnosis: { label: 'Diagnosa tercatat', tab: 'dx' },
  consent: { label: 'Persetujuan ditandatangani', tab: 'consent', code: 'consent' },
  discharge: { label: 'Keputusan pulang', tab: 'status' },
};
export const TASK_STATUS = { pending: ['Menunggu', 'mute'], done: ['Selesai', 'ok'], na: ['Tidak berlaku', 'mute'], variance: ['Variance', 'warn'], cancelled: ['Dibatalkan', 'mute'] };
export const VAR_CAT = { pasien: 'Pasien', klinisi: 'Klinisi / tenaga kesehatan', sistem: 'Sistem / sarana', rs: 'Kebijakan / manajemen RS' };
export const VAR_KIND = { terlambat: 'Terlambat', tidak_dilakukan: 'Tidak dilakukan', tambahan: 'Aktivitas tambahan', keluar_pathway: 'Keluar dari pathway', pengecualian: 'Aktivasi dengan pengecualian', lainnya: 'Lainnya' };
export const SETTINGS = { RI: 'Rawat inap', RJ: 'Rawat jalan', IGD: 'IGD' };
export const REVIEW = { none: ['Draf', 'mute'], submitted: ['Menunggu pengesahan', 'warn'], returned: ['Dikembalikan', 'bad'] };
export const PSTATUS = { draft: ['Draf', 'mute'], active: ['Berlaku', 'ok'], retired: ['Arsip', 'mute'] };

/* Format menit relatif menjadi teks ramah: 0 → "saat anchor", 90 → "+1 j 30 mnt", 1440 → "+1 hari" */
export function relText(min) {
  if (min == null) return '—';
  if (!min) return 'saat itu';
  const s = min < 0 ? '−' : '+'; let m = Math.abs(min);
  const d = Math.floor(m / 1440); m -= d * 1440; const h = Math.floor(m / 60); m -= h * 60;
  return s + [d && `${d} hari`, h && `${h} jam`, m && `${m} mnt`].filter(Boolean).join(' ');
}
export const durText = min => (min == null ? '—' : relText(min).replace(/^[+−]/, ''));

/* Validasi master pathway — dipakai server (ajukan/sahkan) & editor (umpan balik langsung) */
/* aktivitas lama (hanya "hari ke-N") dibaca sebagai jadwal relatif terhadap waktu masuk */
export function normAct(a) {
  const legacy = a.offset_min == null && a.anchor !== 'manual';
  return { ...a, kind: a.kind || (a.required ? 'required' : 'optional'),
    offset_min: legacy ? (Math.max(1, a.day_no || 1) - 1) * 1440 : a.offset_min, late_min: a.late_min ?? (a.anchor === 'manual' ? null : 1440), legacy };
}
export function validateTemplate(p) {
  const acts = (p.activities || []).map(normAct);
  const c = [];
  const add = (key, ok, label, msg, level = 'error') => c.push({ key, ok, label, msg: ok ? '' : msg, level: ok ? 'ok' : level });
  add('terminologi', (p.icd10_codes || []).length > 0, 'Terminologi', 'Tambahkan minimal satu kode ICD-10 pemicu.');
  add('kelayakan', (p.inclusion || []).length > 0, 'Kriteria kelayakan', 'Isi minimal satu kriteria inklusi.', 'warn');
  add('aktivitas', acts.length > 0, 'Aktivitas', 'Tambahkan aktivitas pathway.');
  const noProf = acts.filter(a => !PROFS[a.profession]).length;
  add('profesi', acts.length && !noProf, 'Profesi penanggung jawab', `${noProf} aktivitas belum punya profesi.`);
  const noSched = acts.filter(a => a.anchor !== 'manual' && a.offset_min == null).length;
  add('jadwal', acts.length && !noSched, 'Jadwal', `${noSched} aktivitas belum punya waktu target.`);
  const manual = acts.filter(a => a.evidence === 'manual').length;
  add('evidence', acts.length && manual <= Math.ceil(acts.length / 2), 'Sumber bukti', `${manual} dari ${acts.length} aktivitas masih konfirmasi manual — tautkan ke modul RME agar tidak dicatat ganda.`, 'warn');
  const noCode = acts.filter(a => EVIDENCE[a.evidence]?.code && !a.evidence_code && a.evidence !== 'order' && a.evidence !== 'result').length;
  add('kode', !noCode, 'Kode bukti', `${noCode} aktivitas pengkajian/persetujuan belum memilih formulir/template.`);
  add('sumber', !!String(p.source_ref || '').trim(), 'Referensi PPK/PNPK', 'Cantumkan dasar PPK/PNPK yang dipakai.', 'warn');
  return c;
}
