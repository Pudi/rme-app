const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const webauthn = require('@simplewebauthn/server');
const { db, MODULES, hashPassword, verifyPassword, getBootstrapPassword } = require('./db');

const PORT = process.env.PORT || 3000;
const MAX_FAILED = 5;              // gagal berturut-turut sebelum akun dikunci
const LOCK_MINUTES = 15;
const SESSION_HOURS = 8;
const FACE_THRESHOLD = 0.45;       // jarak Euclidean maks. (makin kecil makin ketat)
const RP_NAME = 'RME - Rekam Medis Elektronik';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '200kb' }));

// ---------- util ----------
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const b64u = buf => Buffer.from(buf).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);
const clientIp = req => req.ip || '';
function rpInfo(req) {
  const origin = process.env.ORIGIN || `${req.protocol}://${req.get('host')}`;
  const rpID = process.env.RP_ID || new URL(origin).hostname;
  return { origin, rpID };
}
function parseCookies(req) {
  const o = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return o;
}
const userView = u => {
  const g = db.prepare('SELECT * FROM groups WHERE id=?').get(u.group_id);
  return {
    id: u.id, username: u.username, nama: u.nama, nip: u.nip, email: u.email, phone: u.phone,
    group_id: u.group_id, group_kode: g?.kode, group_nama: g?.nama,
    permissions: g ? JSON.parse(g.permissions) : [],
    active: !!u.active, must_change: !!u.must_change,
    locked: u.locked_until > now(), locked_until: u.locked_until,
    has_face: !!u.face_descriptor,
    fingerprints: db.prepare('SELECT COUNT(*) c FROM credentials WHERE user_id=?').get(u.id).c,
    last_login: u.last_login, created_at: u.created_at,
  };
};

// ---------- notifikasi & log ----------
function notify(userId, level, title, message) {
  db.prepare('INSERT INTO notifications (user_id,level,title,message) VALUES (?,?,?,?)').run(userId, level, title, message);
}
function logLogin(req, { userId = null, username, method, success, reason = '' }) {
  db.prepare('INSERT INTO login_log (user_id,username,method,success,reason,ip,ua) VALUES (?,?,?,?,?,?,?)')
    .run(userId, username || '', method, success ? 1 : 0, reason, clientIp(req), (req.get('user-agent') || '').slice(0, 200));
}
// Dipanggil setiap login gagal. Mengembalikan pesan untuk ditampilkan ke pengguna.
function registerFailure(req, user, username, method, reason) {
  logLogin(req, { userId: user?.id, username, method, success: false, reason });
  const ip = clientIp(req);
  if (!user) {
    notify(null, 'warning', 'Login gagal: pengguna tidak dikenal', `Username "${username}" dicoba via ${method} dari IP ${ip}.`);
    return { message: 'Username atau kredensial salah.' };
  }
  const count = user.failed_count + 1;
  if (count >= MAX_FAILED) {
    const until = now() + LOCK_MINUTES * 60;
    db.prepare('UPDATE users SET failed_count=0, locked_until=? WHERE id=?').run(until, user.id);
    notify(user.id, 'danger', 'Akun Anda dikunci sementara', `${MAX_FAILED} kali percobaan login gagal (terakhir via ${method}, IP ${ip}). Akun dikunci ${LOCK_MINUTES} menit.`);
    notify(null, 'danger', `Akun dikunci: ${user.username}`, `${MAX_FAILED} kali gagal login via ${method}, IP ${ip}. Dapat dibuka manual di Master User.`);
    return { message: `Terlalu banyak percobaan gagal. Akun dikunci ${LOCK_MINUTES} menit.`, locked: true };
  }
  db.prepare('UPDATE users SET failed_count=? WHERE id=?').run(count, user.id);
  notify(user.id, 'warning', 'Percobaan login gagal pada akun Anda', `Via ${method} dari IP ${ip}. Alasan: ${reason}. Jika bukan Anda, segera hubungi admin.`);
  if (count >= 3) notify(null, 'warning', `Login gagal berulang: ${user.username}`, `${count}x gagal via ${method} dari IP ${ip}.`);
  return { message: `${reason}. Sisa percobaan: ${MAX_FAILED - count}.`, remaining: MAX_FAILED - count };
}
// Rate limit sederhana per IP untuk endpoint login
const hits = new Map();
function rateLimit(req, res, next) {
  const k = clientIp(req), t = Date.now();
  const arr = (hits.get(k) || []).filter(x => t - x < 60_000);
  arr.push(t); hits.set(k, arr);
  if (arr.length > 30) return res.status(429).json({ error: 'Terlalu banyak permintaan. Coba lagi sebentar.' });
  next();
}

// ---------- sesi ----------
function startSession(res, user, method) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash,user_id,method,expires) VALUES (?,?,?,?)').run(sha(token), user.id, method, now() + SESSION_HOURS * 3600);
  db.prepare("UPDATE users SET failed_count=0, locked_until=0, last_login=datetime('now') WHERE id=?").run(user.id);
  res.setHeader('Set-Cookie', `rme_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_HOURS * 3600}${process.env.COOKIE_SECURE === '1' ? '; Secure' : ''}`);
}
function auth(req, res, next) {
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(now());
  const token = parseCookies(req).rme_session;
  const s = token && db.prepare('SELECT * FROM sessions WHERE token_hash=?').get(sha(token));
  const u = s && db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(s.user_id);
  if (!u) return res.status(401).json({ error: 'Belum login' });
  req.user = u; req.tokenHash = s.token_hash; req.method_login = s.method;
  next();
}
const need = perm => (req, res, next) => {
  const g = db.prepare('SELECT permissions FROM groups WHERE id=?').get(req.user.group_id);
  if (!JSON.parse(g.permissions).includes(perm)) return res.status(403).json({ error: 'Tidak memiliki hak akses' });
  next();
};

// Cek akun sebelum verifikasi kredensial (nonaktif / terkunci)
function checkAccount(req, res, user, username, method) {
  if (user && !user.active) {
    registerFailure(req, user, username, method, 'Akun nonaktif');
    res.status(403).json({ error: 'Akun nonaktif. Hubungi administrator.', notify: true });
    return false;
  }
  if (user && user.locked_until > now()) {
    const min = Math.ceil((user.locked_until - now()) / 60);
    logLogin(req, { userId: user.id, username, method, success: false, reason: 'Akun terkunci' });
    res.status(423).json({ error: `Akun terkunci. Coba lagi dalam ${min} menit atau hubungi admin.`, notify: true });
    return false;
  }
  return true;
}
const fail = (res, f) => res.status(401).json({ error: f.message, remaining: f.remaining, locked: f.locked, notify: true });

// ---------- LOGIN: password ----------
app.post('/api/auth/login', rateLimit, (req, res) => {
  const { username = '', password = '' } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE username=?').get(String(username).trim());
  if (!checkAccount(req, res, user, username, 'password')) return;
  // selalu hitung hash agar waktu respon seragam
  const ok = user ? verifyPassword(String(password), user.password_hash) : (verifyPassword('x', hashPassword('dummy')), false);
  if (!ok) return fail(res, registerFailure(req, user, username, 'password', 'Password salah'));
  startSession(res, user, 'password');
  logLogin(req, { userId: user.id, username: user.username, method: 'password', success: true });
  res.json({ ok: true, user: userView(user) });
});

// ---------- LOGIN: sidik jari / biometrik perangkat (WebAuthn) ----------
const challenges = new Map(); // cid -> {challenge, userId, exp}
function putChallenge(data) {
  const cid = crypto.randomBytes(16).toString('base64url');
  challenges.set(cid, { ...data, exp: Date.now() + 5 * 60_000 });
  for (const [k, v] of challenges) if (v.exp < Date.now()) challenges.delete(k);
  return cid;
}
function takeChallenge(cid) {
  const c = challenges.get(cid); challenges.delete(cid);
  return c && c.exp > Date.now() ? c : null;
}

app.post('/api/auth/webauthn/options', rateLimit, async (req, res) => {
  const { rpID } = rpInfo(req);
  const username = String(req.body?.username || '').trim();
  let allow, userId = null;
  if (username) {
    const user = db.prepare('SELECT * FROM users WHERE username=?').get(username);
    if (!checkAccount(req, res, user, username, 'sidik jari')) return;
    const creds = user ? db.prepare('SELECT * FROM credentials WHERE user_id=?').all(user.id) : [];
    if (!creds.length) {
      return fail(res, registerFailure(req, user, username, 'sidik jari', 'Sidik jari belum terdaftar untuk akun ini'));
    }
    userId = user.id;
    allow = creds.map(c => ({ id: c.cred_id, transports: JSON.parse(c.transports || '[]') }));
  }
  const options = await webauthn.generateAuthenticationOptions({ rpID, allowCredentials: allow, userVerification: 'required' });
  res.json({ options, cid: putChallenge({ challenge: options.challenge, userId, username }) });
});

app.post('/api/auth/webauthn/verify', rateLimit, async (req, res) => {
  const { cid, response } = req.body || {};
  const ch = takeChallenge(cid);
  if (!ch || !response?.id) return res.status(400).json({ error: 'Sesi verifikasi kedaluwarsa, ulangi.' });
  const cred = db.prepare('SELECT * FROM credentials WHERE cred_id=?').get(response.id);
  const user = cred && db.prepare('SELECT * FROM users WHERE id=?').get(cred.user_id);
  const uname = user?.username || ch.username || '(tidak diketahui)';
  if (ch.userId && (!user || user.id !== ch.userId)) {
    const target = db.prepare('SELECT * FROM users WHERE id=?').get(ch.userId);
    return fail(res, registerFailure(req, target, uname, 'sidik jari', 'Sidik jari bukan milik akun ini'));
  }
  if (!user) return fail(res, registerFailure(req, null, uname, 'sidik jari', 'Kredensial tidak dikenal'));
  if (!checkAccount(req, res, user, uname, 'sidik jari')) return;
  try {
    const { origin, rpID } = rpInfo(req);
    const v = await webauthn.verifyAuthenticationResponse({
      response, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID,
      requireUserVerification: true,
      credential: { id: cred.cred_id, publicKey: Buffer.from(cred.public_key, 'base64url'), counter: cred.counter, transports: JSON.parse(cred.transports || '[]') },
    });
    if (!v.verified) throw new Error('tidak valid');
    db.prepare('UPDATE credentials SET counter=? WHERE id=?').run(v.authenticationInfo.newCounter, cred.id);
  } catch (e) {
    return fail(res, registerFailure(req, user, uname, 'sidik jari', 'Verifikasi sidik jari gagal'));
  }
  startSession(res, user, 'sidik jari');
  logLogin(req, { userId: user.id, username: user.username, method: 'sidik jari', success: true });
  res.json({ ok: true, user: userView(user) });
});

// ---------- LOGIN: wajah (kamera) ----------
function faceDistance(a, b) {
  let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}
const validDescriptor = d => Array.isArray(d) && d.length === 128 && d.every(x => typeof x === 'number' && isFinite(x));

app.post('/api/auth/face', rateLimit, (req, res) => {
  const { username = '', descriptor } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE username=?').get(String(username).trim());
  if (!checkAccount(req, res, user, username, 'wajah')) return;
  if (!validDescriptor(descriptor)) return res.status(400).json({ error: 'Data wajah tidak valid.' });
  if (!user || !user.face_descriptor) {
    return fail(res, registerFailure(req, user, username, 'wajah', 'Wajah belum terdaftar untuk akun ini'));
  }
  const dist = faceDistance(descriptor, JSON.parse(user.face_descriptor));
  if (dist > FACE_THRESHOLD) return fail(res, registerFailure(req, user, username, 'wajah', 'Wajah tidak cocok'));
  startSession(res, user, 'wajah');
  logLogin(req, { userId: user.id, username: user.username, method: 'wajah', success: true });
  res.json({ ok: true, user: userView(user) });
});

app.post('/api/auth/logout', (req, res) => {
  const t = parseCookies(req).rme_session;
  if (t) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(t));
  res.setHeader('Set-Cookie', 'rme_session=; Max-Age=0; Path=/');
  res.json({ ok: true });
});

// ---------- profil sendiri ----------
app.get('/api/me', auth, (req, res) => res.json({ user: userView(req.user), modules: MODULES }));

app.post('/api/me/password', auth, (req, res) => {
  const { current = '', next = '' } = req.body || {};
  if (!verifyPassword(String(current), req.user.password_hash)) return res.status(400).json({ error: 'Password saat ini salah.' });
  if (String(next).length < 8) return res.status(400).json({ error: 'Password baru minimal 8 karakter.' });
  db.prepare('UPDATE users SET password_hash=?, must_change=0 WHERE id=?').run(hashPassword(String(next)), req.user.id);
  res.json({ ok: true });
});

app.post('/api/me/face', auth, (req, res) => {
  const { descriptor } = req.body || {};
  if (!validDescriptor(descriptor)) return res.status(400).json({ error: 'Data wajah tidak valid.' });
  db.prepare('UPDATE users SET face_descriptor=? WHERE id=?').run(JSON.stringify(descriptor), req.user.id);
  res.json({ ok: true });
});
app.delete('/api/me/face', auth, (req, res) => {
  db.prepare('UPDATE users SET face_descriptor=NULL WHERE id=?').run(req.user.id);
  res.json({ ok: true });
});

app.get('/api/me/credentials', auth, (req, res) => {
  res.json(db.prepare('SELECT id,label,created_at FROM credentials WHERE user_id=?').all(req.user.id));
});
app.delete('/api/me/credentials/:id', auth, (req, res) => {
  db.prepare('DELETE FROM credentials WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});
app.post('/api/me/webauthn/register-options', auth, async (req, res) => {
  const { rpID } = rpInfo(req);
  const existing = db.prepare('SELECT cred_id, transports FROM credentials WHERE user_id=?').all(req.user.id);
  const options = await webauthn.generateRegistrationOptions({
    rpName: RP_NAME, rpID, userName: req.user.username, userDisplayName: req.user.nama,
    userID: new TextEncoder().encode(String(req.user.id)),
    attestationType: 'none',
    excludeCredentials: existing.map(c => ({ id: c.cred_id, transports: JSON.parse(c.transports || '[]') })),
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
  });
  res.json({ options, cid: putChallenge({ challenge: options.challenge, userId: req.user.id }) });
});
app.post('/api/me/webauthn/register-verify', auth, async (req, res) => {
  const { cid, response, label } = req.body || {};
  const ch = takeChallenge(cid);
  if (!ch || ch.userId !== req.user.id) return res.status(400).json({ error: 'Sesi pendaftaran kedaluwarsa, ulangi.' });
  try {
    const { origin, rpID } = rpInfo(req);
    const v = await webauthn.verifyRegistrationResponse({
      response, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    });
    if (!v.verified) throw new Error('tidak valid');
    const c = v.registrationInfo.credential;
    db.prepare('INSERT INTO credentials (user_id,cred_id,public_key,counter,transports,label) VALUES (?,?,?,?,?,?)')
      .run(req.user.id, c.id, b64u(c.publicKey), c.counter, JSON.stringify(c.transports || response.response?.transports || []),
        String(label || 'Sidik jari / biometrik perangkat').slice(0, 60));
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: 'Pendaftaran sidik jari gagal: ' + e.message });
  }
});

// ---------- notifikasi ----------
app.get('/api/notifications', auth, (req, res) => {
  const g = JSON.parse(db.prepare('SELECT permissions FROM groups WHERE id=?').get(req.user.group_id).permissions);
  const isAdmin = g.includes('master_user');
  const rows = db.prepare(`SELECT * FROM notifications WHERE user_id=? ${isAdmin ? 'OR user_id IS NULL' : ''} ORDER BY id DESC LIMIT 50`).all(req.user.id);
  res.json({ items: rows, unread: rows.filter(r => !r.is_read).length });
});
app.post('/api/notifications/read', auth, (req, res) => {
  const g = JSON.parse(db.prepare('SELECT permissions FROM groups WHERE id=?').get(req.user.group_id).permissions);
  db.prepare(`UPDATE notifications SET is_read=1 WHERE user_id=? ${g.includes('master_user') ? 'OR user_id IS NULL' : ''}`).run(req.user.id);
  res.json({ ok: true });
});

// ---------- MASTER: golongan user ----------
const admin = [auth, need('master_user')];
const validPerms = p => Array.isArray(p) ? p.filter(x => MODULES.some(m => m[0] === x)) : [];

app.get('/api/groups', ...admin, (req, res) => {
  const rows = db.prepare(`SELECT g.*, (SELECT COUNT(*) FROM users u WHERE u.group_id=g.id) AS jumlah_user FROM groups g ORDER BY g.id`).all();
  res.json(rows.map(r => ({ ...r, permissions: JSON.parse(r.permissions), is_system: !!r.is_system })));
});
app.post('/api/groups', ...admin, (req, res) => {
  const { kode = '', nama = '', deskripsi = '', permissions } = req.body || {};
  if (!kode.trim() || !nama.trim()) return res.status(400).json({ error: 'Kode dan nama golongan wajib diisi.' });
  try {
    const r = db.prepare('INSERT INTO groups (kode,nama,deskripsi,permissions) VALUES (?,?,?,?)')
      .run(kode.trim().toUpperCase(), nama.trim(), deskripsi, JSON.stringify(validPerms(permissions)));
    res.json({ ok: true, id: Number(r.lastInsertRowid) });
  } catch { res.status(400).json({ error: 'Kode golongan sudah dipakai.' }); }
});
app.put('/api/groups/:id', ...admin, (req, res) => {
  const g = db.prepare('SELECT * FROM groups WHERE id=?').get(req.params.id);
  if (!g) return res.status(404).json({ error: 'Golongan tidak ditemukan.' });
  const { nama = g.nama, deskripsi = g.deskripsi, permissions } = req.body || {};
  // Golongan sistem (ADMIN) selalu memegang seluruh hak akses
  const perms = g.is_system ? MODULES.map(m => m[0]) : validPerms(permissions ?? JSON.parse(g.permissions));
  db.prepare('UPDATE groups SET nama=?, deskripsi=?, permissions=? WHERE id=?').run(nama, deskripsi, JSON.stringify(perms), g.id);
  res.json({ ok: true });
});
app.delete('/api/groups/:id', ...admin, (req, res) => {
  const g = db.prepare('SELECT * FROM groups WHERE id=?').get(req.params.id);
  if (!g) return res.status(404).json({ error: 'Golongan tidak ditemukan.' });
  if (g.is_system) return res.status(400).json({ error: 'Golongan sistem tidak dapat dihapus.' });
  if (db.prepare('SELECT COUNT(*) c FROM users WHERE group_id=?').get(g.id).c)
    return res.status(400).json({ error: 'Masih ada user di golongan ini. Pindahkan dulu.' });
  db.prepare('DELETE FROM groups WHERE id=?').run(g.id);
  res.json({ ok: true });
});

// ---------- MASTER: user ----------
function activeAdminsExcluding(id) {
  return db.prepare(`SELECT COUNT(*) c FROM users u JOIN groups g ON g.id=u.group_id
    WHERE u.active=1 AND u.id<>? AND g.permissions LIKE '%"master_user"%'`).get(id).c;
}
app.get('/api/users', ...admin, (req, res) => {
  const { q = '', group_id } = req.query;
  let rows = db.prepare('SELECT * FROM users ORDER BY nama').all();
  if (group_id) rows = rows.filter(r => String(r.group_id) === String(group_id));
  if (q) rows = rows.filter(r => `${r.username} ${r.nama} ${r.nip}`.toLowerCase().includes(String(q).toLowerCase()));
  res.json(rows.map(userView));
});
app.post('/api/users', ...admin, (req, res) => {
  const { username = '', nama = '', nip = '', email = '', phone = '', group_id, password = '' } = req.body || {};
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) return res.status(400).json({ error: 'Username 3-30 karakter (huruf, angka, . _ -).' });
  if (!nama.trim()) return res.status(400).json({ error: 'Nama wajib diisi.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password awal minimal 8 karakter.' });
  if (!db.prepare('SELECT 1 FROM groups WHERE id=?').get(group_id)) return res.status(400).json({ error: 'Golongan tidak valid.' });
  try {
    const r = db.prepare('INSERT INTO users (username,nama,nip,email,phone,group_id,password_hash,must_change) VALUES (?,?,?,?,?,?,?,1)')
      .run(username, nama.trim(), nip, email, phone, group_id, hashPassword(password));
    res.json({ ok: true, id: Number(r.lastInsertRowid) });
  } catch { res.status(400).json({ error: 'Username sudah dipakai.' }); }
});
app.put('/api/users/:id', ...admin, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'User tidak ditemukan.' });
  const b = req.body || {};
  const next = {
    nama: b.nama ?? u.nama, nip: b.nip ?? u.nip, email: b.email ?? u.email, phone: b.phone ?? u.phone,
    group_id: b.group_id ?? u.group_id, active: b.active === undefined ? u.active : (b.active ? 1 : 0),
  };
  if (!db.prepare('SELECT 1 FROM groups WHERE id=?').get(next.group_id)) return res.status(400).json({ error: 'Golongan tidak valid.' });
  const newGroup = db.prepare('SELECT permissions FROM groups WHERE id=?').get(next.group_id);
  const staysAdmin = next.active && JSON.parse(newGroup.permissions).includes('master_user');
  if (!staysAdmin && activeAdminsExcluding(u.id) === 0) return res.status(400).json({ error: 'Harus tersisa minimal satu admin aktif.' });
  db.prepare('UPDATE users SET nama=?,nip=?,email=?,phone=?,group_id=?,active=? WHERE id=?')
    .run(next.nama, next.nip, next.email, next.phone, next.group_id, next.active, u.id);
  if (!next.active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
  res.json({ ok: true });
});
app.post('/api/users/:id/reset-password', ...admin, (req, res) => {
  const pw = String(req.body?.password || '');
  if (pw.length < 8) return res.status(400).json({ error: 'Password minimal 8 karakter.' });
  db.prepare('UPDATE users SET password_hash=?, must_change=1, failed_count=0, locked_until=0 WHERE id=?').run(hashPassword(pw), req.params.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.params.id);
  res.json({ ok: true });
});
app.post('/api/users/:id/unlock', ...admin, (req, res) => {
  db.prepare('UPDATE users SET failed_count=0, locked_until=0 WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});
app.post('/api/users/:id/reset-biometric', ...admin, (req, res) => {
  db.prepare('UPDATE users SET face_descriptor=NULL WHERE id=?').run(req.params.id);
  db.prepare('DELETE FROM credentials WHERE user_id=?').run(req.params.id);
  res.json({ ok: true });
});
app.delete('/api/users/:id', ...admin, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'User tidak ditemukan.' });
  if (u.id === req.user.id) return res.status(400).json({ error: 'Tidak dapat menghapus akun sendiri.' });
  if (activeAdminsExcluding(u.id) === 0) return res.status(400).json({ error: 'Harus tersisa minimal satu admin aktif.' });
  db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  res.json({ ok: true });
});
app.get('/api/login-log', ...admin, (req, res) => {
  const only = req.query.failed === '1' ? 'WHERE success=0' : '';
  res.json(db.prepare(`SELECT * FROM login_log ${only} ORDER BY id DESC LIMIT 200`).all());
});

// ---------- static ----------
const nm = p => path.join(__dirname, 'node_modules', p);
app.use('/vendor/face-api.js', (req, res) => res.sendFile(nm('@vladmandic/face-api/dist/face-api.js')));
app.use('/models', express.static(nm('@vladmandic/face-api/model')));
app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
  console.log(`\nRME berjalan di http://localhost:${PORT}`);
  const pw = getBootstrapPassword();
  if (pw) console.log(`\n=== AKUN ADMIN AWAL (hanya tampil sekali) ===\n  username: admin\n  password: ${pw}\n  (wajib diganti saat login pertama)\n`);
});
