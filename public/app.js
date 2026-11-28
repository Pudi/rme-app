'use strict';
/* ====== util ====== */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const root = $('#root');
let ME = null, MODULES = [], notifTimer = null;

async function api(url, method = 'GET', body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.error || 'Terjadi kesalahan'); e.status = r.status; e.data = data; throw e; }
  return data;
}
function toast(title, msg = '', kind = 'ok', ms = 6000) {
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.setAttribute('role', 'alert');
  el.innerHTML = `<b>${esc(title)}</b>${esc(msg)}`;
  $('#toasts').append(el); setTimeout(() => el.remove(), ms);
}
/* Notifikasi login gagal: toast + getaran + bunyi + notifikasi browser */
function alertFailedLogin(message) {
  toast('Login gagal', message, 'danger', 9000);
  navigator.vibrate?.([200, 100, 200]);
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = 220; g.gain.value = 0.05;
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.25);
  } catch {}
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification('RME: Login gagal', { body: message });
  }
}
const fmtTime = s => s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString('id-ID') : '-';
const b64uToBuf = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), c => c.charCodeAt(0)).buffer;
const bufToB64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/* ====== WebAuthn (sidik jari / biometrik perangkat) ====== */
const webauthnSupported = () => !!window.PublicKeyCredential && window.isSecureContext;
async function webauthnRegister(label) {
  const { options, cid } = await api('/api/me/webauthn/register-options', 'POST');
  options.challenge = b64uToBuf(options.challenge);
  options.user.id = b64uToBuf(options.user.id);
  (options.excludeCredentials || []).forEach(c => c.id = b64uToBuf(c.id));
  const cred = await navigator.credentials.create({ publicKey: options });
  const r = cred.response;
  await api('/api/me/webauthn/register-verify', 'POST', {
    cid, label, response: {
      id: cred.id, rawId: bufToB64u(cred.rawId), type: cred.type,
      authenticatorAttachment: cred.authenticatorAttachment,
      clientExtensionResults: cred.getClientExtensionResults(),
      response: { clientDataJSON: bufToB64u(r.clientDataJSON), attestationObject: bufToB64u(r.attestationObject), transports: r.getTransports?.() || [] },
    },
  });
}
async function webauthnLogin(username) {
  const { options, cid } = await api('/api/auth/webauthn/options', 'POST', { username });
  options.challenge = b64uToBuf(options.challenge);
  (options.allowCredentials || []).forEach(c => c.id = b64uToBuf(c.id));
  const cred = await navigator.credentials.get({ publicKey: options });
  const r = cred.response;
  return api('/api/auth/webauthn/verify', 'POST', {
    cid, response: {
      id: cred.id, rawId: bufToB64u(cred.rawId), type: cred.type,
      authenticatorAttachment: cred.authenticatorAttachment,
      clientExtensionResults: cred.getClientExtensionResults(),
      response: {
        clientDataJSON: bufToB64u(r.clientDataJSON), authenticatorData: bufToB64u(r.authenticatorData),
        signature: bufToB64u(r.signature), userHandle: r.userHandle ? bufToB64u(r.userHandle) : undefined,
      },
    },
  });
}

/* ====== Wajah (kamera) ====== */
let modelsReady = null;
function loadFaceModels() {
  if (!modelsReady) modelsReady = Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
    faceapi.nets.faceLandmark68TinyNet.loadFromUri('/models'),
    faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
  ]);
  return modelsReady;
}
async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext)
    throw new Error('Kamera memerlukan HTTPS atau localhost.');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false });
  video.srcObject = stream; await video.play();
  return stream;
}
const stopCamera = s => s?.getTracks().forEach(t => t.stop());
/* Ambil rata-rata beberapa frame supaya lebih stabil */
async function captureDescriptor(video, samples, setStatus) {
  const opts = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
  const got = []; let tries = 0;
  while (got.length < samples && tries < 60) {
    tries++;
    const det = await faceapi.detectSingleFace(video, opts).withFaceLandmarks(true).withFaceDescriptor();
    if (det) { got.push(Array.from(det.descriptor)); setStatus?.(`Memindai wajah… ${got.length}/${samples}`); }
    else setStatus?.('Wajah belum terdeteksi — hadapkan wajah ke kamera');
    await new Promise(r => setTimeout(r, 250));
  }
  if (got.length < samples) throw new Error('Wajah tidak terdeteksi. Pastikan pencahayaan cukup.');
  return got[0].map((_, i) => got.reduce((s, d) => s + d[i], 0) / got.length);
}

/* ====== modal ====== */
function modal(html, onClose) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => { bg.remove(); onClose?.(); };
  bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });
  document.body.append(bg);
  return { el: bg.firstChild, close };
}

/* ====== LOGIN ====== */
function renderLogin() {
  clearInterval(notifTimer); ME = null;
  let tab = 'password', stream = null;
  root.innerHTML = `
  <div class="login-wrap"><div class="login-card" id="lcard">
    <div class="logo"><i>RM</i><div><h2 style="margin:0">RME</h2><div class="muted small">Rekam Medis Elektronik</div></div></div>
    <div class="tabs" role="tablist">
      <button data-t="password" class="on">Password</button>
      <button data-t="fp">Sidik Jari</button>
      <button data-t="face">Wajah</button>
    </div>
    <label for="u">Username</label>
    <input id="u" autocomplete="username webauthn" autocapitalize="none" autofocus>
    <div id="pane"></div>
    <div id="err" class="alert hidden" role="alert"></div>
  </div></div>`;
  const pane = $('#pane'), errEl = $('#err'), uEl = $('#u');

  const showErr = (m, notify = true) => {
    errEl.textContent = m; errEl.classList.remove('hidden');
    $('#lcard').classList.remove('shake'); void $('#lcard').offsetWidth; $('#lcard').classList.add('shake');
    if (notify) alertFailedLogin(m);
  };
  const clearErr = () => errEl.classList.add('hidden');
  const done = res => { ME = res.user; boot(); };
  const handle = e => {
    if (e.name === 'NotAllowedError') return showErr('Verifikasi biometrik dibatalkan atau ditolak oleh perangkat.', false);
    showErr(e.message, e.data?.notify !== false && e.status !== 400);
  };

  function setTab(t) {
    tab = t; clearErr(); stopCamera(stream); stream = null;
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    if (t === 'password') {
      pane.innerHTML = `<label for="p">Password</label><input id="p" type="password" autocomplete="current-password">
        <button class="btn primary" id="go" style="width:100%;margin-top:16px">Masuk</button>`;
      const go = async () => {
        clearErr(); $('#go').disabled = true;
        try { done(await api('/api/auth/login', 'POST', { username: uEl.value, password: $('#p').value })); }
        catch (e) { handle(e); $('#p').value = ''; $('#go').disabled = false; }
      };
      $('#go').onclick = go; $('#p').onkeydown = e => e.key === 'Enter' && go();
    } else if (t === 'fp') {
      pane.innerHTML = `<div class="fp"><svg width="76" height="76" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M12 11v4c0 2-.5 4-1.5 6M8.5 15c0-2 0-3 .5-4a3.5 3.5 0 0 1 6 0M5.5 18c.7-1.5 1-3 1-5a5.5 5.5 0 0 1 11 0c0 1.2-.1 2.3-.3 3.3M3 11a9 9 0 0 1 18 0c0 1.3-.1 2.4-.3 3.5M12 6.5V7"/></svg></div>
        <p class="muted small" style="text-align:center;margin:0">Gunakan sensor sidik jari / Face ID / Windows Hello perangkat ini. Username boleh dikosongkan bila Anda pernah mendaftarkan perangkat.</p>
        <button class="btn primary" id="go" style="width:100%;margin-top:14px">Verifikasi Sidik Jari</button>`;
      if (!webauthnSupported()) { $('#go').disabled = true; showErr('Sidik jari memerlukan HTTPS/localhost dan browser yang mendukung WebAuthn.', false); }
      $('#go').onclick = async () => {
        clearErr(); $('#go').disabled = true;
        try { done(await webauthnLogin(uEl.value.trim())); } catch (e) { handle(e); }
        $('#go').disabled = false;
      };
    } else {
      pane.innerHTML = `<div class="camera"><video id="vid" playsinline muted></video><div class="ring"></div><div class="stat" id="cstat">Kamera belum aktif</div></div>
        <button class="btn primary" id="go" style="width:100%;margin-top:14px">Mulai Pindai Wajah</button>`;
      $('#go').onclick = async () => {
        clearErr();
        if (!uEl.value.trim()) return showErr('Isi username terlebih dahulu untuk login wajah.', false);
        $('#go').disabled = true; const st = m => $('#cstat') && ($('#cstat').textContent = m);
        try {
          st('Memuat model pengenal wajah…'); await loadFaceModels();
          st('Mengaktifkan kamera…'); stream = await startCamera($('#vid'));
          const d = await captureDescriptor($('#vid'), 3, st);
          st('Memverifikasi…');
          const res = await api('/api/auth/face', 'POST', { username: uEl.value.trim(), descriptor: d });
          stopCamera(stream); done(res);
        } catch (e) { stopCamera(stream); stream = null; st('Kamera dimatikan'); handle(e); $('#go').disabled = false; }
      };
    }
  }
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => setTab(b.dataset.t));
  setTab('password');
  // minta izin notifikasi browser agar peringatan login gagal tampil
  if ('Notification' in window && Notification.permission === 'default') {
    uEl.addEventListener('focus', () => Notification.requestPermission(), { once: true });
  }
}

/* ====== APLIKASI ====== */
const can = p => ME.permissions.includes(p);
const PAGES = [
  { id: 'home', label: 'Beranda', show: () => true, render: pageHome },
  { id: 'users', label: 'Master User', sec: 'Master', show: () => can('master_user'), render: pageUsers },
  { id: 'groups', label: 'Golongan User', sec: 'Master', show: () => can('master_user'), render: pageGroups },
  { id: 'log', label: 'Log Login', sec: 'Master', show: () => can('master_user'), render: pageLog },
  { id: 'security', label: 'Keamanan Saya', sec: 'Akun', show: () => true, render: pageSecurity },
];

async function boot() {
  try { if (!ME) { const r = await api('/api/me'); ME = r.user; MODULES = r.modules; } else MODULES = (await api('/api/me')).modules; }
  catch { return renderLogin(); }
  renderShell();
  if (ME.must_change) { go('security'); toast('Ganti password', 'Anda masih memakai password awal. Segera ganti di Keamanan Saya.', 'warn', 10000); }
  else go(location.hash.slice(1) || 'home');
}
function renderShell() {
  const pages = PAGES.filter(p => p.show());
  let nav = '', sec = null;
  for (const p of pages) {
    if (p.sec && p.sec !== sec) { nav += `<div class="sec">${p.sec}</div>`; sec = p.sec; }
    nav += `<a data-p="${p.id}">${p.label}</a>`;
  }
  root.innerHTML = `<div class="app">
    <aside class="side"><div class="logo brand-t"><i>RM</i><b>RME</b></div><nav>${nav}</nav></aside>
    <main class="main">
      <div class="top"><div><b>${esc(ME.nama)}</b> <span class="badge">${esc(ME.group_nama)}</span></div>
        <div class="row">
          <div class="bell"><button class="btn" id="bell" aria-label="Notifikasi">🔔<span class="n hidden" id="bn">0</span></button>
            <div class="card dropdown hidden" id="dd"></div></div>
          <button class="btn" id="out">Keluar</button></div></div>
      <div id="page"></div></main></div>`;
  document.querySelectorAll('.side a').forEach(a => a.onclick = () => go(a.dataset.p));
  $('#out').onclick = async () => { await api('/api/auth/logout', 'POST'); renderLogin(); };
  $('#bell').onclick = async e => {
    e.stopPropagation(); $('#dd').classList.toggle('hidden');
    if (!$('#dd').classList.contains('hidden')) { await loadNotifs(); await api('/api/notifications/read', 'POST'); setTimeout(() => $('#bn').classList.add('hidden'), 600); }
  };
  document.addEventListener('click', e => { if (!e.target.closest('.bell')) $('#dd')?.classList.add('hidden'); });
  let lastMax = 0;
  const poll = async () => {
    try {
      const r = await api('/api/notifications');
      $('#bn').textContent = r.unread; $('#bn').classList.toggle('hidden', !r.unread);
      const fresh = r.items.filter(i => !i.is_read && i.id > lastMax);
      if (lastMax) fresh.reverse().forEach(i => { toast(i.title, i.message, i.level === 'danger' ? 'danger' : 'warn', 10000); if (Notification.permission === 'granted') new Notification(i.title, { body: i.message }); });
      lastMax = Math.max(lastMax, ...r.items.map(i => i.id), 0);
    } catch (e) { if (e.status === 401) renderLogin(); }
  };
  poll(); notifTimer = setInterval(poll, 8000);
}
async function loadNotifs() {
  const r = await api('/api/notifications');
  $('#dd').innerHTML = r.items.length ? r.items.map(i => `<div class="notif ${i.is_read ? '' : 'unread'} ${esc(i.level)}"><b>${esc(i.title)}</b><div class="small">${esc(i.message)}</div><div class="muted small">${fmtTime(i.created_at)}</div></div>`).join('')
    : '<div class="notif muted">Belum ada notifikasi.</div>';
}
function go(id) {
  const p = PAGES.find(x => x.id === id && x.show()) || PAGES[0];
  location.hash = p.id;
  document.querySelectorAll('.side a').forEach(a => a.classList.toggle('on', a.dataset.p === p.id));
  $('#page').innerHTML = ''; p.render($('#page'));
}

/* ---- Beranda ---- */
async function pageHome(el) {
  el.innerHTML = `<h2>Selamat datang, ${esc(ME.nama)}</h2>
    <div class="grid stats" id="st"></div>
    <div class="card" style="margin-top:14px"><b>Hak akses golongan ${esc(ME.group_nama)}</b>
      <div class="row" style="margin-top:8px">${ME.permissions.map(p => `<span class="badge">${esc(MODULES.find(m => m[0] === p)?.[1] || p)}</span>`).join('') || '<span class="muted">Belum ada hak akses.</span>'}</div></div>`;
  if (can('master_user')) {
    const [u, g, l] = await Promise.all([api('/api/users'), api('/api/groups'), api('/api/login-log?failed=1')]);
    $('#st').innerHTML = [
      ['User aktif', u.filter(x => x.active).length], ['Golongan', g.length],
      ['Akun terkunci', u.filter(x => x.locked).length], ['Login gagal (terbaru)', l.length],
    ].map(([a, b]) => `<div class="card stat-box"><span class="muted small">${a}</span><b>${b}</b></div>`).join('');
  }
}

/* ---- Master User ---- */
async function pageUsers(el) {
  const groups = await api('/api/groups');
  el.innerHTML = `<div class="top"><h2 style="margin:0">Master User</h2><button class="btn primary" id="add">+ Tambah User</button></div>
    <div class="toolbar"><input id="q" placeholder="Cari nama / username / NIP"><select id="gf"><option value="">Semua golongan</option>${groups.map(g => `<option value="${g.id}">${esc(g.nama)}</option>`).join('')}</select></div>
    <div class="card tbl-wrap"><table><thead><tr><th>Nama</th><th>Username</th><th>Golongan</th><th>Biometrik</th><th>Status</th><th>Login terakhir</th><th></th></tr></thead><tbody id="tb"></tbody></table></div>`;
  let timer;
  const load = async () => {
    const rows = await api(`/api/users?q=${encodeURIComponent($('#q').value)}&group_id=${$('#gf').value}`);
    $('#tb').innerHTML = rows.map(u => `<tr>
      <td><b>${esc(u.nama)}</b><div class="muted small">${esc(u.nip || '')}</div></td><td>${esc(u.username)}</td>
      <td><span class="badge">${esc(u.group_nama)}</span></td>
      <td>${u.fingerprints ? '<span class="badge ok">Sidik jari</span> ' : ''}${u.has_face ? '<span class="badge ok">Wajah</span>' : ''}${!u.fingerprints && !u.has_face ? '<span class="badge gray">Belum</span>' : ''}</td>
      <td>${!u.active ? '<span class="badge gray">Nonaktif</span>' : u.locked ? '<span class="badge bad">Terkunci</span>' : '<span class="badge ok">Aktif</span>'}</td>
      <td class="small">${fmtTime(u.last_login)}</td>
      <td><button class="btn sm" data-a="edit" data-id="${u.id}">Ubah</button> <button class="btn sm" data-a="more" data-id="${u.id}">Aksi ▾</button></td></tr>`).join('')
      || '<tr><td colspan="7" class="muted">Tidak ada data.</td></tr>';
    $('#tb').querySelectorAll('button').forEach(b => b.onclick = () => rowAction(b.dataset.a, rows.find(r => r.id == b.dataset.id)));
  };
  $('#q').oninput = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
  $('#gf').onchange = load; $('#add').onclick = () => userForm(null, groups, load);

  function rowAction(a, u) {
    if (a === 'edit') return userForm(u, groups, load);
    const m = modal(`<h3>${esc(u.nama)}</h3><div class="row" style="flex-direction:column;align-items:stretch">
      <button class="btn" data-x="pw">Reset password</button>
      ${u.locked ? '<button class="btn" data-x="unlock">Buka kunci akun</button>' : ''}
      <button class="btn" data-x="bio">Reset data biometrik (sidik jari & wajah)</button>
      <button class="btn danger" data-x="del">Hapus user</button><button class="btn" data-x="c">Tutup</button></div>`);
    m.el.querySelectorAll('button').forEach(b => b.onclick = async () => {
      const x = b.dataset.x;
      try {
        if (x === 'c') return m.close();
        if (x === 'pw') { const pw = prompt('Password baru untuk ' + u.username + ' (min. 8 karakter):'); if (!pw) return; await api(`/api/users/${u.id}/reset-password`, 'POST', { password: pw }); toast('Password direset', 'User wajib menggantinya saat login.'); }
        if (x === 'unlock') await api(`/api/users/${u.id}/unlock`, 'POST');
        if (x === 'bio') { if (!confirm('Hapus semua data biometrik user ini?')) return; await api(`/api/users/${u.id}/reset-biometric`, 'POST'); }
        if (x === 'del') { if (!confirm(`Hapus user ${u.username}? Tindakan ini permanen.`)) return; await api(`/api/users/${u.id}`, 'DELETE'); }
        m.close(); load();
      } catch (e) { toast('Gagal', e.message, 'danger'); }
    });
  }
  load();
}
function userForm(u, groups, done) {
  const m = modal(`<h3>${u ? 'Ubah User' : 'Tambah User'}</h3><div class="form-grid">
    <div><label>Username</label><input id="f-username" value="${esc(u?.username)}" ${u ? 'disabled' : ''}></div>
    <div><label>Nama lengkap</label><input id="f-nama" value="${esc(u?.nama)}"></div>
    <div><label>NIP / No. STR</label><input id="f-nip" value="${esc(u?.nip)}"></div>
    <div><label>Golongan</label><select id="f-group">${groups.map(g => `<option value="${g.id}" ${u?.group_id === g.id ? 'selected' : ''}>${esc(g.nama)}</option>`).join('')}</select></div>
    <div><label>Email</label><input id="f-email" value="${esc(u?.email)}"></div>
    <div><label>No. HP</label><input id="f-phone" value="${esc(u?.phone)}"></div>
    ${u ? `<div><label>Status</label><select id="f-active"><option value="1" ${u.active ? 'selected' : ''}>Aktif</option><option value="0" ${!u.active ? 'selected' : ''}>Nonaktif</option></select></div>`
      : '<div><label>Password awal</label><input id="f-pw" type="password" autocomplete="new-password"></div>'}
    </div><div class="row" style="justify-content:flex-end;margin-top:18px"><button class="btn" id="cx">Batal</button><button class="btn primary" id="sv">Simpan</button></div>`);
  $('#cx', m.el).onclick = m.close;
  $('#sv', m.el).onclick = async () => {
    const v = id => $('#f-' + id, m.el)?.value;
    const body = { nama: v('nama'), nip: v('nip'), email: v('email'), phone: v('phone'), group_id: +v('group') };
    try {
      if (u) await api('/api/users/' + u.id, 'PUT', { ...body, active: v('active') === '1' });
      else await api('/api/users', 'POST', { ...body, username: v('username'), password: v('pw') });
      m.close(); done(); toast('Tersimpan', '', 'ok', 2500);
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
  };
}

/* ---- Golongan User ---- */
async function pageGroups(el) {
  el.innerHTML = `<div class="top"><div><h2 style="margin:0">Golongan User</h2><div class="muted small">Kelompokkan user berdasarkan profesi dan atur hak akses modul tiap golongan.</div></div><button class="btn primary" id="add">+ Tambah Golongan</button></div>
    <div class="card tbl-wrap"><table><thead><tr><th>Kode</th><th>Golongan</th><th>Hak akses</th><th>User</th><th></th></tr></thead><tbody id="tb"></tbody></table></div>`;
  const load = async () => {
    const rows = await api('/api/groups');
    $('#tb').innerHTML = rows.map(g => `<tr><td><b>${esc(g.kode)}</b></td><td>${esc(g.nama)}<div class="muted small">${esc(g.deskripsi)}</div></td>
      <td style="white-space:normal;min-width:240px">${g.permissions.map(p => `<span class="badge">${esc(MODULES.find(m => m[0] === p)?.[1] || p)}</span> `).join('')}</td>
      <td>${g.jumlah_user}</td><td><button class="btn sm" data-a="e" data-id="${g.id}">Ubah</button> ${g.is_system ? '' : `<button class="btn sm danger" data-a="d" data-id="${g.id}">Hapus</button>`}</td></tr>`).join('');
    $('#tb').querySelectorAll('button').forEach(b => b.onclick = async () => {
      const g = rows.find(r => r.id == b.dataset.id);
      if (b.dataset.a === 'e') return groupForm(g, load);
      if (!confirm(`Hapus golongan ${g.nama}?`)) return;
      try { await api('/api/groups/' + g.id, 'DELETE'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
    });
  };
  $('#add').onclick = () => groupForm(null, load);
  load();
}
function groupForm(g, done) {
  const m = modal(`<h3>${g ? 'Ubah Golongan' : 'Tambah Golongan'}</h3>
    <label>Kode</label><input id="g-kode" value="${esc(g?.kode)}" ${g ? 'disabled' : ''} placeholder="mis. FISIOTERAPI">
    <label>Nama golongan</label><input id="g-nama" value="${esc(g?.nama)}">
    <label>Deskripsi</label><input id="g-desk" value="${esc(g?.deskripsi)}">
    <label>Hak akses modul</label><div class="perm-grid">${MODULES.map(([k, n]) => `<label><input type="checkbox" value="${k}" ${g?.permissions.includes(k) ? 'checked' : ''} ${g?.is_system ? 'disabled' : ''}> ${esc(n)}</label>`).join('')}</div>
    ${g?.is_system ? '<p class="muted small">Golongan sistem selalu memiliki seluruh hak akses.</p>' : ''}
    <div class="row" style="justify-content:flex-end;margin-top:18px"><button class="btn" id="cx">Batal</button><button class="btn primary" id="sv">Simpan</button></div>`);
  $('#cx', m.el).onclick = m.close;
  $('#sv', m.el).onclick = async () => {
    const body = { kode: $('#g-kode', m.el).value, nama: $('#g-nama', m.el).value, deskripsi: $('#g-desk', m.el).value,
      permissions: [...m.el.querySelectorAll('.perm-grid input:checked')].map(i => i.value) };
    try { g ? await api('/api/groups/' + g.id, 'PUT', body) : await api('/api/groups', 'POST', body); m.close(); done(); }
    catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
  };
}

/* ---- Log Login ---- */
async function pageLog(el) {
  el.innerHTML = `<div class="top"><h2 style="margin:0">Log Login</h2><label class="row" style="margin:0"><input type="checkbox" id="onlyf"> Hanya yang gagal</label></div>
    <div class="card tbl-wrap"><table><thead><tr><th>Waktu</th><th>Username</th><th>Metode</th><th>Hasil</th><th>Keterangan</th><th>IP</th></tr></thead><tbody id="tb"></tbody></table></div>`;
  const load = async () => {
    const rows = await api('/api/login-log' + ($('#onlyf').checked ? '?failed=1' : ''));
    $('#tb').innerHTML = rows.map(r => `<tr><td class="small">${fmtTime(r.created_at)}</td><td>${esc(r.username)}</td><td>${esc(r.method)}</td>
      <td>${r.success ? '<span class="badge ok">Berhasil</span>' : '<span class="badge bad">Gagal</span>'}</td><td class="small">${esc(r.reason)}</td><td class="small">${esc(r.ip)}</td></tr>`).join('')
      || '<tr><td colspan="6" class="muted">Belum ada log.</td></tr>';
  };
  $('#onlyf').onchange = load; load();
}

/* ---- Keamanan Saya ---- */
async function pageSecurity(el) {
  const me = (await api('/api/me')).user; ME = { ...ME, ...me };
  const creds = await api('/api/me/credentials');
  el.innerHTML = `<h2>Keamanan Saya</h2><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">
    <div class="card"><h3>Sidik jari / biometrik perangkat</h3>
      <p class="muted small">Daftarkan sensor sidik jari, Face ID, atau Windows Hello perangkat ini. Data biometrik tetap di perangkat; server hanya menyimpan kunci publik.</p>
      <div id="creds">${creds.map(c => `<div class="row" style="justify-content:space-between;margin:6px 0"><span>${esc(c.label)} <span class="muted small">${fmtTime(c.created_at)}</span></span><button class="btn sm danger" data-id="${c.id}">Hapus</button></div>`).join('') || '<p class="muted">Belum ada perangkat terdaftar.</p>'}</div>
      <button class="btn primary" id="addfp" ${webauthnSupported() ? '' : 'disabled title="Perlu HTTPS/localhost"'}>+ Daftarkan sidik jari</button></div>
    <div class="card"><h3>Wajah (kamera)</h3>
      <p class="muted small">Status: ${me.has_face ? '<span class="badge ok">Terdaftar</span>' : '<span class="badge gray">Belum terdaftar</span>'}</p>
      <div class="row"><button class="btn primary" id="addface">${me.has_face ? 'Daftarkan ulang wajah' : 'Daftarkan wajah'}</button>${me.has_face ? '<button class="btn danger" id="delface">Hapus</button>' : ''}</div></div>
    <div class="card"><h3>Ganti password</h3>
      <label>Password saat ini</label><input id="pw0" type="password" autocomplete="current-password">
      <label>Password baru (min. 8 karakter)</label><input id="pw1" type="password" autocomplete="new-password">
      <button class="btn primary" id="savepw" style="margin-top:14px">Simpan password</button></div></div>`;
  el.querySelectorAll('#creds button').forEach(b => b.onclick = async () => { await api('/api/me/credentials/' + b.dataset.id, 'DELETE'); pageSecurity(el); });
  $('#addfp').onclick = async () => {
    try { await webauthnRegister(prompt('Nama perangkat (opsional):', 'Perangkat ini') || undefined); toast('Berhasil', 'Sidik jari terdaftar.'); pageSecurity(el); }
    catch (e) { toast('Gagal mendaftar', e.name === 'NotAllowedError' ? 'Dibatalkan atau ditolak perangkat.' : e.message, 'danger'); }
  };
  $('#delface')?.addEventListener('click', async () => { await api('/api/me/face', 'DELETE'); pageSecurity(el); });
  $('#addface').onclick = () => {
    const m = modal(`<h3>Daftarkan wajah</h3><p class="muted small">Hadapkan wajah ke kamera dengan pencahayaan cukup, tanpa masker/kacamata gelap.</p>
      <div class="camera"><video id="vid" playsinline muted></video><div class="ring"></div><div class="stat" id="cstat">Memuat…</div></div>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" id="cx">Batal</button><button class="btn primary" id="sv">Ambil & simpan</button></div>`, () => stopCamera(stream));
    let stream = null; const st = t => $('#cstat') && ($('#cstat').textContent = t);
    $('#cx', m.el).onclick = m.close;
    (async () => { try { await loadFaceModels(); stream = await startCamera($('#vid', m.el)); st('Siap'); } catch (e) { st(e.message); $('#sv', m.el).disabled = true; } })();
    $('#sv', m.el).onclick = async () => {
      $('#sv', m.el).disabled = true;
      try { const d = await captureDescriptor($('#vid', m.el), 6, st); await api('/api/me/face', 'POST', { descriptor: d }); m.close(); toast('Berhasil', 'Wajah terdaftar.'); pageSecurity(el); }
      catch (e) { st(e.message); $('#sv', m.el).disabled = false; }
    };
  };
  $('#savepw').onclick = async () => {
    try { await api('/api/me/password', 'POST', { current: $('#pw0').value, next: $('#pw1').value }); ME.must_change = false; toast('Password diganti'); $('#pw0').value = $('#pw1').value = ''; }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  };
}

window.addEventListener('hashchange', () => { if (ME && $('#page')) go(location.hash.slice(1)); });
boot();
