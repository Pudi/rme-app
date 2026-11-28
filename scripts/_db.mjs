// Koneksi DB untuk skrip CLI (migrasi/seed). node-postgres juga bekerja dengan Neon.
import pg from 'pg';
import crypto from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';

// Muat .env.local / .env bila ada (skrip ini berjalan di luar Next.js)
for (const f of ['.env.local', '.env']) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2] !== '' && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

export function pool() {
  if (!process.env.DATABASE_URL) return null;
  return new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
}

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
