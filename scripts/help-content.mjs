/* Konten bantuan bawaan (Panduan & FAQ) + catatan rilis per versi aplikasi.
   Aturan sinkronisasi saat build (scripts/migrate.mjs):
   - artikel baru → ditambahkan;
   - artikel bawaan yang belum pernah disunting admin dan `updated` lebih baru → diperbarui + revisi dicatat;
   - artikel yang sudah disunting admin → tidak ditimpa.
   menu = kode menu terkait; artikel hanya tampil bagi user yang boleh membaca menu tsb (null = semua user). */

export const RELEASES = [
  ['0.1.0', '2026-11-28', 'Rilis awal', '- Login password, sidik jari, dan wajah\n- Notifikasi login gagal dan kunci akun\n- Master user dan golongan'],
  ['0.2.0', '2026-11-28', 'Migrasi ke Next.js + Neon Postgres', '- Aplikasi berjalan di Vercel dengan database Neon\n- Perbaikan pindai wajah dan tampilan di HP'],
  ['0.3.0', '2026-11-29', 'Login, lupa password, dan akses PPDS sesuai blueprint', '- Tampilan login baru: Username/NIP, tombol MASUK, ikon sidik jari & wajah\n- Login biometrik memakai **passkey (WebAuthn)**; data biometrik tidak disimpan server\n- Notifikasi bercode `AUTH-xxx`, pembatasan login bertahap\n- **Lupa password** dengan kode OTP\n- Pemulihan akun lewat Helpdesk\n- Akun individual **PPDS** dengan rotasi dan supervisor'],
  ['0.4.0', '2026-11-29', 'Menu dinamis dan hak akses RBAC + ABAC', '- Menu **Master** per domain: Clinical Terminology, Pharmacy & Medical Device, Healthcare Services, Master Data Integration, Manajemen User\n- **Hak Akses Menu** Read/Write per golongan dan per user\n- **Kebijakan ABAC** dan simulator akses\n- Manajemen Menu untuk mendaftarkan fitur baru'],
  ['0.5.0', '2026-11-29', 'Aktivasi dengan password default', '- Tombol **Aktivasi** dan **Reset ke password default**\n- Password default wajib diganti saat login pertama, berlaku 7 hari\n- Email terdaftar dipakai untuk verifikasi lupa password'],
  ['0.6.0', '2026-11-29', 'Clinical Terminology Service (CTS)', '- Dashboard CTS, Terminology Search, detail konsep & hierarki\n- Data aktual **ICD-10 WHO 2019** (12.542 kode) dan **UCUM** (772 satuan)\n- Import berkas SNOMED CT RF2, LOINC, ICD-9-CM, CSV\n- Mapping Workbench dengan review, ValueSet, endpoint FHIR'],
  ['0.7.0', '2026-11-30', 'Bantuan: Panduan, FAQ, Chat & Helpdesk', '- **Panduan** dan **FAQ** yang mengikuti versi aplikasi dan hak akses Anda\n- **Catatan Rilis** dan jendela "Apa yang baru"\n- **Chat** antar-pegawai dan kanal **Tanya Helpdesk IT**'],
  ['0.8.0', '2026-11-30', 'Kategori ICD-10 & Diagnosa Klinis', '- Kode **ICD-10** dapat ditandai **Diagnosa Kronis** atau **Diagnosa Penyakit Khusus** (bisa berlaku untuk seluruh turunannya)\n- Master baru **Diagnosa Klinis**: nama diagnosa RS yang mengelompokkan satu atau lebih kode ICD-10\n- Inisialisasi diagnosa klinis langsung dari detail kode ICD-10'],
  ['0.9.0', '2026-11-30', 'Desain baru Grouping ICD-10 ke Diagnosa Klinis', '- Halaman **Grouping ICD-10 ke Diagnosa Klinis** dengan tabel, filter kategori/status, dan halaman bernomor\n- Panel **Tambah/Ubah Diagnosa Klinis**: pilih banyak kode ICD-10 sekaligus, kode utama, dan opsi turunan\n- **Flagging Kronis / Penyakit Khusus langsung pada diagnosa klinis**, selain otomatis dari kode ICD-10\n- Kolom **Kelompok Penyakit** (bab ICD-10) dan sakelar status'],
  ['0.9.1', '2026-11-30', 'Perbaikan simpan Diagnosa Klinis', '- Tombol **Simpan** selalu bisa diklik dan menampilkan isian yang kurang\n- Kode ICD-10 yang diketik tetapi belum dipilih dari daftar ikut tersimpan bila kodenya cocok\n- Daftar hasil pencarian ICD-10 tertutup saat klik di luar atau menekan Esc, sehingga tidak lagi menutupi isian\n- Kartu Alur Pengelolaan, Contoh Pemanfaatan, dan Manfaat dihapus dari halaman'],
  ['0.10.0', '2026-11-30', 'Pendaftaran Pasien Terintegrasi', '- **Loket Admisi**: cari pasien (NIK/No. RM/IHS/BPJS/nama), pasien baru dengan No. RM otomatis, kunjungan & antrean, cetak bukti ber-QR\n- **IGD – Pendaftaran Cepat**: identitas diketahui atau **identitas sementara** (TMP-…), kunjungan IGD tanpa menunggu SATUSEHAT, cetak gelang\n- **Pendaftaran Mandiri (Kiosk)**: NIK/No. RM + tanggal lahir, data tersamarkan\n- **Antrean** per poli, **Data Pasien (MPI)**, **Rekonsiliasi & Merge** terkontrol\n- **Integrasi SATUSEHAT** lewat outbox (retry, dead-letter); NIK terenkripsi dan diaudit'],
  ['0.10.1', '2026-11-30', 'Scan KTP dengan kamera (OCR)', '- **Scan KTP** di Loket Admisi, IGD, dan Pendaftaran Mandiri: kamera → OCR di perangkat → NIK, nama, tempat/tgl lahir, jenis kelamin, alamat terisi otomatis\n- Skor keyakinan per isian, validasi silang dengan struktur NIK, wajib dicocokkan dengan KTP asli\n- Alternatif **Unggah foto KTP** bila kamera tidak tersedia; foto tidak diunggah ke server\n- IGD: pasien beridentitas jelas yang belum pernah berobat dapat didaftarkan dengan data minimal'],
  ['0.10.2', '2026-11-30', 'Penataan menu Pendaftaran & Master Data Integration', '- **Pendaftaran Pasien** kini berisi **Loket Admisi**, **Loket IGD**, dan **Kiosk**\n- **Antrean** pindah menjadi tab di dalam **Kiosk** (tampil bila memiliki hak Antrean)\n- **MPI (Identitas Pasien)**, **Rekonsiliasi & Merge Pasien**, dan **Konektor SATUSEHAT / FHIR** pindah ke **Master › Master Data Integration**\n- Halaman Rekonsiliasi menampilkan daftar identitas sementara IGD yang belum direkonsiliasi'],
  ['0.10.3', '2026-11-30', 'Penyederhanaan menu Bantuan', '- Bagian **Bantuan** di sidebar dihapus karena dobel: buka **Panduan, FAQ & Catatan Rilis** lewat ikon **?** dan **Chat & Helpdesk** lewat ikon chat di pojok kanan atas (juga di HP)\n- Halaman bantuan memiliki tab Panduan · FAQ · Catatan Rilis · Chat & Helpdesk\n- Menu **Catatan Rilis** pindah ke **Master › Konten Bantuan**'],
  ['0.11.0', '2026-11-30', 'Master Asuhan Keperawatan (SDKI · SLKI · SIKI)', '- **Master Keperawatan**: repository SDKI, SLKI, SIKI terversi dengan komponen diagnostik, indikator & skala, aktivitas, sinonim, dan sumber referensi\n- **Clinical Mapping**: relasi diagnosis–luaran–intervensi dengan alasan klinis & referensi\n- **Review & Persetujuan**: Draft → Review klinis → Disetujui (Komite) → Terbit; penyusun tidak dapat menyetujui karyanya sendiri\n- Revisi tanpa mengubah versi terbit, impor CSV bertahap, dan audit lengkap'],
  ['0.11.1', '2026-11-30', 'Perbaikan tampilan Asuhan Keperawatan di HP', '- Judul halaman tidak lagi terhimpit tombol; keterangan di bawah judul disembunyikan di layar kecil\n- Tombol Impor & Tambah berada di baris sendiri dengan lebar penuh'],
  ['0.11.2', '2026-11-30', 'Daftar kunjungan IGD baru & triase ESI', '- Daftar kunjungan IGD berupa kartu pasien: jenis kelamin, No. RM/identitas sementara, usia, tanggal lahir, penjamin, asal kedatangan, waktu datang & lama tunggu\n- **Triase ESI 1–5**: isi saat pendaftaran (opsional) atau ubah dari daftar; tercatat di audit\n- Ringkasan jumlah pasien per level triase sebagai filter, pencarian, dan urutan berdasarkan prioritas triase'],
  ['0.11.3', '2026-11-30', 'Daftar Loket Admisi berbasis kartu', '- Daftar pendaftaran Loket Admisi memakai kartu pasien yang sama dengan IGD: nomor antrean, status antrean, poliklinik, penjamin, jenis kunjungan, waktu daftar & lama tunggu\n- Ringkasan per status antrean (Menunggu, Dipanggil, Dilayani, Selesai, Dilewati) sebagai filter, filter poliklinik, dan urutan nomor antrean'],
  ['0.12.0', '2026-11-30', 'Room & Ward Management (Bed Management)', '- **Command Center**: bed siap, terisi, reservasi, tidak operasional & BOR; denah gedung per lantai/bangsal; antrean IGD menurut triase ESI; permintaan bed berjalan\n- **Denah Bed**: kartu bed per kamar dengan warna status (Tersedia, Terisi, Reservasi, Cleaning, Maintenance, Ditutup) dan tampilan tabel; penempatan IGD, pasien keluar, transfer, maintenance\n- **Permintaan Bed & Clinical Matching**: hard constraint keselamatan (unit, alat, isolasi, gender) → skor kecocokan klinis & administratif → keputusan petugas; override wajib alasan\n- Reservasi 30 menit → konfirmasi bangsal → alokasi; satu bed tidak bisa direservasi dua kali bersamaan; pasien keluar membuat bed masuk Cleaning, bukan langsung tersedia\n- **Master › Lokasi & Ruangan**: gedung, lantai, bangsal, kamar, bed + generator bed & verifikasi fisik'],
  ['0.12.1', '2026-11-30', 'Lokasi & Ruangan: kode otomatis & ubah data', '- Kode dibuat otomatis: gedung **GD-01**, bangsal menurut jenis (**RI-01**, **ICU-01**, **IGD-01**), kamar menurut lantai (**201**, **202**), bed **A, B, C** — tetap boleh diganti\n- Semua tingkat dapat diubah, termasuk kodenya: gedung, lantai (nomor & nama), bangsal, kamar, dan bed\n- Kode tampil sebagai label kecil terpisah dari nama; tombol **Ubah** tersedia di setiap tingkat\n- Mengganti kode kamar ikut memperbarui label bed; kode ganda ditolak dengan pesan yang jelas'],
  ['0.13.0', '2026-12-01', 'Patient Worklist Rekam Medis (IGD, Rawat Jalan, Rawat Inap)', '- Menu **Rekam Medis** kini aktif: **Pilih Layanan** menampilkan unit sesuai mapping Anda beserta ringkasan jumlah pasien per status\n- **Worklist Pasien** menyesuaikan jenis unit: IGD (triase ESI 1–5, waktu datang & lama tunggu, indikator lewat target), Rawat Jalan (antrean, dokter, status pemeriksaan), Rawat Inap (kamar/bed, kelas, DPJP, LOS, kapasitas & BOR)\n- Panel detail pasien: ringkasan episode, **DPJP utama, konsulen & PPA** dengan alasan dan histori, riwayat bed & kunjungan; ubah status pelayanan dengan kontrol versi\n- **Emergency Break Glass**: akses darurat dengan alasan, konfirmasi kata sandi, durasi 15/30/60 menit, seluruh aktivitas dicatat dan **wajib direview**\n- **Review Akses Darurat** & **Mapping Unit Pengguna** (masa berlaku & shift); cetak dan ekspor daftar tercatat di audit'],
  ['0.14.0', '2026-12-01', 'Aplikasi PWA untuk iOS & Android + notifikasi pembaruan', '- RME dapat **dipasang sebagai aplikasi** di Android (tombol **Pasang**) dan iPhone/iPad (Safari › **Bagikan** › **Tambahkan ke Layar Utama**): ikon sendiri, layar penuh, pintasan Worklist/Loket IGD/Bed\n- **Notifikasi pembaruan**: saat sistem diperbarui muncul banner **Pembaruan tersedia** berisi ringkasan perubahan dan tombol **Perbarui sekarang**; notifikasi juga masuk ke lonceng dan ke perangkat bila izin notifikasi diaktifkan\n- Setelah diperbarui, layar **Apa yang baru** menampilkan **semua** versi yang terlewat sejak terakhir Anda membuka aplikasi, lengkap dengan tautan panduan\n- Halaman **offline** saat tidak ada koneksi; demi keamanan data pasien **tidak disimpan** di perangkat'],
  ['0.14.1', '2026-12-01', 'Aplikasi lebih cepat', '- Respons data **2–2,5× lebih cepat** (Worklist, Pilih Layanan, Command Center Bed, notifikasi): pengecekan sesi & hak akses kini cukup satu kali ke database per permintaan\n- Halaman **Pilih Layanan** dan **Command Center Bed** memuat data sekaligus, tidak lagi per unit/satu per satu\n- Notifikasi & chat tidak diperiksa saat aplikasi tidak sedang dibuka (hemat baterai & kuota), langsung diperbarui saat dibuka kembali\n- Perbaikan: pada kunjungan pertama setelah pemasangan PWA, halaman tidak lagi termuat ulang sendiri (isian login tidak hilang)'],
  ['0.14.2', '2026-12-01', 'Master User: foto, jenis kelamin & penempatan unit baru', '- **Foto profil** pengguna: unggah dari form Ubah User (otomatis dipotong persegi & dikecilkan); tanpa foto tampil **ikon laki-laki/perempuan**\n- Kolom **Jenis kelamin**; bila kosong otomatis dibaca dari **NIP ASN** (digit ke-15: 1 = laki-laki, 2 = perempuan)\n- **Penempatan unit** kini berupa daftar **Unit Tersedia** & **Unit Terpakai** dengan pencarian: unit kerja serta poli/bangsal/IGD; poli/bangsal yang dipilih langsung menjadi unit worklist Rekam Medis'],
  ['0.15.0', '2026-12-01', 'Master askep RS diimpor + CTS Builder (Template Asuhan)', '- **Impor langsung master asuhan keperawatan RS**: 91 SDKI (penyebab, gejala mayor/minor, faktor risiko, kondisi klinis), 81 SLKI (1.079 indikator dengan skala 1–5), 128 SIKI (1.334 aktivitas + teks implementasi), dan 309 mapping SDKI–SLKI/SIKI berstatus **Terbit**; entri dengan kode tidak baku masuk **Review klinis**\n- **CTS Builder (Template Asuhan)** aktif: susun template per diagnosis & konteks unit (Umum, IGD, ICU, Maternitas, dll.) dari mapping terbit — pilih luaran, indikator, intervensi, dan aktivitas bawaan; alur draft → review → disetujui → terbit\n- 85 template awal dibangkitkan dari mapping utama setiap diagnosis\n- Detail SIKI menampilkan teks implementasi tiap aktivitas (kalimat dokumentasi tindakan)'],
  ['0.16.0', '2026-12-01', 'Impor pegawai & unit SIMRS ke Master User dan Golongan/Role', '- **1.557 pegawai** dari SIMRS masuk Master User sebagai akun **belum aktivasi** (belum dapat login sampai diaktivasi): nama lengkap dengan gelar, username otomatis, serta **ID Pegawai SDM & Billing**\n- **Golongan/Role** mengikuti peran SIMRS (Dokter Spesialis, Perawat Bedah, Perawat Anestesi, Asisten Apoteker, Ahli Gizi, Verifikator, dll.); hak awal disalin dari golongan terdekat. Peran **Superadmin SIMRS tidak otomatis menjadi Administrator RME**\n- **185 unit billing** per instalasi (Rawat Jalan, Rawat Inap, IGD, Penunjang) tersedia di **Penempatan unit**\n- Master User: kolom Pegawai SDM/Billing, filter status aktivasi, pencarian ID pegawai, dan paginasi'],
  ['0.16.1', '2026-12-01', 'Menu Mapping Unit Pengguna digabung ke Master User', '- Menu **Rekam Medis › Mapping Unit Pengguna** dihapus; penempatan unit (termasuk poli, bangsal, IGD untuk worklist) cukup diatur di **Manajemen User › Pengguna › Penempatan unit**\n- Data mapping yang sudah ada tetap berlaku'],
  ['0.16.2', '2026-12-01', 'Aktivasi massal akun pegawai SIMRS', '- Akun pegawai hasil impor SIMRS langsung **diaktivasi dengan password default**: wajib mengganti password saat login pertama; password default berlaku 7 hari (setelah itu minta aktivasi ulang ke administrator)\n- Akun yang sudah memiliki password tidak diubah'],
  ['0.17.0', '2026-12-01', 'Unified Clinical Workspace: EHR, order, penunjang, farmasi, clinical pathway', '- **EHR per pasien** (Rekam Medis › Worklist › *Buka EHR*) bergaya RME RTN: navigasi kiri, strip identitas, **Snapshot Klinis** TTV\n- **TTV & NEWS2** (RCP 2017) otomatis dengan eskalasi ke DPJP, grafik tren per parameter\n- **CPPT/SOAP** draft → tanda tangan → addendum berversi; verifikasi DPJP untuk catatan PPDS/dokter umum\n- **Diagnosa ICD-10** utama/sekunder (wajib sebelum pulang)\n- **Resep elektronik** (Cito/Obat pulang/Plan, high alert, cek duplikasi) dan **Farmasi**: telaah administratif-farmasetik-klinis, verifikasi, penyerahan\n- **Order penunjang** Lab PK/PA, Mikrobiologi, Radiologi, EKG, Echo, Endoskopi, Hemodialisis; dipecah otomatis per unit; worklist unit penunjang dengan input hasil, validasi, koreksi berversi, **nilai kritis** + konfirmasi read-back\n- **Template order per PPA** (pribadi/dibagikan) dan **grafik** order saya\n- **Clinical Pathway**: master berversi dengan pengesahan empat mata, saran otomatis sesuai ICD-10, checklist harian & variance, kepatuhan\n- **Status Pasien** (Sembuh, Kontrol, Rujuk balik, Dirujuk, APS, Meninggal, MRS, dll.) terhubung ke worklist, cara pulang e-Klaim, dan antrean SATUSEHAT (Encounter, Observation, Condition, ServiceRequest, MedicationRequest, DiagnosticReport)\n- **AI Assistant**: ringkasan SBAR, draf CPPT, draf resume pulang — hanya draf, wajib ditinjau\n- Formularium & katalog penunjang awal adalah **data contoh** yang wajib diverifikasi Instalasi Farmasi/Lab/Radiologi\n- Tampilan memakai font Inter dan palet biru RTN'],
  ['0.17.1', '2026-12-01', 'Alias pasien tidak dikenal & tampilan identitas di HP', '- Pasien tidak dikenal kini dinamai **Mr. X** (laki-laki) atau **Mr. Y** (perempuan) diikuti ID sementara unik; data lama ikut diperbarui\n- Jenis kelamin belum diketahui: **Pasien X**\n- Perbaikan tampilan identitas pasien di panel Worklist dan header EHR pada layar HP (nama tidak lagi tersusun vertikal)'],
  ['0.18.0', '2026-12-01', 'Penunjang Medis per instalasi & referensi SATUSEHAT', '- Menu baru **Pelayanan › Penunjang Medis**: Laboratorium Patologi Klinik, Patologi Anatomi, Mikrobiologi, Radiologi, Endoskopi, Hemodialisis, Kardiologi (EKG & Echo), Penunjang Lain — masing-masing worklist sendiri; hak akses lama Laboratorium/Radiologi/Penunjang lain diteruskan otomatis\n- **Permintaan penunjang di EHR** seperti RME RTN: kartu per instalasi → *Pilih* → item per kelompok (mis. USG, CT Scan, Hematologi, Kimia Klinik), pencarian, Rutin/Urgent/CITO, keranjang per instalasi, template\n- Item pemeriksaan memakai kode **LOINC** dan spesimen **SNOMED CT** sesuai standar SATUSEHAT; payload ServiceRequest kini berisi kategori & spesimen, dan penerimaan sampel mengantrekan resource **Specimen**\n- **Katalog Pemeriksaan Penunjang**: tab per instalasi, pencarian kode dari rilis LOINC/SNOMED di Clinical Terminology, **impor CSV** dari Master SATUSEHAT atau referensi/SIMRS RS (template & ekspor tersedia), master jenis spesimen\n- Hasil penunjang di EHR dipisah per instalasi'],
  ['0.19.0', '2026-12-01', 'Master Alat Kesehatan selaras KFA SATUSEHAT', '- Menu **Master › Pharmacy & Medical Device › Alat Kesehatan (KFA Alkes)** kini aktif\n- Katalog alkes: kode **KFA alkes** SATUSEHAT, **Nomor Izin Edar** (AKL/AKD/PKRT), **kelas risiko A–D**, kategori sesuai Permenkes 62/2017, jenis (BMHP/Alat/Implan/Reagen), merek, produsen, steril, sekali pakai, elektromedik, lateks\n- **Cari di KFA SATUSEHAT**: langsung ke API KFA bila kredensial SATUSEHAT diset di server, atau dari rilis KFA di Clinical Terminology; satu kode KFA hanya untuk satu item\n- **Impor/Ekspor CSV** (template tersedia) dari KFA, SIMRS, atau e-Katalog RS\n- **Inventaris & Kalibrasi**: unit alat per nomor aset/seri/UDI, lokasi, status, tanggal kalibrasi (otomatis dari interval), peringatan kalibrasi lewat & ≤30 hari; dikirim ke antrean SATUSEHAT sebagai resource **Device**\n- 23 item awal adalah **data contoh** tanpa kode KFA/NIE — wajib dilengkapi Instalasi Farmasi/IPSRS'],
  ['0.20.0', '2026-12-01', 'Master Data Integration: Wilayah, MSI, Organisasi, Tenaga Kesehatan (SATUSEHAT)', '- **Master Wilayah**: kode Kemendagri bertingkat (provinsi → kab/kota → kecamatan → desa) dengan kode SATUSEHAT tanpa titik; 38 provinsi terisi, impor CSV data resmi atau sinkron dari master wilayah SATUSEHAT\n- **MSI (Fasilitas Kesehatan)**: profil RS (kode Kemenkes, kode PPK BPJS, kelas, akreditasi, Organization ID SATUSEHAT) dan daftar faskes rujukan; impor CSV\n- **Organisasi**: hierarki SATUSEHAT Organization (root RS → instalasi/unit bertipe *dept* dengan *partOf*), dibangun otomatis dari master Unit; antrean registrasi ke SATUSEHAT & tarik ID dari SATUSEHAT\n- **Tenaga Kesehatan**: data nakes otomatis dari akun PPA; NIK terenkripsi (tampil tersamar), cari **Nomor IHS** praktisi berdasarkan NIK, STR (seumur hidup) & SIP (5 tahun) dengan peringatan kedaluwarsa\n- Nomor IHS DPJP kini dipakai otomatis saat Encounter disiapkan untuk SATUSEHAT\n- Sinkron langsung ke SATUSEHAT aktif setelah kredensial SATUSEHAT diset di server'],
  ['0.20.1', '2026-12-01', 'Tampilan master lebih nyaman di HP', '- Halaman master (Katalog Penunjang, Formularium, Clinical Pathway, Alat Kesehatan, Wilayah, MSI, Organisasi, Tenaga Kesehatan) di HP: judul ringkas tanpa deskripsi, tombol aksi & tab instalasi berupa chip yang bisa digeser, kartu statistik bergeser horizontal\n- Tabel otomatis tampil sebagai **kartu** di layar HP (judul di atas, detail berlabel di bawah)\n- Deskripsi di bawah judul Katalog Pemeriksaan Penunjang dihapus'],
  ['0.21.0', '2026-12-01', 'Mode offline untuk Worklist & EHR', '- **Worklist dan EHR tetap bisa dibuka saat koneksi putus** untuk pasien yang datanya sudah dimuat (≤ 24 jam). Tombol **Siapkan offline** di Worklist menyimpan EHR semua pasien di halaman tersebut sekaligus\n- Input **TTV, CPPT, diagnosa, resep, order penunjang, status pelayanan, dan checklist clinical pathway** saat offline disimpan di perangkat, langsung tampil bertanda *belum terkirim*, lalu **dikirim otomatis** berurutan saat online — server menolak duplikat\n- Penanda **Offline / belum terkirim** di header; panel sinkronisasi untuk kirim ulang atau meninjau data yang ditolak/konflik (mis. status sudah diubah petugas lain)\n- Keamanan: data di perangkat **terenkripsi AES-256** dengan kunci per pengguna yang tidak dapat diekspor, kedaluwarsa 24 jam, dihapus saat logout/ganti pengguna; logout diperingatkan bila masih ada data belum terkirim; penyiapan offline tercatat di audit\n- Membutuhkan koneksi: status pulang, AI Assistant, verifikasi farmasi & validasi penunjang'],
  ['0.22.0', '2026-12-02', 'Tampilan login baru dengan logo RSUD & animasi memuat', '- Halaman masuk, lupa & reset password memakai **logo RSUD R.T. Notopuro Sidoarjo** dengan tema gelap biru–hijau, kartu kaca, dan sudut dekoratif\n- Tombol **Masuk** bergradasi hijau–biru dengan efek kilau dan animasi saat disentuh\n- **Animasi memuat** baru (logo dalam kartu putih, cincin berputar, bilah progres) saat masuk aplikasi dan saat berpindah halaman yang lambat\n- Logo RSUD juga tampil di sidebar'],
  ['0.22.1', '2026-12-02', 'Tombol & ikon bergradasi dengan animasi', '- **Beranda**: setiap kartu fitur punya ikon dalam ubin bergradasi warna-warni; saat disentuh kartu terangkat, ikon berputar dengan kilau, dan panah muncul; angka statistik bergradasi\n- **Semua tombol**: tombol utama bergradasi biru–hijau dengan kilau saat disentuh; tombol lain berlatar gradasi lembut dan sedikit terangkat; efek tekan saat diklik\n- **Ikon beranimasi sesuai fungsinya**: muat ulang berputar, tambah/tutup berotasi, unduh/unggah memantul, lonceng bergoyang, hapus bergetar, panah bergeser, AI bergoyang\n- Menu & tab aktif bergradasi; lencana notifikasi berdenyut\n- Animasi otomatis dimatikan bila perangkat diatur untuk mengurangi gerakan'],
  ['0.23.0', '2026-12-02', 'Font baru & animasi di seluruh fitur', '- Font aplikasi diganti **Plus Jakarta Sans** (lebih modern & mudah dibaca, seperti aplikasi mobile)\n- Setiap pindah fitur, halaman muncul dengan animasi halus\n- Ikon judul halaman & judul kartu tampil dalam ubin bergradasi yang beranimasi\n- Tab, segmen, langkah & pilihan aktif di Pendaftaran, Rekam Medis, Bed Management, Keperawatan, Bantuan, Chat hingga Akun Saya bergradasi; kartu & KPI terangkat saat disentuh\n- Tabel: kepala bergradasi lembut & baris menyala saat disentuh; kotak isian bercahaya saat aktif\n- Jendela dialog & notifikasi muncul dengan animasi; warna kode klinis (ESI, status, jenis layanan) tetap dipertahankan'],
  ['0.23.1', '2026-12-02', 'Perbaikan dialog form (Tambah User dll.)', '- Semua jendela dialog kini dinamis mengikuti tinggi layar: **judul dan tombol Batal/Simpan selalu terlihat**, hanya isi form yang digulir — di desktop, HP, maupun PWA\n- Memperbaiki dialog yang memanjang setinggi halaman sejak animasi perpindahan halaman v0.23.0'],
  ['0.24.0', '2026-12-02', 'Chat: lihat rekan yang sedang online per golongan', '- Panel **Online** di Chat: daftar rekan kerja yang sedang membuka aplikasi (titik hijau berdenyut), lengkap dengan foto/ikon dan golongannya\n- Dikelompokkan **per golongan** (Perawat, Dokter Spesialis, Bidan, dst.) dengan jumlah yang online; chip filter golongan dan pencarian nama/golongan\n- Centang *Tampilkan juga yang offline* untuk menghubungi rekan yang sedang tidak aktif (tertera kapan terakhir aktif)\n- Klik nama untuk langsung membuka percakapan\n- Di HP/tablet panel dibuka lewat tombol **Online** di kanan atas Chat\n- Status online diperbarui otomatis; hilang saat keluar aplikasi atau ±90 detik setelah aplikasi ditutup/disembunyikan'],
  ['0.24.1', '2026-12-02', 'Sidebar bisa diciutkan & Master User lebih ringkas', '- **Sidebar dapat diciutkan** menjadi ikon saja (tombol di samping logo atau **Ctrl+B**); pilihan tersimpan di perangkat. Arahkan kursor ke ikon untuk melihat nama menu; klik grup menu untuk melebarkan kembali\n- **Master User**: tabel menyesuaikan lebar layar tanpa geser ke samping, nama pengguna lebih kecil & rapi (maks. 2 baris), kolom Pegawai SDM dan Pegawai Billing disembunyikan (ID pegawai tetap bisa dicari); di layar sedang kolom Login terakhir disembunyikan'],
  ['0.24.2', '2026-12-02', 'Tombol Batal di dialog Kelola PPDS', '- Dialog **Kelola** di Akses PPDS kini punya tombol **Batal** dan **Simpan status** di bagian bawah yang selalu terlihat\n- Semua dialog lain yang sebelumnya tanpa tombol penutup kini memiliki tombol **Tutup**\n- Pilihan **Supervisor** rotasi PPDS kini memuat dokter spesialis (DPJP) dan dokter umum, lengkap dengan golongannya'],
  ['0.24.3', '2026-12-02', 'Golongan Dokter Spesialis tersedia otomatis', '- Golongan profesi standar yang dipakai fitur klinis — **Dokter Spesialis (DOKTER_SP)**, Dokter Spesialis Radiologi, Dokter Spesialis Patologi/Laboratorium, Perawat Bedah, Perawat Anestesi, Asisten Apoteker/TTK, Ahli Gizi, Mikrobiologi, Teknolog Transfusi Darah, Radioterapis, Fisikawan Medis — kini dibuat otomatis dengan hak menu disalin dari golongan dasarnya\n- Form **Tambah golongan**: kode terisi otomatis dari nama, menyarankan kode standar, dan langsung memperingatkan bila kode sudah dipakai (beserta nama golongan pemakainya)'],
  ['0.24.4', '2026-12-02', 'Perbaikan tampilan Master User di HP', '- Tombol **Ubah / Aksi / Hak** pada kartu pengguna di HP kembali terlihat penuh, sejajar, dan mudah disentuh\n- Baris Unit & Status pada kartu rata kanan dengan rapi\n- Deskripsi di bawah judul halaman disembunyikan di HP agar tidak terpotong'],
  ['0.25.0', '2026-12-02', 'Kebijakan login: 1 akun 1 perangkat', '- Satu akun hanya bisa **aktif di satu perangkat**. Login di perangkat baru otomatis mengakhiri sesi di perangkat lama\n- Perangkat lama **keluar otomatis** dalam ±15 detik saat aplikasi terbuka. Muncul pemberitahuan berisi perangkat pengganti dan waktunya, juga notifikasi sistem bila izin notifikasi diberikan\n- Pemilik akun menerima **notifikasi keamanan** di lonceng. Jika bukan Anda, segera ganti password\n- Data pasien ter-cache di perangkat lama dihapus. Input offline yang belum terkirim tetap disimpan dan dikirim setelah login lagi\n- Kejadian tercatat di log login sebagai `SESSION_REPLACED` (kode `AUTH-008`)'],
  ['0.25.1', '2026-12-02', 'Perbaikan rotasi PPDS dengan supervisor dokter spesialis', '- Rotasi PPDS kini bisa disimpan dengan **dokter spesialis** sebagai supervisor. Sebelumnya ditolak dengan pesan "akun belum aktif" walaupun akunnya aktif\n- Pesan gagal lebih jelas: membedakan akun supervisor yang **belum aktif** dari user yang **bukan dokter**'],
  ['0.25.2', '2026-12-02', 'Form Kelola PPDS tertutup otomatis', '- Form **Kelola PPDS** otomatis tertutup setelah berhasil **Tambah rotasi**, **Simpan status**, atau **Akhiri/Cabut rotasi**, dan daftar peserta langsung diperbarui\n- Bila gagal, form tetap terbuka agar isian bisa diperbaiki'],
  ['0.26.0', '2026-12-02', 'Terminologi: Pencarian, Sistem & Versi, dan Import & Rilis jadi satu halaman', '- Menu **Terminology Search**, **Sistem & Versi Terminologi**, dan **Import & Versi Rilis** digabung menjadi satu menu **Terminologi** dengan tiga tab\n- Tab berupa kartu dengan ikon gradasi beranimasi dan ringkasan jumlah konsep serta sistem yang sudah terisi. Di HP, ketiga tab tampil sejajar\n- Tabel lebih rapi: header lengket, baris lebih lega, efek hover, dan kode tampil sebagai label\n- Hak akses tiap tab tetap mengikuti hak lama dan ikut dipindahkan. Tab yang tidak boleh diakses disembunyikan\n- Tautan lama tetap berfungsi dan diarahkan otomatis ke tab yang sesuai'],
  ['0.27.0', '2026-12-02', 'ICD-10, ICD-9-CM, dan Diagnosa Klinis jadi satu halaman', '- Menu **ICD-10**, **ICD-9-CM**, dan **Diagnosa Klinis** digabung menjadi satu menu **ICD & Diagnosa Klinis** dengan tiga tab bergaya sama seperti Terminologi\n- Tab menampilkan ikon gradasi beranimasi dan jumlah kode ICD-10 dan ICD-9-CM yang sudah dimuat\n- Pohon ICD lebih rapi: kode tampil sebagai label dan baris disorot saat diarahkan. URI kanonis, penerbit, dan versi rilis tampil ringkas di atas daftar\n- Hak akses tiap tab tetap mengikuti hak lama dan ikut dipindahkan. Tab yang tidak boleh diakses disembunyikan\n- Tautan lama (termasuk tautan ke diagnosa klinis tertentu) diarahkan otomatis ke tab yang sesuai'],
  ['0.28.0', '2026-12-02', 'Ikon aplikasi baru: maskot RSUD', '- Ikon aplikasi (PWA), ikon notifikasi, dan favicon memakai **maskot RSUD** di atas latar gradasi biru–toska–hijau\n- Animasi memuat menampilkan maskot yang **melayang**, dengan bingkai **gradasi yang bergerak** dan cincin berputar\n- Ikon di layar utama HP diperbarui otomatis. Bila masih tampil ikon lama, hapus lalu pasang ulang aplikasi'],
  ['0.29.0', '2026-12-02', 'Master KPTL dari data resmi SATUSEHAT', '- Menu **KPTL** kini berisi data resmi dokumentasi **SATUSEHAT Kemenkes**: 16.557 kode (base code, tindakan & pemeriksaan, layanan kamar), lengkap dengan status aktif/tidak aktif, versi, dan modifier yang diizinkan\n- Empat tab bergaya sama dengan menu lain: **Daftar KPTL**, **Mapping ICD-9-CM → KPTL** (3.859 padanan resmi v4.0), **Modifier** (2.240 kode per kategori), dan **Perubahan Kode** lama → baru (748)\n- **ICD-9-CM** ikut terisi dari lampiran mapping SATUSEHAT, dikelompokkan per bab\n- CodeSystem KPTL `http://terminology.kemkes.go.id/CodeSystem/kptl` ditandai terverifikasi\n- Data dapat diperbarui kapan saja dari **Terminologi › Import & Rilis** (sumber "KPTL SATUSEHAT Kemenkes")'],
  ['0.30.0', '2026-12-02', 'Master LOINC dan SNOMED CT dari data resmi SATUSEHAT', '- Menu **LOINC** berisi Lampiran Terminologi SATUSEHAT dengan tiga tab: **Laboratorium** (Patologi Klinik, Patologi Anatomi, Mikrobiologi, Parasitologi), **Radiologi & Nuklir** (XR, CT, MRI, USG, BMD, intervensional, gigi, kedokteran nuklir), dan **Answer List** (nilai hasil, organisme, parasit, jamur, stadium)\n- Tiap pemeriksaan menampilkan nama Indonesia, LOINC long common name, spesimen, tipe hasil, satuan, dan atribut LOINC. Kode lokal Kemkes ditandai khusus\n- Menu **SNOMED CT** berisi 688 konsep yang dipakai SATUSEHAT di 21 use case, dengan tab **Konsep SNOMED CT**, **Per Use Case** (variabel dan elemen FHIR), dan **Terminologi Klinis Kemkes**\n- Data dapat diperbarui dari **Terminologi › Import & Rilis**. Rilis SNOMED CT lengkap tetap memerlukan Affiliate License'],
  ['0.31.0', '2026-12-02', 'Master UCUM ditata ulang + validasi satuan lab SATUSEHAT', '- Menu **UCUM (Satuan)** kini bertab seperti LOINC dan SNOMED CT: **Satuan**, **Satuan Lab SATUSEHAT**, dan **Besaran**\n- **Satuan**: 772 satuan resmi NLM dengan filter kategori (klinis, non-klinis, usang, konstanta) dan besaran, simbol cetak, LOINC property, serta jumlah pemeriksaan lab yang memakainya\n- **Satuan Lab SATUSEHAT**: 117 penulisan satuan di lampiran lab SATUSEHAT diperiksa dengan validator UCUM resmi. Hasilnya valid, perlu disesuaikan (dengan saran kode, mis. `IU/mL` → `[IU]/mL`, `µg/L` → `ug/L`, `g/24 jam` → `g/(24.h)`), atau bukan UCUM\n- **Besaran**: satuan dikelompokkan per besaran (mass, volume, amount of substance, …). Klik satu baris untuk membuka daftar satuannya'],
  ['0.32.0', '2026-12-02', 'Ikon header baru yang lebih elegan', '- Tombol header kini berupa tile gradasi dengan warna khas per fungsi: **menu** biru, **panduan** ungu, **chat** toska, **notifikasi** amber, dan **keluar** merah muda\n- Saat disentuh atau diarahkan, tile berubah menjadi gradasi penuh dan sedikit terangkat\n- Lonceng berayun berkala bila ada notifikasi baru, ikon chat berdenyut bila ada pesan baru\n- Lencana jumlah berupa pil gradasi bercincin putih (di atas 99 tampil 99+)'],
  ['0.33.0', '2026-12-02', 'MPI dan MSI & Wilayah jadi satu menu bertab', '- **Rekonsiliasi & Merge Pasien** digabung ke menu **MPI — Identitas Pasien** dengan dua tab: **Data Pasien (MPI)** dan **Rekonsiliasi & Merge**\n- **MSI** dan **Master Wilayah** digabung menjadi satu menu **MSI & Wilayah** dengan tab **Fasilitas Kesehatan (MSI)** dan **Wilayah**\n- Tampilan tab sama seperti Terminologi: kartu ikon gradasi beranimasi. Di HP, kedua tab tampil sejajar\n- Hak akses tiap tab tetap mengikuti hak lama dan ikut dipindahkan. Tautan lama diarahkan otomatis ke tab yang sesuai'],
  ['0.33.1', '2026-12-02', 'Tampilan master terminologi lebih bersih', '- Keterangan sumber di bawah halaman **UCUM**, **LOINC**, **SNOMED CT**, dan **KPTL** dihapus agar tampilan lebih bersih\n- Tab **Satuan Lab SATUSEHAT** menampilkan petunjuk bila data pemeriksaan LOINC belum dimuat'],
  ['0.34.0', '2026-12-02', 'Tampilan baru Audit & Monitoring CTS dan Mapping Workbench', '- **Audit & Monitoring CTS**: kartu KPI berikon gradasi (import selesai, berjalan, gagal, total konsep), filter aktivitas berupa chip, dan linimasa aktivitas dengan ikon dan warna per jenis. Label mudah dibaca (mis. Import selesai), dan ringkasan angka tampil sebagai chip\n- **Mapping Workbench**: tiap mapping tampil sebagai kartu jembatan **sumber → relasi → target**, dengan simbol relasi (= setara, ≈ berkaitan, ⊃ ⊂ lebih luas/sempit). Ada filter status dengan jumlah, filter sistem, pencarian istilah, dan pembagian halaman. Mapping yang menunggu review tampil paling atas'],
  ['0.34.1', '2026-12-02', 'Kartu satuan UCUM yang lebih rapi', '- Tab **Satuan** di UCUM kini berupa kartu: kode dan simbol di baris atas, nama satuan tebal, keterangan singkat, serta chip besaran, LOINC property, metrik, dan jumlah pemeriksaan lab\n- Isian kosong tidak lagi ditampilkan. Kartu tampil satu kolom di HP dan beberapa kolom di layar lebar, dengan warna aksen per kategori'],
  ['0.35.0', '2026-12-02', 'Tampilan baru ICD-10 dan ICD-9-CM', '- Tab **ICD & Diagnosa Klinis** kini menampilkan lencana rilis di kartunya, mis. **WHO 2019**, **SATUSEHAT v4.0**, dan jumlah diagnosa klinis aktif. Keterangan URI/penerbit di bawah tab dihapus\n- Pohon ICD-10 dan ICD-9-CM didesain ulang: bab tampil sebagai kartu dengan lencana kode bergradasi dan jumlah turunan. Tingkat di bawahnya memakai garis panduan dan warna kode berbeda per tingkat (blok, kategori, subkategori)\n- Filter Diagnosa Kronis/Penyakit Khusus bisa digeser di HP, tidak lagi turun ke baris baru'],
  ['0.35.1', '2026-12-02', 'Kartu data di HP rata kiri dan rapi', '- Semua tabel yang tampil sebagai kartu di HP kini memakai dua kolom lurus: label rata kiri di kolom kiri dan nilai rata kiri di kolom kanan. Berlaku di KPTL, LOINC, SNOMED CT, UCUM, Terminologi, Master User, Wilayah, Import, dan halaman lain\n- Nilai yang panjang turun ke baris berikutnya tanpa menggeser label. Tombol aksi tetap di kanan bawah kartu'],
  ['0.36.0', '2026-12-02', 'Menu master lebih elegan, keterangan hilang-timbul, timer notifikasi', '- Keterangan di bawah judul halaman (sumber, penjelasan, catatan) kini tersembunyi. Arahkan kursor atau ketuk ikon **ⓘ** di samping judul untuk menampilkannya\n- Kotak status SATUSEHAT yang besar diganti pil status ringkas. Detailnya muncul di ikon ⓘ\n- Notifikasi singkat punya **bilah hitung mundur** dan tombol **×**, tampil lebih singkat (±4,5 detik), dan berhenti sementara saat diarahkan kursor\n- Kartu **Pembaruan tersedia** menutup otomatis dalam 12 detik dengan hitung mundur di tombol Nanti. **Perbarui sekarang** memuat ulang lebih cepat\n- Jendela **Apa yang baru** menutup otomatis dalam 20 detik dengan bilah waktu. Hitungan berhenti saat diarahkan kursor dan berhenti total saat Anda membuka detail\n- **Dashboard CTS** didesain ulang (kartu KPI dan kartu sistem berikon) dan diperbaiki: sebelumnya gagal dimuat setelah sistem Terminologi Klinis Kemkes ditambahkan\n- Tabel di seluruh menu master memakai gaya header dan hover yang sama. Daftar sumber di Import & Rilis dirapikan'],
  ['0.36.1', '2026-12-02', 'LOINC: data hasil import berkas tampil kembali', '- Tab baru **Semua Kode LOINC** menampilkan seluruh kode LOINC di sistem, termasuk hasil **import berkas Loinc.csv**, dengan filter sumber (Lampiran SATUSEHAT / Import berkas) dan status\n- Data import tidak pernah terhapus. Sebelumnya data itu hanya tidak tampil karena halaman LOINC menyaring kode dari lampiran SATUSEHAT saja\n- Tab Laboratorium dan Radiologi kini mengelompokkan per lampiran SATUSEHAT, sehingga kode yang juga ada di hasil import tetap tampil\n- Lampiran SATUSEHAT dimuat otomatis saat pembaruan walaupun sudah ada data hasil import. Nama dari rilis LOINC resmi hasil import tidak ditimpa'],
  ['0.36.2', '2026-12-02', 'Katalog Obat dan Alat Kesehatan di HP lebih rapi', '- Nilai berupa teks biasa (mis. kode, bentuk, rute) kini sejajar dengan nilai berupa label (mis. status) di kartu HP. Sebelumnya teks biasa mulai lebih ke kanan\n- Teks panjang seperti kategori alat kesehatan turun ke baris berikutnya dan tidak lagi melewati tepi kartu\n- Berlaku di semua menu yang tampil sebagai kartu di HP, termasuk Katalog Obat, Alat Kesehatan, Tenaga Kesehatan, Organisasi, Unit, Golongan, Audit Login, Pemulihan Akun, dan Akses PPDS'],
  ['0.37.0', '2026-12-02', 'Menu KFA dan ATC baru sesuai standar resmi', '- **Kamus Farmasi & Alkes (KFA)** dengan empat tab: **Produk KFA** (level BZA, POV, dan POA sesuai struktur resmi SATUSEHAT, plus sediaan, zat aktif, ATC, produsen, dan NIE), **Cari di SATUSEHAT** (pencarian langsung ke API KFA, hasil bisa disimpan ke master), **Struktur Kode** (format kode, tata penamaan, dan pemakaian di FHIR), serta **Sinkron & Import**\n- Sinkron bertahap seluruh produk farmasi dari **API KFA SATUSEHAT** dengan bilah progres. Aktif setelah kredensial SATUSEHAT diisi di server\n- **Klasifikasi ATC** (WHO Collaborating Centre, rujukan BPOM/KFA) dengan tab **Hierarki** (pohon 5 level), **Cari** (kode, zat, DDD, dan jumlah produk KFA terkait), **Struktur Level** (5 level dan 14 kelompok utama anatomi), serta **Import**\n- Format import baru: **ATC WHO/WHOCC** (hierarki dibentuk otomatis dari kode, DDD disimpan) dan **KFA SATUSEHAT** (level BZA/POV/POA otomatis dari kode), lengkap dengan template CSV'],
  ['0.37.1', '2026-12-02', 'Data contoh KFA dan ATC untuk uji coba', '- Menu **KFA** dan **ATC** kini berisi **data contoh (dummy)** untuk mencoba tampilan dan alur: 45 produk KFA (15 rantai BZA → POV → POA untuk obat yang umum di RS) dan 115 kode ATC (14 kelompok utama anatomi dan rantai 5 level, sebagian dengan DDD)\n- Data contoh ditandai pil **Data contoh** di samping judul. Kode KFA contoh berpola 9x99xxxx, dan produsen serta merek bersifat fiktif\n- Data contoh **terhapus otomatis** saat data resmi dimuat (sinkron SATUSEHAT atau import berkas). Bisa juga dihapus atau dimuat ulang manual di tab Sinkron & Import / Import'],
  ['0.38.0', '2026-12-02', 'Impor paket master askep SIMRS dari aplikasi', '- Tombol baru **Impor paket SIMRS** di **Master Keperawatan**: unggah 5 berkas CSV ekspor master askep SIMRS (kategori, SDKI, SLKI/SIKI, komponen, mapping). Berkas dikenali otomatis dari kolomnya\n- **Pratinjau & laporan mutu data** sebelum impor: jumlah SDKI, SLKI, SIKI, mapping, komponen, indikator, dan aktivitas, serta koreksi kategori/subkategori sesuai rentang kode SDKI, kode yang dinormalkan, dan data yang belum lengkap\n- Diolah sama persis dengan paket resmi. **Nama staf tidak ikut tersimpan**, baris ganda dan data terhapus dibuang. Entri berkode bermasalah masuk sebagai Review klinis\n- Impor dalam **satu transaksi** (semua atau tidak sama sekali). Entri yang sudah ada tidak ditimpa, dan paket yang sama tidak diimpor dua kali. Versi standar SDKI/SLKI/SIKI dibuat otomatis, sehingga bisa dipakai saat Master Keperawatan masih kosong. Template asuhan dibangkitkan dari mapping utama\n- Perbaikan: migrasi database kini berhasil pada database yang benar-benar baru'],
  ['0.39.0', '2026-12-02', 'Tampilan baru Master Keperawatan', '- Kartu ringkasan dan tab digabung menjadi tab **SDKI · SLKI · SIKI · Mapping** berikon gradasi, lengkap dengan jumlah terbit, draft/proses, dan lencana versi aktif. **Klasifikasi** dan **Versi & Sumber** menjadi tab kecil di kanan\n- Tombol impor disatukan dalam menu **Impor ▾** (Paket SIMRS / Berkas entri). Di HP, header jauh lebih ringkas\n- Filter disederhanakan: chip jenis/ekspektasi, sedangkan kategori, subkategori, status, dan versi ada di panel **Filter** dengan penanda jumlah filter aktif dan tombol Reset\n- Daftar SDKI **dikelompokkan per kategori › subkategori** dan tampil dua kolom di layar lebar\n- Panel detail: langkah tata kelola yang sudah lewat bertanda ✓ dengan langkah aktif bergradasi, dan daftar panjang (penyebab, gejala, dll.) tampil dua kolom'],
  ['0.40.0', '2026-12-02', 'Impor register ruangan: Lokasi & Gedung, Unit/Instalasi, mapping kamar & bed', '- Menu **Lokasi & Ruangan** kini punya tab **Struktur Lokasi** dan **Register Ruangan**\n- **Impor register ruangan** (.xlsx/.csv: Kode Ruangan, Nama Gedung, Lantai, Nama Ruangan, Penanggung Jawab) dengan pratinjau sebelum disimpan\n- Kode internal **RTN-Gxx-Lxx-Rxxx** otomatis membentuk **Gedung** (Gxx) dan **Lantai** (Lxx); nama gedung diambil dari lembar *Kode Gedung*\n- Jabatan penanggung jawab dipetakan ke **Unit/Instalasi** (kode, jenis, kelompok dapat diubah; unit bernama sama dipakai ulang)\n- **Mapping kamar & bed**: ruang rawat inap/intensif/IGD/peristi diusulkan menjadi bangsal → kamar → bed per jenis perawatan (ICU, HCU, NICU, PICU, Isolasi, VK, Observasi); jumlah bed per kamar bisa diatur\n- **Laporan mutu**: kode tidak valid/ganda, lantai tidak cocok, nama ruang ganda, ruang tanpa PJ\n- Impor aman diulang: data yang sudah ada tidak ditimpa, bed hanya dibuat untuk kamar baru, bangsal tetap wajib verifikasi fisik\n- **Unit/Instalasi**: pencarian, filter kelompok, kolom jumlah ruang, isian Kelompok/Instalasi, dan tombol impor dari register'],
  ['0.40.1', '2026-12-02', 'Scan KTP lebih akurat', '- **Area foto kamera sesuai bingkai panduan** yang terlihat di layar (sebelumnya bisa bergeser/terpotong pada sebagian kamera)\n- Pengolahan gambar baru: latar biru & motif KTP, silau, dan bayangan dinormalkan sebelum dibaca\n- Teks dibaca bertahap: baca awal → **perbesar & luruskan** area teks bila KTP miring/kecil → mode kontras → **baca ulang NIK khusus angka**; hasil terbaik digabungkan\n- Dua digit awal NIK dicocokkan dengan **nama provinsi** di kepala KTP, dan kode provinsi NIK kini diperiksa terhadap daftar resmi\n- Label yang salah baca (mis. "Tempat/Tgl Lahu", tanpa titik dua) tetap dikenali; nama setelah baris NIK terbaca walau label "Nama" kabur\n- Bila NIK hasil scan **tidak ditemukan**, sistem mencari pasien dengan **nama + tanggal lahir yang sama** di Loket Admisi dan IGD\n- Fokus otomatis kamera diaktifkan bila perangkat mendukung'],
  ['0.41.0', '2026-12-02', 'Admisi cerdas: proteksi klaim JKN, SEP/SKDP, gelang otomatis', '- **Dua lini layanan rawat jalan**: Spesialis (reguler) dan **Eksekutif** — keduanya melayani BPJS, KSO/penjamin lain, dan Umum. Poli eksekutif ditandai warna ungu di daftar\n- **Satu episode BPJS rawat jalan per hari**: pendaftaran BPJS kedua di hari yang sama (poli mana pun, termasuk eksekutif) **diblokir**, juga bila dua petugas mendaftarkan bersamaan. Sistem menawarkan **rujukan internal** dari poli asal — satu episode, tanpa SEP baru\n- **Panel Proteksi Klaim JKN & Readmisi** di form kunjungan (cek langsung saat isian berubah, ditegakkan lagi saat simpan): pasien sedang rawat inap, kunjungan IGD BPJS hari yang sama, **readmisi ≤30 hari**, kontrol pasca rawat inap tanpa surat kontrol, **kunjungan berulang poli sama ≤7 hari**, masa berlaku rujukan 90 hari, verifikasi kepesertaan, persetujuan selisih biaya poli eksekutif. Peringatan wajib dikonfirmasi (sebagian dengan alasan) dan tercatat untuk audit casemix\n- **SEP**: catat nomor SEP dari aplikasi V-Claim (format & keunikan dicek) atau terbitkan langsung bila bridging V-Claim dikonfigurasi; cetak lembar SEP\n- **Surat kontrol / SKDP & SPRI**: dibuat dari loket/IGD, langsung dicetak, dan otomatis diusulkan saat pasien datang kontrol\n- **Alih ke IGD**: pasien poli (mis. Umum di poli eksekutif) yang perlu MRS dialihkan ke IGD — episode poli ditutup dengan penjamin asal, registrasi IGD tertaut dibuat dengan penjamin baru (mis. BPJS), triase IGD, gelang dicetak otomatis\n- **Cetak gelang otomatis ke printer sesuai jenis kelamin**: laki-laki → printer gelang **biru**, perempuan → printer gelang **pink** (anak opsional). Atur di **Perangkat cetak**; printer dideteksi lewat QZ Tray dan dipetakan otomatis dari namanya\n- Penjamin **KSO** ditambahkan; penjamin kini berkelompok (Umum, JKN, KSO, Asuransi)'],
  ['0.41.1', '2026-12-02', 'Tampilan baru Audit Login', '- **Ringkasan periode** (24 jam / 7 hari / 30 hari / semua): jumlah peristiwa, berhasil, gagal, diblokir, akun & alamat IP — klik kartu untuk menyaring\n- Panel **Perlu perhatian**: akun dan alamat IP dengan kegagalan terbanyak; klik untuk melihat jejaknya (membantu mengenali percobaan tebak password)\n- **Linimasa per hari** dengan ikon & warna status, nama pengguna, metode, keterangan, IP, dan perangkat (mis. Chrome · Windows)\n- Pencarian akun/nama/IP/kode, filter status & kategori peristiwa, serta halaman bertahap; nyaman di ponsel dan mode gelap'],
  ['0.41.2', '2026-12-02', 'Tampilan baru Master User', '- **Kartu ringkasan** akun: total (dan yang login 7 hari terakhir), aktif, belum aktivasi, terkunci, nonaktif — klik untuk menyaring\n- Daftar pengguna lebih ringkas: foto dengan **titik status**, username & NIP, tanda **email/HP terverifikasi** dan jumlah perangkat biometrik\n- Golongan berwarna konsisten, unit penempatan sebagai label, status & "wajib ganti password", serta **login terakhir** relatif (mis. 3 hari lalu)\n- Filter status dengan jumlah, filter golongan, dan **urutan** (nama, login terbaru, terbaru dibuat); tombol aksi berupa ikon (Ubah, Hak akses, Aksi lain)\n- Tata letak kartu di ponsel dan mendukung mode gelap'],
  ['0.41.3', '2026-12-02', 'Perbaikan dialog aksi Master User', '- Dialog **Aksi lain** pada Master User kini hanya menampilkan satu tombol Tutup'],
  ['0.41.4', '2026-12-02', 'Unggah foto profil diperbaiki + opsi baru', '- Perbaikan: foto dari galeri/Drive di ponsel yang tidak membawa tipe file kini tetap bisa diunggah; orientasi foto kamera otomatis benar\n- Opsi baru: **Galeri / berkas**, **Kamera** (ponsel: kamera depan; komputer: webcam dengan bingkai wajah), **seret-lepas** gambar ke kotak foto, dan **tempel** (Ctrl+V)\n- Pesan jelas bila format tidak didukung (mis. HEIC) dan keterangan bahwa foto tersimpan saat menekan Simpan'],
  ['0.42.0', '2026-12-03', 'Tampilan baru Manajemen Menu & Hak Akses Menu', '- **Manajemen Menu**: kartu ringkasan (halaman, aktif, rencana, tersembunyi), pencarian label/kode/path, filter status, pohon menu per section yang bisa **dilipat/dibuka**, progres halaman aktif per section, dan **pemilih ikon** bergambar dengan pratinjau\n- **Hak Akses per Golongan**: daftar golongan di samping, ringkasan jumlah menu baca/tulis, sakelar **Tidak / Baca / Tulis** per menu dan "Semua" per domain, filter Diberi akses/Tanpa akses/Diubah, penanda baris yang diubah\n- **Hak Akses per User**: cari & pilih user dari daftar berfoto, sakelar **Ikuti / Izinkan / Tolak**, isian masa berlaku & alasan muncul hanya saat override dipakai (alasan wajib ditandai)\n- Bar **perubahan belum disimpan** yang selalu terlihat (Batalkan / Simpan) dan konfirmasi sebelum pindah golongan/user\n- Perbaikan: pencarian user di Hak Akses kini juga menemukan user tanpa NIP\n- Tata letak ponsel & mode gelap'],
  ['0.42.1', '2026-12-03', 'Tampilan baru Golongan / Role', '- Kartu ringkasan: jumlah golongan, total user (login 7 hari), golongan **belum ada hak menu**, dan golongan tanpa user — klik untuk menyaring\n- Golongan tampil sebagai **kartu berwarna**: kode, deskripsi, jumlah user & yang belum aktivasi, **bar hak menu** baca/tulis dari total halaman, serta peran SIMRS\n- Pencarian (nama, kode, peran SIMRS), filter, dan urutan (nama, user terbanyak, hak menu terbanyak)\n- Tombol **Lihat user** membuka Master User yang langsung tersaring ke golongan tersebut; tombol **Beri/Atur hak akses**\n- Form golongan dengan pratinjau, saran kode standar, dan info jumlah hak saat menyalin dari golongan lain; tombol hapus nonaktif selama golongan masih punya user'],
  ['0.42.2', '2026-12-03', 'Perbaikan cetak bukti pendaftaran', '- Perbaikan: cetak/Simpan PDF bukti pendaftaran, gelang, SEP, dan SKDP tidak lagi **kosong**\n- Hasil cetak kini **1 halaman** juga saat dicetak dari ponsel (tinggi layar tidak lagi ikut terbawa ke kertas)\n- Banner aplikasi & notifikasi tidak ikut tercetak; warna gelang (biru/pink) ikut tercetak'],
  ['0.42.3', '2026-12-03', 'Ikon aplikasi baru: maskot dokter udang', '- Ikon aplikasi (layar utama, taskbar, tab browser, notifikasi) kini memakai **maskot dokter udang** dengan latar hijau gradasi senada halaman login\n- Judul halaman login disingkat menjadi **RME**\n- Bila ikon lama masih tampil di layar utama/taskbar, hapus lalu pasang ulang aplikasi (beberapa perangkat menyimpan ikon lama)'],
  ['0.42.4', '2026-12-03', 'Penyederhanaan loket & header', '- Loket Admisi: ubin **Cari RM / NIK / IHS** dihapus — kolom pencarian pasien selalu tersedia di bawah Scan KTP/Biometrik\n- Loket Admisi & Loket IGD: ikon kaca pembesar di kolom pencarian pasien dihapus agar lebih ringkas\n- Header: nama pengguna di kiri atas dihapus; **golongan user** (mis. Administrator Sistem) kini tampil di kanan dekat tombol Keluar\n- Teks keterangan pada pilihan IGD yang aktif kini lebih jelas terbaca'],
  ['0.42.5', '2026-12-03', 'Tim & DPJP lebih mudah', '- Penyimpanan penugasan DPJP/konsulen/PPA kini berhasil — **alasan penugasan tidak wajib** diisi\n- Tampilan baru: kartu DPJP Utama di atas, daftar anggota tim dengan foto & label peran\n- Penugasan dibuat bertahap: pilih peran (kartu berikon) → pilih nama dari daftar → keterangan opsional dengan pilihan cepat (mis. Jadwal jaga)\n- Mengakhiri penugasan juga tidak wajib mengisi alasan; histori tetap tersimpan'],
  ['0.43.0', '2026-12-03', 'EHR: Pengkajian & Alergi', '- Menu baru **Pengkajian** di EHR pasien: Pengkajian Umum, Risiko Jatuh Dewasa (Morse), Risiko Jatuh Anak (Humpty Dumpty), Nyeri (NRS/Wong-Baker), GCS, dan Skrining Gizi (MST)\n- Form yang disarankan menyesuaikan usia pasien; skor & kategori risiko dihitung otomatis\n- Bisa **simpan draft** dulu lalu dilengkapi; setelah final, perubahan dilakukan lewat **Koreksi** dengan alasan (versi lama tetap tersimpan)\n- **Alergi pasien** dicatat sekali dan berlaku di semua kunjungan; tampil di header pasien, Snapshot Klinis, dan di atas form Resep\n- Penanda **Risiko jatuh tinggi** muncul di header pasien\n- Ambang skor mengikuti instrumen baku — mohon diverifikasi Komite Medik/Keperawatan'],
  ['0.44.0', '2026-12-03', 'Notifikasi & data real-time', '- Notifikasi, pesan chat, worklist, EHR, order penunjang, farmasi, antrean, dan bed kini **diperbarui seketika** (±1–2 detik) tanpa menunggu muat ulang\n- Perubahan oleh petugas lain (TTV, CPPT, hasil penunjang, resep, tim perawatan) langsung tampil di EHR yang sedang dibuka\n- **Notifikasi push** ke ponsel/komputer tetap masuk walau aplikasi sedang ditutup (aktifkan izin notifikasi lewat menu lonceng)\n- Isi notifikasi push tidak dikirim lewat server pihak ketiga — perangkat mengambilnya langsung dari server RS\n- Saat keluar (logout), notifikasi push untuk perangkat tersebut otomatis dihentikan'],
  ['0.44.1', '2026-12-03', 'Penempatan unit sesuai Pilih Layanan', '- Unit kerja di Master User yang namanya sama dengan bangsal/poli/IGD (mis. MAWAR KUNING, TULIP lt. 3, ANAK, K) kini otomatis tampil di **Pilih Layanan**\n- Kode unit umum (Rawat Inap, Rawat Jalan, ICU, dll.) yang membuka semua bangsal/poli hanya dipakai bila user belum punya penempatan spesifik\n- Form Master User menampilkan pratinjau **Tampil di Pilih Layanan** agar admin langsung melihat hasil penempatan\n- Unit layanan worklist kini berlabel **Worklist ·** agar tidak tertukar dengan unit kerja'],
  ['0.45.0', '2026-12-03', 'Tampilan Worklist Pasien lebih ringkas', '- Tombol worklist kini berupa **ikon**: cari, filter, refresh, siapkan offline, cetak list, ekspor, denah bed, ganti unit, dan Break Glass (arahkan kursor/tekan lama untuk melihat namanya)\n- Kolom cari & filter muncul saat ikonnya ditekan; titik oranye menandakan filter sedang aktif\n- Identitas pasien lebih lengkap: ikon sesuai jenis kelamin, nama, No. RM, jenis kelamin, **usia (tahun, bulan, hari)**, dan No. KTP/NIK (tersamar demi privasi)\n- Panel pasien: tab **Ringkasan · Kolaborasi · Riwayat** dengan tombol **RME** ramping sejajar untuk membuka EHR\n- Tab "Tim & DPJP" berganti nama menjadi **Kolaborasi**'],
];

// [slug, kind, category, title, menu, since, updated, body]
export const ARTICLES = [
  // ===== PANDUAN =====
  ['masuk-ke-rme', 'GUIDE', 'Akun & Login', 'Masuk ke RME', null, '0.1.0', '0.5.0', `## Masuk dengan password
1. Buka halaman login RME.
2. Isi **Username atau NIP**.
3. Isi **Password**. Ketuk ikon mata untuk melihat password yang diketik.
4. Tekan **MASUK**.

## Login pertama dengan password default
Setelah akun diaktivasi admin, masuk dengan password default rumah sakit. Anda langsung diarahkan ke **Keamanan Saya** untuk membuat password baru. Password default hanya berlaku 7 hari.

## Bila login gagal
- Pesan untuk username yang salah dan password yang salah sengaja dibuat sama (kode \`AUTH-001\`).
- Setelah 5 kali gagal, login dibatasi sementara (\`AUTH-002\`). Tunggu sesuai waktu yang tertera atau gunakan **Lupa password?**.
- Peserta PPDS yang tidak memiliki rotasi aktif akan melihat \`AUTH-004\`. Hubungi koordinator PPDS.`],
  ['login-biometrik', 'GUIDE', 'Akun & Login', 'Login dengan sidik jari atau wajah (passkey)', null, '0.3.0', '0.3.0', `RME memakai **passkey (WebAuthn)**. Sidik jari, Face ID, atau Windows Hello diperiksa oleh perangkat Anda. Server tidak pernah menerima atau menyimpan data biometrik.

## Mendaftarkan perangkat
1. Masuk dengan password.
2. Buka **Akun › Keamanan Saya**.
3. Pada **Perangkat biometrik**, tekan **Daftarkan perangkat ini** dan beri nama, misalnya "Laptop Poli Dalam".
4. Ikuti permintaan sidik jari/wajah dari perangkat.

## Masuk
Di halaman login, tekan ikon **sidik jari** atau **wajah**. Username boleh dikosongkan bila perangkat sudah terdaftar.

## Catatan
- Daftarkan hanya perangkat pribadi atau perangkat kerja yang diizinkan, bukan komputer bersama.
- Mencabut perangkat memerlukan konfirmasi password.`],
  ['lupa-password', 'GUIDE', 'Akun & Login', 'Lupa password', null, '0.3.0', '0.5.0', `1. Di halaman login, tekan **Lupa password?**.
2. Isi username atau NIP, lalu **LANJUTKAN**.
3. Pilih **Email terdaftar** (atau nomor HP bila tersedia).
4. Masukkan **kode 6 digit** yang dikirim. Kode berlaku 5 menit, maksimal 5 kali percobaan.
5. Buat password baru sesuai kebijakan (min. 10 karakter, huruf besar & kecil, angka, simbol).

Setelah berhasil, semua sesi lama otomatis diakhiri. Bila email tidak dapat diakses, hubungi **Helpdesk IT** lewat menu **Chat**.`],
  ['keamanan-saya', 'GUIDE', 'Akun & Login', 'Keamanan Saya: password, perangkat, dan kontak', 'account.security', '0.3.0', '0.5.0', `Menu **Akun › Keamanan Saya** berisi:
- **Perangkat biometrik**: daftar passkey, waktu terakhir dipakai, dan tombol cabut.
- **Kanal pemulihan**: email/nomor HP yang dipakai untuk lupa password.
- **Ganti password**: wajib memenuhi kebijakan dan tidak boleh sama dengan 5 password terakhir. Sesi di perangkat lain diakhiri setelah password diganti.

Sesi otomatis berakhir setelah 30 menit tanpa aktivitas.`],
  ['kelola-pengguna', 'GUIDE', 'Manajemen User', 'Menambah dan mengaktivasi pengguna', 'master.iam.users', '0.1.0', '0.5.0', `1. Buka **Master › Manajemen User › Pengguna**, tekan **Tambah User**.
2. Isi username, nama, NIP, golongan, **email** (dipakai untuk lupa password), dan unit kerja.
3. Setelah disimpan, jendela **Aktivasi** muncul. Tekan **Aktivasi**: user dapat login dengan password default dan wajib menggantinya.

## Aksi lain
- **Reset ke password default**: untuk user yang lupa password dan tidak dapat memakai email.
- **Pemulihan via tautan/kode (Helpdesk)**: user membuat password sendiri; akun ber-hak admin perlu persetujuan petugas kedua.
- **Buka pembatasan login**, **Cabut semua perangkat biometrik**.

Semua aksi tercatat di **Audit Login**.`],
  ['hak-akses-menu', 'GUIDE', 'Manajemen User', 'Mengatur hak akses menu (RBAC + ABAC)', 'master.iam.access', '0.4.0', '0.4.0', `Hak setiap menu terdiri dari **Read** (melihat) dan **Write** (mengubah). Write selalu menyertakan Read.

## Per golongan
**Hak Akses Menu › Per Golongan**: pilih golongan, centang Read/Write per menu, lalu **Simpan perubahan**. Tombol **— / R / RW** pada baris domain mengatur semua sub-menu sekaligus.

## Per user (pengecualian)
**Per User**: pilih user, lalu atur **Izinkan/Tolak** baca atau tulis untuk menu tertentu. Bisa diberi tanggal berakhir, dan alasan wajib diisi.

## Kebijakan ABAC
Di **Kebijakan ABAC**, aturan dapat **membatasi** hak berdasarkan jenis akun, unit, metode login, jam, hari, atau IP. Gunakan **Simulator akses** sebelum mengaktifkan kebijakan.

Golongan Administrator Sistem selalu memiliki akses penuh.`],
  ['menu-dinamis', 'GUIDE', 'Manajemen User', 'Menambah menu atau fitur baru', 'master.iam.menus', '0.4.0', '0.4.0', `Di **Manajemen Menu**:
1. Tekan **Sub** pada domain induk, atau **Domain Master baru**.
2. Isi segmen kode, label, ikon, dan status:
   - **Rencana**: muncul sebagai halaman "dalam pengembangan".
   - **Aktif**: memakai path halaman yang sudah ada.
3. Atur haknya di **Hak Akses Menu**. Menu baru otomatis muncul di sana.`],
  ['akses-ppds', 'GUIDE', 'PPDS', 'Mengelola akses peserta PPDS', 'master.iam.ppds', '0.3.0', '0.5.0', `1. **Registrasi Peserta**: data sesuai daftar resmi institusi pendidikan.
2. Buka **Kelola** dan tambahkan **rotasi**: unit, supervisor (dokter), dan periode.
3. Ubah status menjadi **Aktif**, lalu **Aktivasi** akun.

PPDS hanya dapat login bila status Aktif **dan** ada rotasi yang berlaku hari ini. Menangguhkan atau mencabut status langsung mengakhiri sesi. Akun DPJP tidak boleh dipinjamkan.`],
  ['cts-pencarian', 'GUIDE', 'Clinical Terminology', 'Mencari dan membaca terminologi', 'master.cts.search', '0.6.0', '0.6.0', `**Terminologi › Pencarian**: ketik kode (mis. \`E11.9\`), istilah (mis. *pneumonia*), atau sinonim. Filter per sistem dan status.

Tekan baris hasil untuk membuka **detail konsep**:
- rantai induk (hierarki) dan turunan,
- sinonim dan atribut (LOINC menampilkan 6 sumbu),
- mapping ke sistem lain.

Setiap sistem juga punya halaman penjelajah pohon, misalnya **ICD-10 (Diagnosis)**.`],
  ['cts-import', 'GUIDE', 'Clinical Terminology', 'Memuat rilis terminologi', 'master.cts.search.imports', '0.6.0', '0.6.0', `## Sumber resmi siap muat
UCUM (NLM) dan ICD-10 WHO 2019 dimuat dengan tombol **Muat / perbarui**. Checksum diverifikasi otomatis.

## Berkas berlisensi
Pilih sistem, format, dan versi, lalu pilih berkas:
- **SNOMED CT RF2**: muat Description dahulu, lalu Relationship.
- **LOINC**: berkas \`Loinc.csv\`.
- **ICD-9-CM prosedur**: berkas CMS \`CMS32_DESC_LONG_SG.txt\`.
- **KFA/KPTL/ATC**: CSV dengan kolom \`code,display\` (opsional \`parent_code,status,synonyms\`).

Pastikan RS memiliki lisensi sah untuk berkas tersebut.`],
  ['cts-mapping', 'GUIDE', 'Clinical Terminology', 'Mapping antar-standar dan ValueSet', 'master.cts.mapping', '0.6.0', '0.6.0', `## Mapping Workbench
1. **Mapping baru**: pilih konsep sumber, jenis relasi, konsep target, dan tujuan.
2. **Ajukan review**.
3. Petugas lain **Setujui** atau **Tolak**. Pembuat tidak dapat menyetujui mapping sendiri.

Hanya mapping **APPROVED** yang dipakai oleh API dan FHIR \`$translate\`.

## ValueSet
Kumpulan kode untuk konteks tertentu, misalnya "turunan E10-E14". ValueSet berstatus *active* dapat dipakai modul lain lewat \`/fhir/ValueSet/$expand?url=…\`.`],
  ['chat-helpdesk', 'GUIDE', 'Bantuan', 'Chat dan Tanya Helpdesk IT', null, '0.7.0', '0.10.3', `Klik ikon **Chat** (balon percakapan) di pojok kanan atas.
- **Percakapan baru**: cari nama rekan kerja untuk mengirim pesan langsung.
- **Tanya Helpdesk IT**: tulis judul dan pertanyaan. Sistem menyarankan artikel Panduan/FAQ yang relevan sebelum dikirim. Petugas Helpdesk akan membalas di percakapan yang sama.

**Jangan mengirim data identitas pasien** atau password melalui chat.`],

  ['diagnosa-klinis', 'GUIDE', 'Terminologi Klinis', 'Grouping ICD-10 ke Diagnosa Klinis', 'master.cts.icd10.clinical_dx', '0.8.0', '0.9.0', `## Menambah diagnosa klinis
1. Buka **Master › Clinical Terminology › Diagnosa Klinis**, klik **Tambah Diagnosa Klinis**.
2. **Kode Diagnosa Klinis** terisi otomatis (mis. DK-000001) dan boleh diubah.
3. Isi **Nama Diagnosa Klinis** dan **Deskripsi**.
4. Pada **Pilih Kode ICD-10**, ketik kode atau nama penyakit lalu pilih — bisa lebih dari satu kode.
   - ☆ menjadikan kode sebagai **kode utama**.
   - **+turunan** menyertakan seluruh turunan kode (mis. E11 → E11.0–E11.9).
   - × menghapus kode dari pilihan.
5. Centang **Kategori Diagnosa (Flagging)**: *Diagnosa Kronis* dan/atau *Diagnosa Penyakit Khusus*.
6. Di **Informasi Tambahan**, pilih **Kelompok Penyakit** (terisi otomatis dari bab ICD-10 kode pertama) dan atur **Status**.
7. Klik **Simpan**.

Jika kode sudah tercakup di diagnosa klinis lain, muncul peringatan (tidak melarang).

## Mengubah dan mengelola
- Klik nama atau ikon pensil untuk membuka panel ubah.
- Klik × pada chip kode di tabel untuk melepas kode ICD-10 langsung.
- Menu ⋮: buka kode utama di ICD-10, aktifkan/nonaktifkan.
- Tanda **⁺** pada chip kode berarti seluruh turunannya ikut dikelompokkan.

## Kategori otomatis dari ICD-10
Kode ICD-10 juga bisa ditandai kategori di **ICD-10 (Diagnosis)** › detail kode › **Kategori diagnosa**. Diagnosa klinis yang memuat kode tersebut otomatis ikut berkategori sama (ditampilkan *otomatis dari ICD-10 …*). Dari detail kode ICD-10 juga tersedia **Inisialisasi sebagai diagnosa klinis**.

> Penetapan kode/diagnosa yang termasuk kronis atau penyakit khusus mengikuti keputusan Komite Medik dan Unit Rekam Medis.`],
  ['pendaftaran-loket', 'GUIDE', 'Pendaftaran Pasien', 'Mendaftarkan pasien di Loket Admisi', 'svc.pendaftaran.loket', '0.10.0', '0.10.1', `## Pasien lama
1. Buka **Pendaftaran Pasien › Loket Admisi**.
2. Ketik **NIK**, **No. RM** (mis. RM-000123), **No. IHS**, **No. BPJS**, atau **nama** lalu **Cari**.
   - NIK/No. RM/IHS/BPJS → pasien pasti.
   - Nama → hanya **kandidat**; cocokkan tanggal lahir & data pembeda sebelum memilih. Sistem tidak pernah menggabungkan pasien otomatis.
3. Klik **Pilih**, periksa data, lalu isi **Kunjungan**: jenis, poliklinik, penjamin (BPJS wajib no. rujukan untuk rawat jalan), tanggal.
4. Centang **Identitas telah diverifikasi** bila sudah dicocokkan dengan dokumen asli.
5. Klik **Simpan & Cetak Bukti** — bukti berisi nomor antrean dan QR nomor registrasi.

## Pasien baru
Dari hasil pencarian klik **Daftarkan sebagai pasien baru**. Isi NIK (tanggal lahir & jenis kelamin terisi dari struktur NIK), nama sesuai KTP, dan data lain. **No. RM dibuat otomatis.**
- NIK yang sudah terdaftar ditolak → gunakan pasien yang ada.
- Bila ada pasien dengan nama & tanggal lahir mirip, sistem meminta konfirmasi.
- Data yang tidak sesuai NIK (tanggal lahir/jenis kelamin) perlu konfirmasi petugas.

## Setelah disimpan
- Nomor IHS dicari ke MPI SATUSEHAT **di latar belakang**; pendaftaran tidak menunggu.
- Pendaftaran dapat **dibatalkan** dengan alasan (tidak dihapus) dari tabel *Riwayat pendaftaran hari ini*.

## Scan KTP (kamera)
1. Pilih **Scan KTP** → **Buka Kamera & Scan KTP** (izinkan akses kamera bila diminta browser).
2. Letakkan KTP di permukaan datar, cahaya cukup tanpa pantulan, isi bingkai penuh, lalu **Ambil Foto**. Tanpa kamera: **Unggah foto KTP**.
3. Periksa setiap isian. Skor kuning = keyakinan OCR rendah. NIK dicek terhadap tanggal lahir & jenis kelamin.
4. Centang **sudah saya cocokkan dengan KTP asli** → **Gunakan data ini**. Bila NIK sudah terdaftar, pasien lama ditampilkan; bila belum, form pasien baru terisi otomatis.

Foto diproses di perangkat dan tidak disimpan. Biometrik akan aktif setelah perangkat, SDK, DPIA, dan consent tersedia.`],
  ['pendaftaran-igd', 'GUIDE', 'Pendaftaran Pasien', 'Loket IGD: pendaftaran cepat dan identitas sementara', 'svc.pendaftaran.igd', '0.10.0', '0.11.2', `Triase dan tindakan **tidak boleh tertunda** oleh administrasi.

## Identitas diketahui
Pilih **Identitas Diketahui**, cari pasien, **Pilih**, tentukan asal kedatangan, lalu **Buat Kunjungan IGD** dan **Cetak Gelang**.

## Pasien tidak dikenal
1. Pilih **Pasien Tidak Dikenal**.
2. Isi perkiraan jenis kelamin & usia, **alasan identitas sementara** (wajib), dan ciri-ciri.
3. **Buat Kunjungan IGD** → sistem membuat nomor unik **TMP-YYYYMMDD-NNN**; cetak gelang dengan nomor tersebut.

Jangan pernah memakai identitas orang lain. Setelah identitas diketahui, lakukan rekonsiliasi di **Master › Master Data Integration › Rekonsiliasi & Merge Pasien**.

Status SATUSEHAT tampil *Menunggu* dan tidak menghambat pelayanan.

## Daftar kunjungan & triase
- **Triase awal (ESI 1–5)** dapat dipilih saat membuat kunjungan, atau diisi/diubah dari daftar dengan mengetuk label triase pada kartu pasien (tercatat di audit).
- Kotak ringkasan di atas daftar menampilkan jumlah pasien per level triase; ketuk untuk menyaring. Pilih **Prioritas triase** untuk mengurutkan dari ESI 1.
- Menu ⋮ pada kartu: cetak gelang, ubah triase, batalkan kunjungan.`],
  ['pendaftaran-mpi', 'GUIDE', 'Master Data Integration', 'MPI, Rekonsiliasi & Merge, dan Konektor SATUSEHAT', 'master.mdi.mpi', '0.10.0', '0.10.2', `Menu berada di **Master › Master Data Integration**.

## MPI (Identitas Pasien)
Satu identitas pasien lokal untuk seluruh kanal. Cari pasien lalu **Detail** untuk melihat identifier, riwayat kunjungan (termasuk dari data yang telah digabung), dan riwayat penggabungan.
- NIK & No. BPJS **disamarkan**. Tombol **Tampilkan** meminta keperluan dan **dicatat di audit**.
- **Nomor IHS tidak dapat diubah manual** — hanya dari respons MPI SATUSEHAT.

## Rekonsiliasi & Merge Pasien
Halaman ini menampilkan **identitas sementara IGD yang belum direkonsiliasi**.
1. Klik **Rekonsiliasi** pada pasien TMP-…, atau **Merge rekam medis** untuk rekam medis ganda.
2. Pilih **survivor** (rekam medis yang dipertahankan) dan periksa **pratinjau dampak**. Bila NIK/IHS/BPJS kedua pasien berbeda, merge ditolak.
3. Pilih alasan, tulis uraian & dasar verifikasi, lalu **Gabungkan**.

Merge **tidak menghapus** histori: data yang digabung berstatus *merged*, kunjungannya tampil di riwayat survivor.

## Konektor SATUSEHAT / FHIR
Memantau antrean integrasi (outbox): Menunggu, Diproses, Terkirim, Coba ulang, Gagal, Perlu rekonsiliasi. **Proses sekarang** mengirim job bila kredensial SATUSEHAT sudah dikonfigurasi; **Antre ulang** untuk job gagal.

## Antrean (di menu Kiosk)
Buka **Pendaftaran Pasien › Kiosk** lalu tab **Antrean** (tampil bila memiliki hak Antrean): **Panggil → Layani → Selesai**, atau **Lewati / Kembalikan**. Diperbarui otomatis tiap 15 detik.`],
  ['nursing-master', 'GUIDE', 'Asuhan Keperawatan', 'Master Keperawatan & Clinical Mapping', 'master.nursing.terms', '0.11.0', '0.11.0', `Menu berada di **Master › Asuhan Keperawatan**.

## Menyiapkan repository (sekali)
1. **Versi & Sumber › Sumber**: catat buku/pedoman resmi, edisi, dan **catatan izin penggunaan**.
2. **Versi & Sumber › Versi**: buat versi SDKI, SLKI, SIKI yang menjadi acuan resmi RS, lalu **Aktifkan** (satu versi aktif per terminologi; versi lama tetap tersimpan).
3. **Klasifikasi**: cocokkan kategori & subkategori dengan edisi resmi, lalu tandai **terverifikasi**.

## Menyusun entri
- **Tambah Diagnosis/Luaran/Intervensi** atau **Impor** (CSV, unduh template). Semua masuk sebagai **Draft**.
- Diagnosis: penyebab, gejala & tanda mayor/minor (subjektif/objektif), faktor risiko (untuk jenis risiko), kondisi klinis terkait.
- Luaran: ekspektasi, indikator dengan deskripsi skala. Intervensi: aktivitas observasi, terapeutik, edukasi, kolaborasi.
- Klik **Ajukan review** bila lengkap; sistem memeriksa kelengkapan sesuai jenis.

## Clinical Mapping
Pilih diagnosis, lalu **Tambah** luaran SLKI / intervensi SIKI. Isi prioritas, **alasan klinis**, dan sumber/rujukan, lalu ajukan review. Mapping hanya dapat diterbitkan bila diagnosis dan luaran/intervensinya sudah terbit. Mapping adalah rekomendasi — perawat tetap memutuskan sesuai pengkajian.

## Review & persetujuan
- **Reviewer klinis**: memberi catatan atau **Kembalikan** ke penyusun dengan catatan revisi.
- **Komite Keperawatan (approver)**: **Setujui** — tidak dapat menyetujui konten yang disusunnya sendiri.
- **Penerbit**: **Terbitkan** atau **Nonaktifkan** (dengan alasan).

## Mengubah entri terbit
Entri terbit tidak diubah langsung. Klik **Buat revisi** → ubah draft → ajukan → setujui → terbitkan. Saat revisi terbit, versi lama otomatis **Tidak berlaku** dan perubahannya terlihat di bagian *Perubahan dari revisi sebelumnya*. Entri yang pernah terbit tidak dapat dihapus.

> Isi SDKI, SLKI, SIKI tidak disertakan aplikasi; impor dari sumber resmi yang sah dan berizin.`],
  // ===== FAQ =====
  ['faq-username-nip', 'FAQ', 'Akun & Login', 'Apakah bisa login memakai NIP?', null, '0.3.0', '0.3.0', 'Bisa. Kolom **Username / NIP** menerima username maupun NIP yang terdaftar.'],
  ['faq-auth-002', 'FAQ', 'Akun & Login', 'Muncul kode AUTH-002 "Login dibatasi sementara", apa yang harus dilakukan?', null, '0.3.0', '0.3.0', 'Terjadi setelah 5 kali percobaan gagal. Tunggu sesuai menit yang tertera (5, 15, 30, lalu 60 menit), gunakan **Lupa password?**, atau minta admin membuka pembatasan di menu Pengguna.'],
  ['faq-password-default', 'FAQ', 'Akun & Login', 'Password default tidak bisa dipakai (AUTH-007)?', null, '0.5.0', '0.5.0', 'Password default berlaku 7 hari sejak aktivasi. Minta admin menekan **Reset ke password default**, lalu segera login dan ganti password.'],
  ['faq-kebijakan-password', 'FAQ', 'Akun & Login', 'Apa syarat password baru?', null, '0.3.0', '0.3.0', 'Minimal 10 karakter, ada huruf besar, huruf kecil, angka, dan simbol. Password tidak boleh memuat username dan tidak boleh sama dengan 5 password terakhir.'],
  ['faq-email-otp', 'FAQ', 'Akun & Login', 'Kode lupa password tidak masuk ke email?', null, '0.5.0', '0.5.0', 'Periksa folder Spam. Pastikan email di data pegawai benar; bila berbeda, minta admin memperbaikinya. Bila tetap tidak masuk, hubungi **Helpdesk IT** lewat Chat.'],
  ['faq-biometrik-data', 'FAQ', 'Akun & Login', 'Apakah sidik jari/wajah saya disimpan di server?', null, '0.3.0', '0.3.0', 'Tidak. Verifikasi dilakukan perangkat Anda (passkey/WebAuthn). Server hanya menyimpan kunci publik dan nama perangkat.'],
  ['faq-biometrik-gagal', 'FAQ', 'Akun & Login', 'Login sidik jari gagal (AUTH-011)?', null, '0.3.0', '0.3.0', 'Perangkat belum terdaftar, sudah dicabut, atau Anda memakai domain yang berbeda. Masuk dengan password, lalu daftarkan ulang perangkat di **Keamanan Saya**.'],
  ['faq-sesi-berakhir', 'FAQ', 'Akun & Login', 'Kenapa saya tiba-tiba keluar (AUTH-005)?', null, '0.3.0', '0.3.0', 'Sesi ditutup otomatis setelah 30 menit tanpa aktivitas, atau karena password diganti/akun dinonaktifkan. Silakan masuk kembali.'],
  ['faq-mode-baca', 'FAQ', 'Hak akses', 'Kenapa ada label "Mode baca saja"?', null, '0.4.0', '0.4.0', 'Anda hanya memiliki hak **Read** pada menu tersebut. Untuk mengubah data, minta administrator memberi hak **Write** di Hak Akses Menu.'],
  ['faq-menu-tidak-ada', 'FAQ', 'Hak akses', 'Menu yang saya butuhkan tidak muncul?', null, '0.4.0', '0.4.0', 'Menu hanya tampil bila Anda memiliki hak baca. Ajukan permintaan akses ke administrator atau lewat **Tanya Helpdesk IT**.'],
  ['faq-ppds-akun-dpjp', 'FAQ', 'PPDS', 'Bolehkah PPDS memakai akun DPJP?', null, '0.3.0', '0.3.0', 'Tidak. Setiap PPDS wajib memakai akun pribadi. Dokumentasi PPDS tercatat atas nama PPDS dan berstatus draft hingga direview supervisor.'],
  ['faq-icd10-edisi', 'FAQ', 'Clinical Terminology', 'ICD-10 yang tersedia edisi berapa?', 'master.cts.icd10', '0.6.0', '0.6.0', 'Saat ini edisi **WHO 2019**. Untuk koding klaim, ikuti edisi nasional yang ditetapkan Kemenkes; tim Rekam Medis dapat memuat edisi nasional melalui **Terminologi › Import & Rilis**.'],
  ['faq-snomed-kosong', 'FAQ', 'Clinical Terminology', 'Kenapa SNOMED CT dan LOINC masih kosong?', 'master.cts.search', '0.6.0', '0.6.0', 'Keduanya memerlukan lisensi/akun resmi. Setelah RS memperoleh berkas rilis, Terminology Administrator memuatnya lewat **Terminologi › Import & Rilis**.'],
  ['faq-chat-pasien', 'FAQ', 'Bantuan', 'Bolehkah mengirim data pasien lewat Chat?', null, '0.7.0', '0.7.0', 'Tidak. Chat untuk koordinasi kerja dan bantuan teknis. Jangan mengirim identitas pasien, hasil pemeriksaan, atau password.'],
  ['faq-kategori-dx-klinis', 'FAQ', 'Terminologi Klinis', 'Kenapa kategori Kronis tercentang tetapi tidak bisa dihapus?', 'master.cts.icd10.clinical_dx', '0.8.0', '0.9.0', 'Kategori itu berasal **otomatis dari kode ICD-10** anggotanya (keterangan *otomatis dari ICD-10 …*). Untuk menghapusnya, lepaskan kode tersebut dari kelompok atau hapus tandanya di detail kode ICD-10. Kategori yang Anda centang sendiri di panel dapat dihapus kapan saja.'],
  ['faq-kiosk-pasien-baru', 'FAQ', 'Pendaftaran Pasien', 'Pasien baru dari kiosk berstatus "Menunggu verifikasi loket" — apa yang harus dilakukan?', 'svc.pendaftaran.loket', '0.10.0', '0.10.0', 'Cari pasien di Loket Admisi, cocokkan dengan KTP asli, lalu ubah data bila perlu dan centang **Identitas diverifikasi dengan dokumen asli**. Pendaftaran berikutnya untuk pasien tersebut akan berstatus terverifikasi.'],
  ['faq-ihs-menunggu', 'FAQ', 'Pendaftaran Pasien', 'Kenapa Nomor IHS pasien masih "Menunggu"?', 'svc.pendaftaran.loket', '0.10.0', '0.10.2', 'Nomor IHS hanya diperoleh dari MPI SATUSEHAT melalui antrean integrasi. Status *Menunggu* berarti job belum diproses (mis. kredensial SATUSEHAT belum dikonfigurasi). Pelayanan tetap berjalan; pantau di **Master › Master Data Integration › Konektor SATUSEHAT / FHIR**.'],
  ['bed-management', 'GUIDE', 'Bed Management', 'Room & Ward Management: Command Center, Denah & Permintaan Bed', 'svc.bed.dashboard', '0.12.0', '0.12.1', `Menu berada di **Pelayanan › Bed Management**.

### 1. Siapkan data lokasi (sekali)
Buka **Master Data Integration › Lokasi & Ruangan**. Tambahkan **Gedung → Lantai → Bangsal → Kamar → Bed**. Gunakan **Generator** untuk membuat banyak kamar & bed sekaligus. Kode dibuat otomatis (GD-01, RI-01/ICU-01, kamar 201, bed A) dan boleh diganti. Setiap tingkat dapat diubah lewat tombol **Ubah** / ikon pensil; klik kartu bed untuk mengubah bed. Setiap bangsal harus **diverifikasi fisik** oleh IPSRS & Kepala Ruang sebelum digunakan.

### 2. Command Center
Ringkasan langsung (diperbarui otomatis): **Bed siap**, **Terisi** (+BOR operasional), **Reservasi**, **Tidak operasional** (cleaning, maintenance, ditutup). Klik bangsal untuk membuka denahnya. Antrean IGD diurutkan menurut triase ESI; tombol **Ajukan bed** membuka permintaan untuk pasien tersebut.

### 3. Denah Bed
Pilih bangsal, lalu klik kartu bed:
- **Tersedia** – tempatkan pasien IGD (khusus bed zona IGD)
- **Terisi** – Pasien keluar (bed otomatis masuk **Cleaning**) atau Transfer
- **Cleaning** – petugas housekeeping menandai selesai → bed tersedia
- **Maintenance / Ditutup** – dibuka & ditutup oleh IPSRS; setelah selesai bed masuk Cleaning dulu

### 4. Permintaan Bed & Clinical Matching
1. **Validasi klinis** – pilih encounter, tujuan unit, prioritas klinis, DPJP, kebutuhan alat & isolasi, hak kelas/penjamin.
2. **Matching** – sistem hanya menampilkan bed yang lolos kriteria keselamatan, diurutkan menurut skor beserta alasannya.
3. **Reservasi** – berlaku 30 menit. Memilih bed selain rekomendasi teratas **wajib** diberi alasan (tercatat di audit).
4. **Konfirmasi bangsal** – perawat bangsal menyatakan siap menerima (reservasi diperpanjang 60 menit).
5. **Alokasi** – pasien resmi menempati bed; bed IGD sebelumnya masuk Cleaning.

> Jika dua petugas mereservasi bed yang sama bersamaan, hanya satu yang berhasil; yang lain mendapat pesan konflik dan dapat memilih bed lain.

### Transfer
Transfer diajukan dari bed asal; bed asal **tetap terisi** sampai bangsal tujuan menerima.`],
  ['patient-worklist', 'GUIDE', 'Rekam Medis', 'Patient Worklist: Pilih Layanan, Worklist, DPJP & Break Glass', 'svc.rekam_medis.worklist', '0.13.0', '0.16.1', `Menu berada di **Pelayanan › Rekam Medis**.

### 1. Pilih Layanan
Kartu unit dikelompokkan menjadi **IGD**, **Rawat Jalan** (per poli), dan **Rawat Inap** (per bangsal). Yang tampil hanya unit sesuai **Penempatan unit** akun Anda di Manajemen User › Pengguna. Angka pada kartu memakai definisi yang sama dengan worklist (lihat "Definisi angka ringkasan"). Klik kartu untuk membuka worklist unit tersebut.

### 2. Worklist
- **IGD**: diurutkan menurut ESI tertinggi lalu waktu datang. Garis merah di kiri = melewati target waktu tunggu awal per level ESI (ESI 2: 10 mnt, ESI 3: 30 mnt, ESI 4: 60 mnt, ESI 5: 120 mnt — perlu disahkan IGD).
- **Rawat Jalan**: kunjungan hari ini menurut nomor antrean; status Menunggu → Dipanggil → Diperiksa → Selesai / Rujuk / Tidak hadir.
- **Rawat Inap**: pasien dengan bed aktif di bangsal; kamar & bed terlihat tanpa membuka detail; kapasitas, terisi, kosong & BOR di kanan atas.
Klik kartu angka untuk memfilter. **Cetak List** dan **Ekspor** (CSV) tercatat di audit.

### 3. Detail pasien
Klik baris pasien untuk membuka panel: **Ringkasan** (status kunjungan, penjamin, DPJP/tim, lokasi/bed, catatan terkini, tombol ubah status), **Tim & DPJP** (tambah/akhiri penugasan dengan alasan; mengganti DPJP utama otomatis mengakhiri DPJP lama), dan **Riwayat** (bed, penugasan, kunjungan lain). Setiap pembukaan data pasien dicatat.

### 4. Emergency Break Glass
Hanya untuk kebutuhan darurat di luar unit/tim Anda. Cari pasien → pilih episode → pilih alasan & jelaskan → durasi 15/30/60 menit → konfirmasi kata sandi. Selama sesi aktif muncul pita merah; sesi dapat diakhiri lebih awal. Semua sesi masuk **Review Akses Darurat** dan ditinjau oleh Rekam Medis/Komite (pemilik sesi tidak dapat mereview sesinya sendiri).

### 5. Penempatan unit
Administrator mengatur unit setiap pengguna di **Manajemen User › Pengguna › Ubah › Penempatan unit** (daftar Unit Tersedia / Unit Terpakai). Poli, bangsal, dan IGD yang dipilih menjadi unit worklist; unit yang dilepas tetap tercatat sebagai histori.`],
  ['pasang-aplikasi-pwa', 'FAQ', 'Umum', 'Bagaimana memasang RME di HP (Android/iPhone) dan mengaktifkan notifikasi pembaruan?', null, '0.14.0', '0.14.0', `**Android (Chrome/Edge):** buka RME, ketuk **Pasang** pada kartu di bawah layar (atau menu ⋮ › **Instal aplikasi**). Ikon RME Notopuro muncul di layar utama.

**iPhone/iPad (iOS 16.4+):** buka RME di **Safari**, ketuk **Bagikan** (kotak dengan panah ke atas) › **Tambahkan ke Layar Utama** › **Tambah**. Buka RME dari ikon tersebut.

**Notifikasi:** setelah aplikasi terpasang, ketuk **Aktifkan** pada kartu notifikasi, atau buka ikon lonceng › **Aktifkan notifikasi di perangkat ini**. Di iPhone, notifikasi hanya tersedia bila RME dibuka dari ikon layar utama.

**Saat ada pembaruan:** muncul banner **Pembaruan tersedia** dengan ringkasan perubahan. Simpan pekerjaan yang sedang diisi, lalu ketuk **Perbarui sekarang**. Setelah dimuat ulang, layar **Apa yang baru** menjelaskan semua perubahan sejak terakhir Anda membuka aplikasi.

**Keamanan:** data pasien tidak disimpan di perangkat; tanpa koneksi hanya halaman offline yang tampil. Tetap kunci layar HP dan keluar (Keluar) setelah selesai pada perangkat bersama.`],
  ['cts-builder', 'GUIDE', 'Asuhan Keperawatan', 'CTS Builder: menyusun Template Asuhan Keperawatan', 'master.nursing.cts', '0.15.0', '0.15.0', `Menu berada di **Master › Asuhan Keperawatan › CTS Builder (Template Asuhan)**.

### Apa itu template asuhan
Template berisi **satu diagnosis SDKI** beserta **luaran SLKI (indikator)** dan **intervensi SIKI (aktivitas)** bawaan untuk konteks unit tertentu (Umum, IGD, Rawat Inap, ICU/HCU, Maternitas, Perinatologi, Anak, Bedah, Rawat Jalan, Jiwa). Template adalah **titik awal** — perawat tetap memilih dan menyesuaikan untuk tiap pasien.

### Membuat template
1. Klik **Template baru**, cari diagnosis SDKI yang sudah **Terbit**.
2. Sistem menampilkan luaran & intervensi dari **mapping terbit**. Mapping **Utama** otomatis tercentang.
3. Centang luaran/intervensi yang dipakai, lalu pilih indikator dan aktivitas bawaannya. Tandai **Terpilih bawaan** bila ingin langsung terpilih saat dipakai.
4. Pilih konteks unit, simpan sebagai **draft**, lalu **Ajukan review**.

### Tata kelola
Alur sama dengan master: Draft → Review klinis → Disetujui (Komite) → Terbit. Penyusun tidak dapat menyetujui templatenya sendiri. Template hanya dapat diterbitkan bila diagnosis dan seluruh mapping-nya terbit. Bila master berubah (luaran/intervensi tidak lagi terbit, indikator/aktivitas berubah), template diberi tanda peringatan — buat **revisi** untuk meninjau ulang.

### Template awal
85 template awal (konteks Umum) dibangkitkan dari mapping utama master askep RS dan dapat direvisi atau dinonaktifkan oleh Komite.`],
];
