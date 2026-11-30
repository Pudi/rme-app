/* Bab ICD-10 (WHO 2019) sebagai "Kelompok Penyakit" diagnosa klinis. Dipakai di server & klien. */
export const ICD_CHAPTERS = [
  ['I', 'A00', 'B99', 'Penyakit Infeksi dan Parasit Tertentu'],
  ['II', 'C00', 'D48', 'Neoplasma'],
  ['III', 'D50', 'D89', 'Darah, Organ Pembentuk Darah dan Gangguan Imun'],
  ['IV', 'E00', 'E90', 'Endokrin, Nutrisi dan Metabolik'],
  ['V', 'F00', 'F99', 'Gangguan Mental dan Perilaku'],
  ['VI', 'G00', 'G99', 'Sistem Saraf'],
  ['VII', 'H00', 'H59', 'Mata dan Adneksa'],
  ['VIII', 'H60', 'H95', 'Telinga dan Prosesus Mastoid'],
  ['IX', 'I00', 'I99', 'Sistem Sirkulasi'],
  ['X', 'J00', 'J99', 'Sistem Pernapasan'],
  ['XI', 'K00', 'K93', 'Sistem Pencernaan'],
  ['XII', 'L00', 'L99', 'Kulit dan Jaringan Subkutan'],
  ['XIII', 'M00', 'M99', 'Muskuloskeletal dan Jaringan Ikat'],
  ['XIV', 'N00', 'N99', 'Sistem Genitourinaria'],
  ['XV', 'O00', 'O99', 'Kehamilan, Persalinan dan Nifas'],
  ['XVI', 'P00', 'P96', 'Kondisi Tertentu Masa Perinatal'],
  ['XVII', 'Q00', 'Q99', 'Malformasi Kongenital dan Kelainan Kromosom'],
  ['XVIII', 'R00', 'R99', 'Gejala, Tanda dan Temuan Abnormal'],
  ['XIX', 'S00', 'T98', 'Cedera, Keracunan dan Akibat Penyebab Eksternal'],
  ['XX', 'V01', 'Y98', 'Penyebab Eksternal Morbiditas dan Mortalitas'],
  ['XXI', 'Z00', 'Z99', 'Faktor yang Memengaruhi Status Kesehatan'],
  ['XXII', 'U00', 'U85', 'Kode untuk Tujuan Khusus'],
].map(([code, from, to, name]) => ({ code, from, to, name }));

export function chapterOf(icd) {
  const k = String(icd || '').toUpperCase().slice(0, 3);
  if (!/^[A-Z]\d\d$/.test(k)) return null;
  return ICD_CHAPTERS.find(c => k >= c.from && k <= c.to) || null;
}
export const chapterName = code => ICD_CHAPTERS.find(c => c.code === code)?.name || '';
