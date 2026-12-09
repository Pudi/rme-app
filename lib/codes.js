// Kode & pesan notifikasi autentikasi (dipakai server dan UI).
// Sesuai blueprint: pesan "username tidak ditemukan" dan "password salah" dibuat SAMA (AUTH-001).
export const AUTH = {
  OK: { code: 'AUTH-000', type: 'success', title: 'Login berhasil', message: 'Anda akan diarahkan ke halaman utama RME.' },
  INVALID: { code: 'AUTH-001', type: 'error', title: 'Login gagal', message: 'Username/NIP atau password tidak sesuai.' },
  LIMITED: { code: 'AUTH-002', type: 'warning', title: 'Login dibatasi sementara', message: 'Terlalu banyak percobaan gagal. Coba lagi dalam {menit} menit atau gunakan menu Lupa Password.' },
  INACTIVE: { code: 'AUTH-003', type: 'error', title: 'Akun tidak aktif', message: 'Akun Anda dinonaktifkan. Hubungi Helpdesk IT.' },
  PPDS_INACTIVE: { code: 'AUTH-004', type: 'warning', title: 'Penugasan PPDS tidak aktif', message: '{detail} Hubungi koordinator PPDS.' },
  SESSION_REPLACED: { code: 'AUTH-008', type: 'warning', title: 'Akun dipakai di perangkat lain', message: 'Sesi di perangkat ini diakhiri karena akun Anda baru saja masuk di perangkat lain (kebijakan 1 akun 1 perangkat). Jika bukan Anda, segera ganti password atau hubungi Helpdesk IT.' },
  SESSION_IDLE: { code: 'AUTH-005', type: 'warning', title: 'Sesi berakhir', message: 'Sesi ditutup otomatis karena tidak ada aktivitas. Silakan masuk kembali.' },
  DEFAULT_EXPIRED: { code: 'AUTH-007', type: 'warning', title: 'Password default kedaluwarsa', message: 'Password default sudah lewat masa berlaku. Minta administrator melakukan aktivasi ulang.' },
  NOT_ACTIVATED: { code: 'AUTH-006', type: 'warning', title: 'Akun belum diaktivasi', message: 'Akun belum memiliki password. Gunakan kode/tautan aktivasi dari Helpdesk IT.' },
  RATE: { code: 'AUTH-009', type: 'warning', title: 'Terlalu banyak permintaan', message: 'Coba lagi dalam satu menit.' },
  BIO_CANCELLED: { code: 'AUTH-010', type: 'warning', title: 'Verifikasi dibatalkan', message: 'Autentikasi biometrik dibatalkan atau waktu habis.' },
  BIO_FAILED: { code: 'AUTH-011', type: 'error', title: 'Login biometrik gagal', message: 'Autentikator tidak dikenali. Gunakan password, lalu daftarkan perangkat di menu Keamanan Saya.' },
  BIO_UNSUPPORTED: { code: 'AUTH-012', type: 'warning', title: 'Biometrik tidak tersedia', message: 'Perangkat/browser ini tidak mendukung passkey. Gunakan login password.' },
  MUST_CHANGE: { code: 'AUTH-013', type: 'warning', title: 'Password wajib diganti', message: 'Masuk lewat aplikasi web dan ganti password terlebih dahulu sebelum memakai API.' },
  TOKEN_INVALID: { code: 'AUTH-014', type: 'error', title: 'Token tidak valid', message: 'Token tidak valid, kedaluwarsa, atau sesinya telah diakhiri. Silakan login ulang.' },
  SERVER: { code: 'AUTH-500', type: 'error', title: 'Terjadi kendala', message: 'Layanan autentikasi sedang bermasalah. Coba beberapa saat lagi.' },
};

// Kebijakan password (sementara, menunggu kebijakan resmi rumah sakit)
export const PASSWORD_POLICY = [
  ['len', 'Minimal 10 karakter', p => p.length >= 10],
  ['upper', 'Huruf besar', p => /[A-Z]/.test(p)],
  ['lower', 'Huruf kecil', p => /[a-z]/.test(p)],
  ['digit', 'Angka', p => /\d/.test(p)],
  ['symbol', 'Simbol (mis. ! @ # .)', p => /[^A-Za-z0-9]/.test(p)],
];
export function passwordProblems(pw, username = '') {
  const issues = PASSWORD_POLICY.filter(([, , ok]) => !ok(pw)).map(([, label]) => label);
  if (username && pw.toLowerCase().includes(String(username).toLowerCase())) issues.push('Tidak boleh mengandung username');
  return issues;
}
