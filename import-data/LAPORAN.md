# Laporan penataan data master askep

Sumber: 5 berkas ekspor lama (kategori, sdki, slki_siki, mapping, komponen). Baris yang `deleted_at`-nya terisi **dibuang**, duplikat dibuang, kolom audit (created_by/nama, id) tidak dibawa.

| Berkas | Baris |
|---|---|
| 0-klasifikasi-kategori.csv | 19 |
| 1-SDKI-diagnosis.csv | 91 |
| 2-SDKI-komponen.csv | 2219 |
| 3-SLKI-luaran.csv | 81 |
| 4-SLKI-indikator.csv | 1079 |
| 5-SIKI-intervensi.csv | 129 |
| 6-SIKI-aktivitas.csv | 1334 |
| 7-mapping-sdki-slki-siki.csv | 309 |

## Transformasi yang saya lakukan (cek ulang)
- **SLKI indikator**: data lama hanya punya nama indikator + arah (meningkat/menurun/membaik), tanpa skala 1–5. Skala saya **turunkan** dengan pola baku SLKI (mis. arah *menurun*: 1 Meningkat … 5 Menurun; *membaik*: 1 Memburuk … 5 Membaik). Ganti jika RS memakai skala lain.
- **SDKI komponen**: kolom lama `subjektif` sebenarnya berisi jenis data dan `objektif` berisi level (mayor/minor); sudah dipetakan ke `gejala_{mayor|minor}_{subjektif|objektif}`. `kelompok` penyebab kosong (tidak ada di data lama).
- **Klasifikasi**: data lama tidak punya induk-anak (`id_parent` kosong) dan tidak ada kode. Induk saya tetapkan mengikuti struktur SDKI (5 kategori/14 subkategori) dengan kode buatan FIS/RES/dst; nama tetap seperti data Anda (termasuk "Pertumbuhan dan Pengembangan"). `terverifikasi=false`.
- **Kode SIKI** dikoreksi mekanis: `I02062`→`I.02062`, `I.03115.`→`I.03115` (juga di berkas 6 dan 7).
- **Implementasi** (teks kalimat tindakan) dibawa di kolom `implementasi` berkas 6; importer saya sesuaikan agar membacanya.
- **Mapping (7)**: `is_utama=true` → prioritas 1, lainnya 2. Aplikasi belum punya impor CSV untuk mapping; berkas ini disiapkan untuk nanti.

## Perlu keputusan/pelengkapan Anda

### kategori != induk subkategori (keduanya dikosongkan) (2)
- D.0127 Risiko Gangguan Perlekatan: kategori asal=REL, subkategori=NUT -> dikosongkan, isi manual
- D.0107 Risiko Gangguan Perkembangan: kategori asal=FIS, subkategori=EGO -> dikosongkan, isi manual

### jenis diisi otomatis (1)
- D.0107 Risiko Gangguan Perkembangan -> risiko

### komponen SDKI tanpa deskripsi (dibuang) (1)
- D.0017 FAKTOR RISIKO

### SDKI tanpa komponen sama sekali (2)
- D.0018 Berat Badan Lebih
- D.0107 Risiko Gangguan Perkembangan

### tipe aktivitas diisi otomatis dari kata awal (2)
- I.01002: Kolaborasi pemberian bronkodilator, jika perlu -> kolaborasi
- I.03115: Monitor keton urin, kadar Analisa gas darah, elektrolit, tekanan darah -> observasi

### aktivitas SIKI tidak valid (dibuang) (1)
- I.04148 nama='' tipe=''

### SLKI tanpa indikator (10)
- L.01003 Pertukaran Gas
- L.05040 Konservasi Energi
- L.08063 Kontrol Nyeri
- L.09080 Motivasi
- L.09092 Tingkat Agitasi
- L.09097 Tingkat Depresi
- L.14127 Kontrol Gejala
- L.14129 Pemulihan Pasca Bedah
- L.14132 Respons Alergi Sistemik
- L.14133 Status Imun

### SIKI tanpa aktivitas (40)
- I.01003 Ekstubasi Selang Endotrakheal
- I.01008 Manajemen Asam-Basa: Alkalosis Respiratorik
- I.01009 Manajemen Asam-Basa: Asidosis Respiratorik
- I.01012 Manajemen Jalan Napas Buatan
- I.01015 Pemberian Obat Inhalasi
- … dan 35 lainnya (lihat daftar lengkap dengan membandingkan berkas)

### kode SIKI format tidak baku (perlu dicek) (2)
- I.0415 Manajemen Eliminasi Fekal
- I.2463 Manajemen Perilaku

### mapping: target tidak ada / salah jenis (dibuang) (1)
- id 35 D.0001 -> SIKI L.14132

### mapping: kode SDKI kosong/tidak ada (dibuang) (2)
- id 166 sdki='' SLKI L.06053
- id 250 sdki='' SLKI L.03022

### SDKI tanpa mapping (3)
- D.0018 Berat Badan Lebih
- D.0107 Risiko Gangguan Perkembangan
- D.0126 Pencapaian Peran Menjadi Orang Tua
