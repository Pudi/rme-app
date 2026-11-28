/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async headers() {
    // Model & library pengenal wajah (±7 MB) di-cache browser 30 hari agar di HP cukup diunduh sekali
    const longCache = { key: 'Cache-Control', value: 'public, max-age=2592000, stale-while-revalidate=86400' };
    return [
      { source: '/models/:path*', headers: [longCache] },
      { source: '/vendor/:path*', headers: [longCache] },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          // Kamera & WebAuthn hanya untuk halaman ini sendiri
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)' },
        ],
      },
    ];
  },
};

export default nextConfig;
