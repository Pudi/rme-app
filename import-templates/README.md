# Template CSV master (siap diisi & diimpor)

Encoding **UTF-8 tanpa BOM**, pemisah koma (titik koma juga terbaca). Baris pertama = header, **jangan diubah/diurutkan ulang namanya**.
Isi di Google Sheets / LibreOffice lalu *Download/Save as CSV (UTF-8)*. Hindari "Save as CSV" bawaan Excel biasa (bisa menambah BOM/mengubah kode jadi angka/tanggal) — pilih "CSV UTF-8" dan format kolom `code`/`kode` sebagai teks.
Kolom bernilai banyak (synonyms) dipisah `|`. Teks berisi koma dibungkus tanda kutip `"..."`.

## A. Terminologi CTS — menu `CTS → Imports`, format **CSV umum**, pilih sistem KFA / ATC
Kolom wajib: `code`, `display`. Kolom lain di luar `parent_code, kind, status, synonyms` otomatis disimpan sebagai *properties* konsep.

### cts/KFA.csv
| kolom | isi |
|---|---|
| code | kode KFA (92xxxxxx..., sesuai KFA Kemenkes/SATUSEHAT) |
| display | nama produk/zat |
| parent_code | kode KFA induk (mis. produk → template/zat aktif), kosong bila teratas |
| kind | `zat_aktif` \| `produk_virtual` \| `produk_aktual` \| `alkes` |
| status | `active` \| `inactive` (default active) |
| synonyms | nama dagang/sinonim, dipisah `\|` |
| kfa_level, active_ingredient, dosage_form, strength, uom, route, manufacturer, atc_code, nie, is_alkes | metadata tambahan (bebas, ikut tersimpan) |

### cts/ATC.csv
| kolom | isi |
|---|---|
| code | kode ATC (mis. `N02BE01`) |
| display | nama (EN/ID) |
| parent_code | kode level di atasnya (`N02BE` → `N02B` → `N02` → `N`); level 1 kosong |
| kind | `anatomical` (L1) \| `therapeutic` (L2) \| `pharmacological` (L3) \| `chemical` (L4) \| `substance` (L5) |
| level | 1–5 |
| ddd, ddd_uom, adm_route, note | DDD WHO (opsional) |

Urutan baris bebas, tetapi `parent_code` sebaiknya sudah ada di berkas yang sama/sebelumnya.

## B. Asuhan keperawatan — menu `Nursing → Master`, dialog **Impor** (hasil masuk sebagai *Draft*, lalu review → approve → publish)
Pilih dulu **versi standar** (SDKI/SLKI/SIKI) di aplikasi. Impor bersifat semua-atau-tidak: ada satu galat, tidak ada yang masuk (laporan per baris ditampilkan).

Urutan impor: **0 → 1 → 2 (SDKI)**, **3 → 4 (SLKI)**, **5 → 6 (SIKI)**. Berkas komponen (2, 4, 6) hanya bisa diimpor setelah entri induknya (1, 3, 5) ada sebagai draft.

| berkas | kolom & nilai |
|---|---|
| 0-klasifikasi-kategori.csv | `tipe` kategori\|subkategori; `kode_induk` = kode kategori (untuk subkategori); sudah berisi 5 kategori/14 subkategori awal SDKI (**belum terverifikasi**, cocokkan dengan edisi resmi RS). *Catatan: belum ada fitur impor massal di aplikasi — input lewat layar Kategori, atau minta dibuatkan importer.* |
| 1-SDKI-diagnosis.csv | `jenis`: aktual\|risiko\|promosi; `kategori`/`subkategori`: kode atau nama (harus sudah ada) |
| 2-SDKI-komponen.csv | `komponen`: penyebab \| gejala_mayor_subjektif \| gejala_mayor_objektif \| gejala_minor_subjektif \| gejala_minor_objektif \| faktor_risiko \| kondisi_klinis; `kelompok` hanya untuk penyebab (mis. Fisiologis/Situasional); satu baris per butir |
| 3-SLKI-luaran.csv | `ekspektasi`: meningkat\|menurun\|membaik |
| 4-SLKI-indikator.csv | satu baris per indikator; `skor_1..skor_5` deskripsi skala (minimal 2 terisi) |
| 5-SIKI-intervensi.csv | kode, nama, definisi, keterangan |
| 6-SIKI-aktivitas.csv | `tipe`: observasi\|terapeutik\|edukasi\|kolaborasi; satu baris per tindakan |

Kode SDKI/SLKI/SIKI harus unik per versi standar (mis. `D.0001`, `L.01001`, `I.01001`). Isi konten SDKI/SLKI/SIKI harus dari sumber resmi PPNI yang berlisensi.
Mapping SDKI–SLKI/SIKI dan template asuhan belum memiliki impor CSV (dibuat lewat layar Mapping / CTS Builder).
