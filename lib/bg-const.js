/* Konstanta Pelayanan Darah & Gizi — dipakai server & klien (tanpa 'server-only'). */

/* Komponen darah (Permenkes 91/2015). [kode, nama, singkat, volume tipikal ml, petunjuk indikasi (advisori, keputusan klinis tetap DPJP)] */
export const COMPONENTS = [
  ['PRC', 'Packed Red Cells', 'PRC', 250, 'Umumnya dipertimbangkan bila Hb < 7 g/dL atau anemia simptomatik/perdarahan aktif.'],
  ['PRC_LD', 'PRC Leukodepleted', 'PRC-LD', 250, 'Pasien transfusi berulang / riwayat reaksi febris non-hemolitik.'],
  ['WE', 'Washed Erythrocyte', 'WE', 200, 'Riwayat reaksi alergi berat terhadap plasma / defisiensi IgA.'],
  ['WB', 'Whole Blood', 'WB', 350, 'Perdarahan masif dengan kebutuhan volume & sel darah merah.'],
  ['TC', 'Trombosit Konsentrat', 'TC', 50, 'Umumnya bila trombosit < 10.000/µL, atau < 50.000/µL dengan perdarahan/prosedur invasif.'],
  ['TC_APH', 'Trombosit Apheresis', 'TC-Aph', 250, 'Kebutuhan trombosit dosis tinggi dari donor tunggal.'],
  ['FFP', 'Fresh Frozen Plasma', 'FFP', 200, 'Defisiensi faktor koagulasi (mis. INR > 1,5) dengan perdarahan / prosedur.'],
  ['CRYO', 'Kriopresipitat', 'Cryo', 30, 'Fibrinogen rendah (< 100–150 mg/dL) dengan perdarahan.'],
];
export const COMPONENT = Object.fromEntries(COMPONENTS.map(c => [c[0], { code: c[0], name: c[1], short: c[2], vol: c[3], hint: c[4] }]));

export const BLOOD_PRIORITY = {
  terencana: ['Terencana', 'Operasi / tindakan elektif — isi tanggal dibutuhkan', 'mute'],
  biasa: ['Biasa', 'Dalam 1×24 jam', 'info'],
  cito: ['Cito', 'Segera (≤ 1 jam)', 'warn'],
  darurat: ['Darurat', 'Tanpa uji silang lengkap — tanggung jawab DPJP', 'bad'],
};
export const BLOOD_STATUS = {
  requested: ['Permintaan baru', 'warn'], received: ['Sampel diterima', 'info'], processing: ['Uji silang', 'info'], ready: ['Siap diambil', 'ok'],
  issued: ['Diserahkan ke ruangan', 'ok'], transfusing: ['Sedang transfusi', 'brand'], completed: ['Selesai', 'mute'], cancelled: ['Dibatalkan', 'mute'], rejected: ['Sampel ditolak', 'bad'],
};
export const UNIT_STATUS = { ready: ['Siap', 'ok'], issued: ['Diserahkan', 'info'], transfusing: ['Transfusi berjalan', 'brand'], transfused: ['Selesai', 'mute'], returned: ['Dikembalikan', 'warn'], discarded: ['Dimusnahkan', 'bad'] };
export const REACTION_SIGNS = ['Demam / menggigil', 'Urtikaria / gatal', 'Sesak / mengi', 'Hipotensi', 'Takikardia', 'Nyeri dada / pinggang', 'Urin gelap / hemoglobinuria', 'Mual / muntah', 'Gelisah'];
export const TOBS_PHASE = { pre: 'Sebelum transfusi', '15m': '15 menit pertama', mid: 'Selama transfusi', end: 'Selesai transfusi', reaction: 'Saat reaksi' };

/* Diet (Permenkes 78/2013 PGRS & Penuntun Diet). Bentuk makanan & jenis diet. */
export const DIET_FORMS = {
  biasa: ['Makanan biasa', 'Tekstur normal'], lunak: ['Makanan lunak', 'Nasi tim / lauk lunak'], saring: ['Makanan saring', 'Bubur saring / blender'],
  cair: ['Makanan cair', 'Cair penuh / jernih'], enteral: ['Enteral (sonde)', 'Formula via selang'], puasa: ['Puasa (NPO)', 'Tidak diberi makan/minum'],
};
export const DIET_TYPES = [
  ['TKTP', 'Tinggi Kalori Tinggi Protein'], ['DM', 'Diabetes Melitus'], ['RG', 'Rendah Garam'], ['RP', 'Rendah Protein'], ['GINJAL_HD', 'Ginjal (Hemodialisis)'],
  ['JANTUNG', 'Jantung'], ['LAMBUNG', 'Lambung'], ['HATI', 'Hati'], ['RL', 'Rendah Lemak'], ['RK', 'Rendah Kolesterol'], ['RPUR', 'Rendah Purin'],
  ['RS', 'Rendah Serat'], ['TS', 'Tinggi Serat'], ['PASCA_OP', 'Pasca Bedah'], ['ALERGI', 'Bebas alergen (lihat alergi)'],
];
export const DIET_TYPE = Object.fromEntries(DIET_TYPES);
export const ROUTES = { oral: 'Oral', ngt: 'NGT', ogt: 'OGT', peg: 'PEG' };
export const MEALS = [['pagi', 'Pagi', '06.30'], ['selingan_pagi', 'Selingan pagi', '10.00'], ['siang', 'Siang', '12.00'], ['selingan_sore', 'Selingan sore', '15.00'], ['sore', 'Sore', '17.30']];
export const MEAL = Object.fromEntries(MEALS.map(m => [m[0], { label: m[1], time: m[2] }]));
export const MAIN_MEALS = ['pagi', 'siang', 'sore'];
export const DIET_STATUS = { ordered: ['Menunggu verifikasi gizi', 'warn'], verified: ['Aktif', 'ok'], stopped: ['Dihentikan', 'mute'], cancelled: ['Dibatalkan', 'mute'] };
export const INTAKE = [[100, 'Habis'], [75, '¾'], [50, '½'], [25, '¼'], [0, 'Tidak dimakan']];

/* Waktu makan pertama yang masih bisa disiapkan dapur (batas order ± 2 jam sebelum jam makan) */
export function nextMeal(now = new Date()) {
  const wib = new Date(now.getTime() + (7 * 60 + now.getTimezoneOffset()) * 60000);
  const hm = wib.getHours() * 60 + wib.getMinutes();
  const day = d => { const x = new Date(wib); x.setDate(x.getDate() + d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  if (hm < 4 * 60 + 30) return { date: day(0), meal: 'pagi' };
  if (hm < 10 * 60) return { date: day(0), meal: 'siang' };
  if (hm < 15 * 60 + 30) return { date: day(0), meal: 'sore' };
  return { date: day(1), meal: 'pagi' };
}
export const todayWib = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

export const REGULATIONS = {
  blood: ['PP No. 7 Tahun 2011 tentang Pelayanan Darah', 'Permenkes No. 91 Tahun 2015 tentang Standar Pelayanan Transfusi Darah', 'Standar Akreditasi RS Kemenkes 2022 — PAP (pelayanan darah & produk darah), SKP 1 (identifikasi), HPK (persetujuan tindakan)'],
  diet: ['Permenkes No. 78 Tahun 2013 tentang Pedoman Pelayanan Gizi Rumah Sakit', 'Standar Akreditasi RS Kemenkes 2022 — PAP (makanan & terapi gizi), skrining & asesmen gizi'],
};
