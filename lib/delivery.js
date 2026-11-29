import 'server-only';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

/* Pengiriman OTP / tautan pemulihan ke kanal terverifikasi.
   Penyedia dipilih lewat environment (keputusan penyedia masih terbuka di blueprint):
   - Email   : SMTP     -> SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM (mis. Gmail + App Password)
               Resend   -> RESEND_API_KEY, MAIL_FROM
   - SMS/WA  : Fonnte   -> FONNTE_TOKEN
   - Uji lokal: OTP_DEV_ECHO=1 menampilkan pesan di respons API. Diabaikan di Vercel/produksi. */

// Mode uji lokal: tidak pernah aktif di Vercel, karena akan memperlihatkan OTP di layar.
export const devEcho = () => process.env.OTP_DEV_ECHO === '1' && process.env.VERCEL !== '1';

const smtpConfigured = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

export function channelAvailable(channel) {
  if (devEcho()) return true;
  if (channel === 'email') return !!(smtpConfigured() || (process.env.RESEND_API_KEY && process.env.MAIL_FROM));
  if (channel === 'phone') return !!process.env.FONNTE_TOKEN;
  return false;
}

// Kirim pesan. Mengembalikan { ok, echo? } — echo hanya terisi pada mode uji lokal.
export async function sendMessage(channel, destination, subject, text) {
  if (devEcho()) return { ok: true, echo: text };
  try {
    if (channel === 'email' && smtpConfigured()) {
      const port = Number(process.env.SMTP_PORT || 465);
      const t = nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
      await t.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to: destination, subject, text });
      return { ok: true };
    }
    if (channel === 'email' && channelAvailable('email')) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: process.env.MAIL_FROM, to: [destination], subject, text }),
      });
      return { ok: r.ok };
    }
    if (channel === 'phone' && channelAvailable('phone')) {
      const r = await fetch('https://api.fonnte.com/send', {
        method: 'POST',
        headers: { Authorization: process.env.FONNTE_TOKEN, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ target: destination, message: `${subject}\n\n${text}` }),
      });
      return { ok: r.ok };
    }
  } catch (e) {
    console.error('[delivery]', channel, e.message); // jangan log isi pesan (berisi OTP)
  }
  return { ok: false };
}

/* ---------- masking kanal (tanpa membocorkan data) ---------- */
export function maskEmail(email) {
  const [u, d = ''] = String(email).split('@');
  return `${u.slice(0, 1)}${'*'.repeat(Math.max(2, u.length - 1))}@${d.replace(/^(.).*(\..*)$/, (m, a, b) => `${a}***${b}`)}`;
}
export function maskPhone(p) {
  const s = String(p).replace(/\D/g, '');
  return `${s.slice(0, 4)}****${s.slice(-3)}`;
}
// Hint palsu yang stabil untuk identitas yang tidak terdaftar, agar respons tidak membedakan akun ada/tidak.
export function decoyHints(identifier) {
  const h = crypto.createHmac('sha256', process.env.DECOY_SECRET || 'rme-decoy').update(String(identifier).toLowerCase()).digest();
  const letters = 'abcdefghijklmnoprstuwy';
  const domains = ['gmail.com', 'yahoo.co.id', 'rsudnotopuro.id'];
  return {
    email: maskEmail(`${letters[h[0] % letters.length]}xxxxxx@${domains[h[1] % domains.length]}`),
    phone: maskPhone(`0812${String(h.readUInt32BE(2)).padStart(8, '0').slice(0, 8)}`),
  };
}
export const normalizePhone = p => String(p || '').replace(/\D/g, '').replace(/^0/, '62');
