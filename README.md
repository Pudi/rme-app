# RME NOTOPURO – Rekam Medis Elektronik

Modul autentikasi RSUD R.T. Notopuro Sidoarjo. Mengikuti dokumen:
- *Blueprint Teknis Modul Login Biometrik RME*
- *Blueprint Fungsional Lupa Password*
- *Kajian Teknis Tata Kelola Akses RME bagi Dokter PPDS*

**Stack:** Next.js (App Router) · Neon Postgres · WebAuthn/Passkey · Lucide · Vercel

## Login (FR-001 s.d. FR-010)
- Login dengan **username atau NIP** dan password.
- Dua tombol biometrik **berupa ikon saja**, dengan tooltip dan aria-label: Fingerprint dan ScanFace. Keduanya memakai **passkey (WebAuthn)**. Metode yang dipakai (sidik jari, wajah, atau Windows Hello) ditentukan oleh perangkat.
- **Data biometrik tidak pernah disimpan.** Server hanya menyimpan public key dan metadata perangkat.
- **Notifikasi bercode:**

  | Kode | Arti |
  |---|---|
  | `AUTH-000` | Berhasil |
  | `AUTH-001` | Kredensial tidak sesuai |
  | `AUTH-002` | Login dibatasi sementara |
  | `AUTH-003` | Akun nonaktif |
  | `AUTH-004` | Penugasan PPDS tidak aktif |
  | `AUTH-005` | Sesi berakhir |
  | `AUTH-008` | Akun masuk di perangkat lain (1 akun 1 perangkat) |
  | `AUTH-010`–`012` | Masalah biometrik |

  Pesan untuk "akun tidak ada" sama persis dengan "password salah".
- **Jeda progresif** setelah 5 kali gagal: 5, 15, 30, lalu 60 menit. Pembatasan dihitung per identitas yang dicoba, sehingga tidak membocorkan apakah akun ada. Ada juga batas 20 percobaan per IP per menit.
- **Sesi:** cookie HttpOnly, Secure, dan SameSite. IP dan user agent dicatat. Sesi berakhir setelah 30 menit tidak aktif, dan logout mencabut sesi.
- **1 akun 1 perangkat:** login baru mencabut sesi aktif lain milik user yang sama (`revoke_reason = REPLACED`). Perangkat lama menerima `401 AUTH-008` pada polling berikutnya (≤15 detik), keluar otomatis, dan menampilkan pemberitahuan. Pemilik akun mendapat notifikasi keamanan, dan kejadian dicatat sebagai `SESSION_REPLACED`.
- **Perangkat:** satu user bisa mendaftarkan beberapa perangkat. Waktu terakhir dipakai ikut dicatat, dan pencabutan perangkat wajib autentikasi ulang.
- **Audit trail:** peristiwa, metode, status (SUCCESS/FAILED/BLOCKED), kode kegagalan, IP, dan user agent. Password, OTP, dan data biometrik tidak pernah dicatat.

## Lupa password & pemulihan akun (FR-REC-001 s.d. FR-REC-013)
- **Mandiri:** username/NIP → pilih kanal (disamarkan) → OTP 6 digit → password baru.
  - OTP berlaku 5 menit, sekali pakai, maksimal 5 percobaan, dan disimpan sebagai hash.
  - OTP hanya dikirim ke email atau HP yang sudah terverifikasi. Respons untuk akun yang tidak ada tetap identik.
- **Setelah reset:** kebijakan password (min. 10 karakter, huruf besar dan kecil, angka, simbol), tidak boleh sama dengan 5 password terakhir, semua sesi dicabut, dan notifikasi dikirim.
- **Helpdesk:** petugas mencatat verifikasi identitas, lalu sistem mengirim tautan ke kanal terverifikasi atau menerbitkan kode serah langsung. **Petugas tidak pernah menentukan atau mengetahui password.** Untuk akun dengan hak admin, kasus wajib disetujui petugas kedua.
- **Akun baru** dibuat tanpa password, lalu diaktivasi lewat alur Helpdesk yang sama.

## Akses PPDS
- **Akun individual** untuk setiap peserta, terhubung ke institusi (default UWK Surabaya), program, tingkat, status (Pending/Active/Suspended/Expired/Revoked), dan rotasi (unit, supervisor dokter, periode).
- **Login dan setiap request** ditolak (`AUTH-004`) bila status tidak Aktif atau tidak ada rotasi yang berlaku hari ini. Akses langsung tertutup saat rotasi diakhiri.
- **Banner konteks** penugasan, supervisor, dan masa berlaku tampil di aplikasi.
- **Halaman *Akses PPDS*** untuk registrasi, rotasi, supervisor, dan status. Hak aksesnya `akses_ppds`, sehingga bisa diberikan ke golongan koordinator.

## Menu dinamis & hak akses (hybrid RBAC + ABAC)
Struktur menu disimpan di tabel `menus` dengan kode hierarkis, misalnya `master.cts.snomed`. Katalog awalnya ada di `scripts/catalog.mjs` dan mengikuti *Kajian Awal CTS & Master Terminologi*:

| Section | Domain / isi |
|---|---|
| Pelayanan | Pendaftaran, Rekam Medis, Clinical Pathway, Resep, Lab, Radiologi, Kasir, Laporan |
| Master › Clinical Terminology | Dashboard, Search, Sistem & Versi, Import, SNOMED CT, ICD-10, ICD-9-CM, LOINC, UCUM, KPTL, Mapping, ValueSet, Audit |
| Master › Pharmacy & Medical Device | KFA, ATC, Obat lokal/Formularium, Alkes |
| Master › Healthcare Services | Unit/Instalasi (aktif), Layanan, Tindakan, Tarif |
| Master › Master Data Integration | MPI, MSI, Tenaga Kesehatan, Organisasi, Lokasi, Wilayah, SATUSEHAT/FHIR |
| Master › Manajemen User | Pengguna, Golongan/Role, Hak Akses Menu, Kebijakan ABAC, Manajemen Menu, Akses PPDS, Pemulihan Akun, Audit Login |

**Status menu**
- **Aktif**: halaman sudah tersedia.
- **Rencana**: muncul sebagai halaman "dalam pengembangan" di `/m/<kode>`. Hak aksesnya sudah bisa diatur sejak sekarang.
- **Tersembunyi**: tidak ditampilkan.

**Cara menambah fitur baru:** daftarkan di *Manajemen Menu*, atau tambahkan baris di `catalog.mjs`. Menu tersebut otomatis muncul di sidebar bagi yang berhak, dan di matriks hak akses.

**Hak efektif per menu (Read/Write).** Write selalu mensyaratkan Read.
1. **RBAC**: hak per golongan, diatur di *Hak Akses Menu › Per Golongan*.
2. **Override user**: izinkan atau tolak baca/tulis untuk user tertentu, opsional berbatas tanggal dan wajib disertai alasan.
3. **ABAC**: kebijakan *deny* yang aktif bila semua kondisinya terpenuhi, misalnya:
   - PPDS hanya baca di Master
   - Ubah hak akses wajib login passkey
   - Hanya jam kerja
   - Lab hanya untuk unit LAB

   Atribut yang tersedia:

   | Atribut | Arti |
   |---|---|
   | `user.user_type` | Jenis akun |
   | `user.group` | Golongan |
   | `user.units` | Unit penempatan |
   | `user.rotation_unit` | Unit rotasi PPDS |
   | `session.method` | Metode login sesi |
   | `env.hour` | Jam (WIB) |
   | `env.weekday` | Hari |
   | `env.ip` | Alamat IP |

**Simulator** di halaman Kebijakan ABAC menghitung hak efektif seorang user untuk konteks tertentu, lengkap dengan alasan keputusannya.

**Penegakan di server:** semua API memeriksa kode menu. GET butuh Read, perubahan data butuh Write. Menyembunyikan menu saja tidak cukup.

**Golongan sistem (Administrator):** selalu mendapat akses penuh dan tidak terkena ABAC, supaya sistem tidak terkunci.

**Role CTS bawaan:**
- Terminology Administrator
- Terminologist/Coder
- Clinical Reviewer
- Integration Developer
- Auditor (baca saja)
- Viewer

## Clinical Terminology Service (CTS)
Mengacu pada *Kajian Awal CTS & Master Terminologi RME*. Platform ini menyediakan fitur berikut, dengan nomor FR merujuk ke dokumen tersebut:

| Fitur | Lokasi / FR |
|---|---|
| Registri sistem (URI kanonis FHIR/SATUSEHAT, penerbit, lisensi) | FR-001 |
| Versi rilis dan aktivasinya | FR-002 |
| Import job ber-checksum | FR-003 |
| Pencarian kode, istilah, dan sinonim | FR-004 |
| Detail konsep dan hierarki | FR-005/006 |
| Mapping Workbench dengan review oleh petugas lain | FR-007 |
| ValueSet | FR-008 |
| API internal | `/api/cts/*` |
| Endpoint FHIR | `/fhir/CodeSystem/$lookup`, `/fhir/ValueSet/$expand`, `/fhir/ConceptMap/$translate`, `/fhir/CodeSystem/_list` |
| Audit | FR-011 |

**Data aktual yang dimuat otomatis saat build** (bila masih kosong):

| Sistem | Isi | Sumber |
|---|---|---|
| UCUM | 772 unit + sinonim | Paket resmi NLM `@lhncbc/ucum-lhc` |
| ICD-10 WHO 2019 | 12.542 kode (bab/blok/kategori/subkategori) | Paket PyPI `simple-icd-10`, diverifikasi SHA-256 |

Edisi ICD-10 nasional (Kemenkes/INA-CBG) perlu divalidasi tim Rekam Medis.

**Wajib berkas berlisensi** (dimuat lewat *Import & Versi Rilis*; berkas diparsing bertahap di browser):

| Sistem | Berkas yang dimuat |
|---|---|
| SNOMED CT | RF2 Description + Relationship |
| LOINC | `Loinc.csv` |
| ICD-9-CM prosedur | CMS `CMS32_DESC_LONG_SG.txt` |
| KFA, KPTL, ATC | CSV `code,display[,parent_code,status,synonyms,…]` |

**Catatan kapasitas:** paket gratis Neon berukuran 0,5 GB, tidak cukup untuk SNOMED CT penuh (jutaan baris). Naikkan paket sebelum memuat SNOMED.

### Kategori ICD-10 & Diagnosa Klinis (v0.8–v0.9)
- **Flag kategori** (`cts_flag_types`: `KRONIS`, `KHUSUS`, dapat ditambah) dipasang pada kode ICD-10 (`cts_concept_flags`), opsional berlaku ke seluruh turunan. Hak ubah = *write* pada menu ICD-10.
- **Diagnosa Klinis** (`clinical_diagnoses`, menu `master.cts.clinical_dx`) mengelompokkan banyak kode ICD-10 (`clinical_diagnosis_icd`, per kode: termasuk turunan, kode utama). Dapat diinisialisasi dari detail kode ICD-10.
- Kategori diagnosa klinis = flag yang dicentang langsung (`clinical_diagnosis_flags`) ∪ flag kode ICD-10 anggotanya (otomatis).
- Kolom `kelompok` = bab ICD-10 (`lib/icd-chapters.js`). Kode baru berformat `DK-000001` (dapat diubah).
- UI v0.9: halaman *Grouping ICD-10 ke Diagnosa Klinis* + panel kanan tambah/ubah; simpan lengkap lewat `POST/PUT /api/cts/clinical-dx` (`icd`, `flags`).
- `GET /api/cts/clinical-dx/lookup?icd=E11.9` → flag efektif + diagnosa klinis aktif untuk sebuah kode (untuk modul Rekam Medis).
- Daftar kode kronis/khusus **tidak** diisi otomatis; ditetapkan oleh Komite Medik / Unit Rekam Medis.

## Bantuan: Panduan, FAQ, Catatan Rilis, Chat & Helpdesk
Konten bantuan mengikuti **versi aplikasi** yang diambil dari `package.json`.

| Fitur | Perilaku |
|---|---|
| Versi & catatan rilis | Versi tampil di sidebar. Catatan rilis per versi, dan jendela **"Apa yang baru"** muncul sekali per versi untuk setiap user. |
| Panduan & FAQ | Disimpan di DB dengan "berlaku sejak" dan "diperbarui di" versi, plus riwayat revisi per versi. Artikel yang terkait menu hanya tampil bagi user yang boleh membaca menu itu (mengikuti RBAC/ABAC). |
| Konten bawaan | Ada di `scripts/help-content.mjs`. Ikut diperbarui otomatis saat build bila versinya lebih baru dan belum disunting admin. |
| Pengelolaan konten | Menu *Konten Bantuan › Kelola Panduan & FAQ* (editor Markdown, pratinjau, draft/terbit/arsip). Setiap suntingan dicatat sebagai revisi versi aplikasi saat itu. |
| Chat | Pesan langsung antar-pegawai. Pembaruan memakai polling, tanpa WebSocket. |
| Tanya Helpdesk IT | Tiket dengan saran artikel otomatis. Petugas (hak *Antrian Helpdesk*) bisa mengambil, membalas, dan menutup tiket. Isi chat tidak bisa diedit atau dihapus. |

**Rilis versi baru:**
1. Naikkan `version` di `package.json`.
2. Tambahkan baris di `RELEASES` dan ubah/tambahkan artikel di `scripts/help-content.mjs` (isi `updated` = versi baru).
3. Deploy.

## Pendaftaran Pasien Terintegrasi (v0.10, Blueprint v1.0)
| Menu | Isi |
|---|---|
| Pendaftaran Pasien › Loket Admisi | Identifikasi (Scan KTP/NIK/No. RM/IHS/BPJS = exact; nama = kandidat), pasien baru + No. RM otomatis, kunjungan, antrean, bukti ber-QR, pembatalan |
| Pendaftaran Pasien › Loket IGD | Identitas diketahui / baru (data minimal) / sementara (`TMP-YYYYMMDD-NNN`), encounter IGD local-first, gelang ber-QR |
| Pendaftaran Pasien › Kiosk | Pendaftaran mandiri (NIK/No. RM + tanggal lahir, token 10 menit) + tab **Antrean** (hak `svc.pendaftaran.mandiri.antrean`) |
| Master Data Integration › MPI (Identitas Pasien) | Detail, identifier tersamarkan (buka = diaudit), riwayat, ubah data (IHS tidak dapat diubah manual) |
| Master Data Integration › Rekonsiliasi & Merge Pasien | Daftar identitas sementara, pratinjau dampak, alasan wajib, tolak bila identitas bertentangan |
| Master Data Integration › Konektor SATUSEHAT / FHIR | Outbox: queued/processing/succeeded/retry/failed/dead_letter, proses manual, antre ulang |

- Skema `reg`, `integ`, `audit` mengikuti DDL blueprint (`scripts/reg-schema.mjs`); kolom aktor memakai FK `users(id)` (integer). Migrasi aditif.
- Transaksi lokal atomik (`tx()` di `lib/db.js`): pasien, identifier, registrasi, encounter, antrean, outbox, dan audit dalam satu commit.
- Penomoran (RM, REG, RJ/IGD, antrean, TMP) memakai `reg.counter` (upsert atomik) — aman untuk transaksi paralel.
- **NIK/BPJS/telepon** dienkripsi AES-256-GCM (`PII_ENC_KEY`), pencarian exact memakai token HMAC-SHA256 (`PII_HMAC_KEY`). Kedua kunci **wajib** di produksi dan **harus dicadangkan** — kehilangan kunci = data terenkripsi tidak dapat dibaca.
- Worker SATUSEHAT (`lib/satusehat.js`) aktif bila `SATUSEHAT_ENV`, `SATUSEHAT_CLIENT_ID`, `SATUSEHAT_CLIENT_SECRET`, `SATUSEHAT_ORG_ID` diisi. Saat ini: Patient search by NIK → simpan IHS. Encounter create menunggu pemetaan lokasi & praktisi (status `MAPPING_REQUIRED`).
- **Scan KTP (v0.10.1)**: kamera (`getUserMedia`, Permissions-Policy `camera=(self)`) → OCR Tesseract bahasa Indonesia di browser (aset disalin ke `public/ocr` oleh `scripts/copy-ocr.mjs` saat build, tanpa CDN) → parser `lib/ktp-parse.js` + validasi silang NIK. Foto tidak diunggah.
- Belum: adapter biometrik (butuh perangkat/SDK, DPIA, consent), create Patient ke MPI, kirim Encounter, master poli/penjamin dari Healthcare Services.

## Master Asuhan Keperawatan (v0.11, Blueprint NCM v1.0)
| Menu (Master › Asuhan Keperawatan) | Isi |
|---|---|
| Master Keperawatan | Tab SDKI/SLKI/SIKI (cari kode/nama/sinonim, filter jenis/kategori/subkategori/status/versi), Klasifikasi, Versi & Sumber, Impor CSV bertahap |
| Clinical Mapping | Relasi SDKI–SLKI & SDKI–SIKI (many-to-many) dengan prioritas, alasan klinis, sumber/rujukan |
| Review & Persetujuan | Antrean Review klinis & Disetujui; diff revisi; catatan/kembalikan, setujui, terbitkan |
| Audit Master Keperawatan | Seluruh perubahan & transisi status |
| CTS Builder (Template Asuhan) | Template per diagnosis & konteks unit dari mapping terbit; indikator/aktivitas bawaan; workflow sama dengan master (v0.15) |

- Tabel `nursing_*` (`scripts/nursing-schema.mjs`): versi standar, sumber, kategori/subkategori, SDKI (+penyebab, gejala mayor/minor S/O, faktor risiko, kondisi klinis), SLKI (+indikator, skala), SIKI (+aktivitas), alias, mapping, audit.
- Workflow `draft → review → approved → published → deprecated`; revisi = baris baru (`revision_no`, `supersedes_id`), entri terbit tidak pernah diubah; mapping merujuk kode per versi standar.
- Hak: `master.nursing.terms` (penyusun), `.mapping`, `.review` (reviewer), `.review.approve` (Komite), `.review.publish` (penerbit), `.audit`. Server menolak penyusun menyetujui karyanya sendiri.
- Role bawaan: Pengelola Terminologi Keperawatan, Reviewer Klinis Keperawatan, Komite Keperawatan (Approver). Perawat & bidan: baca konten terbit.
- **Impor master askep RS (v0.15):** `data/nursing-seed.enc` = paket terenkripsi AES-256-GCM (isi berlisensi PPNI & tanpa nama staf, aman untuk repo publik). Kunci di env sensitif Vercel `NURSING_SEED_KEY`; tanpa kunci impor dilewati. `scripts/nursing-seed.mjs` berjalan saat build: sekali per paket (`nursing_import_log`), satu transaksi, kueri massal, tidak menimpa kode yang sudah ada, status Terbit (kode tidak baku → Review klinis), audit `IMPORT`, plus template CTS awal.
- **Impor pegawai & unit SIMRS (v0.16):** `data/staff-seed.enc` (terenkripsi, berisi nama pegawai) → `scripts/staff-seed.mjs` saat build: golongan baru dari peran SIMRS (hak disalin dari golongan dasar), 185 unit billing (`units.instalasi`, `billing_unit_id`), akun tanpa password dengan `sdm_pegawai_id`/`billing_pegawai_id`; akun yang sudah ada ditautkan (ID SDM atau nama unik). Superadmin SIMRS → golongan `SUPERADMIN_SIMRS` tanpa hak. Paket dibuat dengan `python3 -I scripts/tools/staff-build.py pegawai.csv units.csv payload.json`.
- Kunci semua paket: env sensitif Vercel **`DATA_SEED_KEY`** (nama lama `NURSING_SEED_KEY` tetap diterima).
- Memperbarui paket dari ekspor SIMRS: `python3 -I scripts/tools/askep-build.py <folder-csv> payload.json` → `NURSING_SEED_KEY=… node scripts/nursing-seed-pack.mjs payload.json` → commit `data/nursing-seed.enc` (hash baru = diimpor sekali lagi; kode yang sudah ada tetap dilewati).

## Room & Ward Management (v0.12, Blueprint RWM v1.0)
| Menu | Isi |
|---|---|
| Bed Management › Command Center (`/bed`) | KPI bed siap/terisi/reservasi/tidak operasional + BOR, denah gedung per lantai, antrean IGD (ESI), permintaan bed berjalan |
| Bed Management › Denah Bed (`/bed/denah`) | Kartu bed per kamar berwarna status + tampilan tabel; penempatan IGD, keluar, transfer, cleaning, maintenance |
| Bed Management › Permintaan Bed (`/bed/permintaan`) | Validasi klinis → matching → reservasi → konfirmasi bangsal → alokasi |
| Master Data Integration › Lokasi & Ruangan (`/master/lokasi`) | Gedung/lantai/bangsal/kamar/bed dengan kode otomatis (GD-01, RI-01, 201, A) yang dapat diubah, edit semua tingkat, generator, verifikasi fisik |

- Skema `rwm` (`scripts/rwm-schema.mjs`): building, floor, ward, room, bed, bed_status_history, bed_request, reservation, assignment, transfer, cleaning_task, maintenance_ticket, audit_event, outbox.
- Perubahan status bed hanya lewat `rwm.transition_bed()` (row lock `FOR UPDATE`); indeks unik parsial menjamin satu reservasi/penempatan aktif per bed → reservasi bersamaan = tepat satu sukses, lainnya HTTP 409.
- Matching (`lib/rwm.js`): hard constraint (status & operasional, jenis unit, alat, isolasi/tekanan negatif, gender) → skor klinis & administratif → keputusan manusia; override wajib alasan dan diaudit.
- Reservasi kedaluwarsa 30 menit (diperpanjang 60 menit saat dikonfirmasi bangsal); pasien keluar/maintenance selesai → Cleaning; transfer tidak menutup bed asal sebelum tujuan menerima.
- Hak: `svc.bed.dashboard`, `svc.bed.denah` (+`.ward`, `.ops`), `svc.bed.request` (+`.allocate`), `master.mdi.location`. Role baru **Petugas IPSRS / Housekeeping**. Nama pasien disamarkan bagi pengguna tanpa hak klinis.
- Tidak ada data gedung/bed yang di-seed: inventaris wajib diverifikasi fisik lalu diinput di Master Lokasi.

## Patient Worklist Rekam Medis (v0.13, Blueprint Patient Worklist v1.0)
| Menu (Pelayanan › Rekam Medis) | Isi |
|---|---|
| Pilih Layanan (`/rme`) | Kartu unit IGD / poli rawat jalan / bangsal rawat inap sesuai mapping + ringkasan status |
| Worklist Pasien (`/rme/worklist?unit=`) | Worklist adaptif: IGD (ESI, waktu tunggu, keterlambatan), RJ (antrean & status periksa), RI (kamar/bed, kelas, DPJP, LOS, BOR); panel detail, penugasan DPJP/PPA, status, cetak & ekspor |
| Review Akses Darurat (`/rme/break-glass`) | Sesi Break Glass, jejak aktivitas, hasil review |

- Unit memakai master yang ada: IGD & poli dari `reg.clinic`, bangsal dari `rwm.ward` (tanpa master unit ganda). Episode = `reg.encounter`; RI = penempatan bed aktif `rwm.assignment`.
- Skema `wl` (`scripts/wl-schema.mjs`): `user_unit_membership`, `encounter_state` (status pelayanan + versi), `provider_assignment` (DPJP utama unik per episode via indeks unik parsial; histori `valid_from/valid_to`), `emergency_access_session`, `access_audit_log`.
- Otorisasi episode di backend (`lib/worklist.js`): mapping unit ∪ tim asuhan ∪ sesi Break Glass aktif; selain itu 403 dan dicatat. Setelah pasien IGD dialokasikan ke bangsal, akses mengikuti bangsal.
- Hak: `svc.rekam_medis.layanan`, `.worklist` (+`.status`, `.assign`, `.breakglass`), `.review`, `.mapping`. Hak lama "Rekam Medis (SOAP)" diteruskan otomatis; PPDS baca saja.
- Administrator sistem melihat semua unit (tetap diaudit) — kebijakan ini perlu divalidasi sesuai blueprint bab 4.

## Unified Clinical Workspace (v0.17, Blueprint UCW v1.2)

EHR per episode di `/rme/ehr/[encounterId]` (dibuka dari Worklist). Otorisasi memakai aturan Worklist (unit ∪ care team ∪ Break Glass); setiap aksi tercatat di `cws.event_log`.

- **Skema `cws`** (`scripts/cws-schema.mjs`): `vital_sign` (NEWS2 RCP 2017, `lib/ews.js`), `clinical_note` (draft/signed/amended), `diagnosis` (ICD-10), `drug`, `prescription(_item)`, `service`, `service_order(_item)`, `result` (preliminary/final/amended, nilai kritis), `order_template`, `pathway*`, `discharge`, `ai_log`.
- **Hak akses**: `svc.rekam_medis.worklist.cppt` (dokumentasi), `.order` (resep & penunjang), `.discharge` (status pasien, verifikasi DPJP); `svc.lab`, `svc.radiologi`, `svc.penunjang` (worklist penunjang, tulis = input/validasi hasil); `svc.resep` (farmasi); `svc.clinical_pathway`; `master.pharmacy.obat`; `master.services.penunjang`. Hak awal per golongan diberikan sekali saat menu dibuat.
- **Status pasien** dipetakan ke HL7 `discharge-disposition` (SATUSEHAT) dan cara pulang e-Klaim (1–5). Rawat inap: menandai rencana pulang; pelepasan bed tetap di Bed Management.
- **Penunjang Medis** (v0.18): grup menu `svc.penunjang_medis.*` per instalasi (`lib/pm.js`). Katalog `cws.service` menyimpan LOINC (`loinc`, `loinc_display`), spesimen SNOMED CT (`specimen_code` → `cws.specimen_type`) dan sumber (`SATUSEHAT`/`RS`/`SIMRS`/`CONTOH`); impor CSV di Master › Katalog Pemeriksaan Penunjang (upsert per kode). Lookup kode memakai rilis LOINC/SNOMED yang diimpor di Clinical Terminology.
- **Alat Kesehatan** (v0.19, `lib/alkes.js`, `scripts/alkes-schema.mjs`): katalog `cws.device` (KFA alkes, NIE AKL/AKD/PKRT, kelas risiko A–D) dan inventaris `cws.device_unit` (aset, kalibrasi) → FHIR `Device`. Pencarian KFA v2 (`lib/satusehat.js` `kfaSearch`) aktif bila `SATUSEHAT_CLIENT_ID`/`SATUSEHAT_CLIENT_SECRET` diset di environment; tanpa itu memakai rilis KFA di CTS atau impor CSV.
- **Master Data Integration** (v0.20, `lib/mdi.js`, skema `mdi`): `region` (Kemendagri, `code_plain` = kode SATUSEHAT), `facility` (MSI; `is_self` = RS ini), `organization` (Organization, `partOf`), `practitioner` (NIK terenkripsi + token, Nomor IHS via `Practitioner?identifier=nik|…`). Halaman `/master/wilayah`, `/master/faskes`, `/master/organisasi`, `/master/nakes`.
- **SATUSEHAT**: payload FHIR diantrekan ke `integ.satusehat_integration_log` (tidak dikirim dari aplikasi; worker integrasi terpisah).
- **AI Assistant** (`lib/cws-ai.js`): bila `ANTHROPIC_API_KEY` diset memakai Claude; tanpa kunci memakai ringkasan berbasis aturan. Tidak mengirim nama/No. RM; keluaran hanya draf.
- **Data contoh**: formularium, katalog penunjang (nilai rujukan dewasa umum) dan 3 draf clinical pathway wajib diverifikasi/disahkan instalasi & Komite Medik sebelum dipakai klinis.

## Mode offline (v0.21)

`lib/offline.js` (perangkat): cache GET terpilih di IndexedDB terenkripsi AES-GCM (kunci per user, non-extractable, TTL 24 jam, dihapus saat logout) dan outbox tulis klinis yang disinkron FIFO dengan header `x-idempotency-key`. Server (`lib/wl-http.js`) menyimpan respons per kunci di `offline_request_log` sehingga kiriman ulang tidak mencatat ganda. Service worker meng-cache kerangka halaman `/rme`, `/rme/worklist`, `/rme/ehr/*` (network-first). Prefetch dari Worklist diaudit sebagai `PREFETCH_OFFLINE`.

## PWA iOS & Android + notifikasi pembaruan (v0.14)
- `app/manifest.js` → `/manifest.webmanifest` (standalone, ikon biasa & maskable, pintasan). Ikon di `public/icons` dibuat oleh `node scripts/make-icons.mjs`.
- iOS: `appleWebApp` + `apple-touch-icon` di `app/layout.js`; area aman (notch/home indicator) saat `display-mode: standalone`.
- Service worker `/sw.js` (`app/sw.js/route.js`) dibangkitkan per build (`VERCEL_GIT_COMMIT_SHA`) → setiap deploy terdeteksi sebagai pembaruan. Cache hanya aset statis ber-hash, ikon & `/offline`; **API dan halaman tidak di-cache** (privasi data pasien).
- `components/pwa/PwaManager.js`: registrasi SW, cek pembaruan tiap 5 menit & saat aplikasi kembali dibuka (`/api/version` publik), banner "Pembaruan tersedia" + notifikasi perangkat (bila diizinkan), "Perbarui sekarang" (skipWaiting → reload), ajakan pasang (Android `beforeinstallprompt`, petunjuk iOS), dan pesan "diperbarui" setelah reload.
- Setiap versi baru: migrasi mengirim notifikasi lonceng ke semua user aktif (sekali per versi); "Apa yang baru" menampilkan semua versi sejak `last_seen_version` user.
- Push saat aplikasi tertutup penuh memerlukan Web Push (kunci VAPID sebagai env di Vercel) — SW sudah menangani event `push`, server pengirim belum diaktifkan.

## Deploy ke Vercel + Neon
1. Hubungkan repo ke Vercel dan tambahkan Neon (Storage). `DATABASE_URL` terisi otomatis.
   - **Performa (v0.14.1):** sesi + user + override hak dimuat dalam 1 query (`lib/auth.js`); data hak statis (menu, kebijakan, hak per golongan) di-cache 30 dtk per instance dan dibersihkan saat API akses/menu/golongan/user mengubah data (`lib/access.js`, `lib/http.js`); layout & halaman berbagi hasil per request (`react` `cache`). Uji lokal dengan `DB_SIM_LATENCY_MS=20` meniru jeda Neon HTTP per query.
   - **Neon paket gratis** menidurkan database setelah ±5 menit tanpa aktivitas; akses pertama setelahnya lebih lambat (bangun ±0,5–2 dtk). Hanya bisa diatur di paket berbayar (Neon › Settings › Compute › Scale to zero).
   - **Region:** server aplikasi Vercel di **sin1 (Singapura)** (`vercel.json` → `regions`), satu region dengan database Neon (**ap-southeast-1, Singapura**) agar latensi query rendah. Bila database dipindah, samakan region ini.
2. Isi `ADMIN_PASSWORD`. Untuk OTP, isi `RESEND_API_KEY` + `MAIL_FROM` dan/atau `FONNTE_TOKEN`, serta `DECOY_SECRET`.
3. Deploy. `npm run build` menjalankan migrasi aditif yang aman untuk data lama.
4. Opsional, sekali saja: `npm run db:purge-face` menghapus vektor wajah sisa versi kamera lama.

Tanpa penyedia OTP, pemulihan mandiri menampilkan arahan ke Helpdesk, sedangkan Helpdesk tetap bisa memakai **kode serah langsung**.

## Pengembangan lokal
```bash
cp .env.example .env.local     # isi DATABASE_URL & ADMIN_PASSWORD; OTP_DEV_ECHO=1 untuk uji OTP
npm install
npm run db:migrate
npm run seed:demo              # opsional: akun dummy *.demo
npm run dev
```
Passkey hanya berjalan di **HTTPS atau localhost**.

## Belum dikerjakan (di luar lingkup login)
- Alur dokumentasi klinis PPDS: draft, review, dan pengesahan.
- TTE.
- SBAR.
- *Break-glass*.
- *Step-up authentication* untuk tindakan klinis berisiko tinggi.
