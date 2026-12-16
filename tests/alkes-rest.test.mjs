// Uji REST client unit alat (v0.100.0): validasi konfigurasi, penjaga alamat (anti-SSRF), pembacaan jalur JSON, pemetaan ke isian unit. Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { cleanRest, buildRequest, displayUrl, hashConfig, isPrivateAddress, isLocalName, getPath, flattenPaths, applyFieldMap, redact, RestCfgError } from '../lib/alkes-rest-core.js';

const ok = (b = {}) => cleanRest({ base_url: 'https://gateway.rs/api/', ...b });
const bad = (b, re) => assert.throws(() => cleanRest(b), e => e instanceof RestCfgError && re.test(e.message));

test('alamat dasar: wajib https, tanpa kredensial/query, jaringan privat ditolak', () => {
  assert.equal(ok().base_url, 'https://gateway.rs/api');
  assert.equal(ok({ base_url: 'https://GATEWAY.rs:8443/v1//' }).base_url, 'https://gateway.rs:8443/v1');
  bad({ base_url: '' }, /wajib/);
  bad({ base_url: 'http://gateway.rs' }, /https/);
  bad({ base_url: 'ftp://gateway.rs' }, /https/);
  bad({ base_url: 'https://user:pw@gateway.rs' }, /Autentikasi/);
  bad({ base_url: 'https://gateway.rs/api?key=1' }, /Parameter/);
  for (const u of ['https://localhost', 'https://127.0.0.1', 'https://10.1.2.3', 'https://192.168.0.9:8443', 'https://169.254.169.254/latest', 'https://[::1]', 'https://[fd00::1]', 'https://[::ffff:10.0.0.1]', 'https://monitor-icu', 'https://alat.local']) bad({ base_url: u }, /lokal|privat/);
  // mode on-premise (ALKES_REST_ALLOW_PRIVATE=1)
  assert.equal(cleanRest({ base_url: 'http://10.10.5.21:8080/api' }, { allowPrivate: true }).base_url, 'http://10.10.5.21:8080/api');
});

test('penjaga alamat: rentang privat, loopback, link-local, metadata cloud, IPv4-mapped', () => {
  for (const ip of ['0.0.0.0', '10.0.0.1', '100.64.1.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '224.0.0.1', '::', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:7f00:1']) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '203.0.114.1', '2606:4700:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip);
  assert.equal(isLocalName('Gateway.rs'), false); assert.equal(isLocalName('localhost'), true); assert.equal(isLocalName('x.internal'), true);
});

test('metode, path, parameter, dan header', () => {
  bad({ base_url: 'https://g.rs', method: 'DELETE' }, /Metode/);
  assert.equal(ok({ method: 'post' }).method, 'POST');
  assert.equal(ok({ path: 'devices/1' }).path, '/devices/1');
  bad({ base_url: 'https://g.rs', path: '/a b' }, /Path/);
  const c = ok({ path: '/d?id=7&x=1', query: [{ key: 'x', value: '2' }] });
  assert.equal(c.path, '/d'); assert.deepEqual(c.query, [{ key: 'x', value: '2' }, { key: 'id', value: '7' }]);
  assert.equal(displayUrl(c), 'https://gateway.rs/api/d?x=2&id=7');
  bad({ base_url: 'https://g.rs', headers: [{ key: 'Host', value: 'x' }] }, /otomatis/);
  bad({ base_url: 'https://g.rs', headers: [{ key: 'Authorization', value: 'Bearer abc' }] }, /Autentikasi/);
  bad({ base_url: 'https://g.rs', headers: [{ key: 'X-Api-Key', value: 'abc' }] }, /Autentikasi/);
  bad({ base_url: 'https://g.rs', headers: [{ key: 'X-A', value: 'a\r\nB: c' }] }, /kontrol/);
  bad({ base_url: 'https://g.rs', headers: [{ key: 'Bad Name', value: 'x' }] }, /Nama header/);
  assert.deepEqual(ok({ headers: [{ key: 'Accept-Language', value: 'id' }, { key: '', value: '' }] }).headers, [{ key: 'Accept-Language', value: 'id' }]);
  assert.equal(ok({ method: 'GET', body: '{"a":1}' }).body, ''); // body hanya untuk POST/PUT/PATCH
  assert.equal(ok({ method: 'POST', body: '{"a":1}' }).body, '{"a":1}');
});

test('autentikasi: bentuk permintaan & kredensial tidak ikut konfigurasi', () => {
  bad({ base_url: 'https://g.rs', auth_type: 'BASIC' }, /pengguna/);
  bad({ base_url: 'https://g.rs', auth_type: 'BASIC', auth_name: 'a:b' }, /titik dua/);
  bad({ base_url: 'https://g.rs', auth_type: 'APIKEY', auth_name: 'bad name' }, /API key/);
  const bearer = buildRequest(ok({ auth_type: 'BEARER', auth_secret: 'rahasia' }), 'tok123');
  assert.equal(bearer.headers.authorization, 'Bearer tok123');
  const basic = buildRequest(ok({ auth_type: 'BASIC', auth_name: 'petugas' }), 'pw');
  assert.equal(basic.headers.authorization, `Basic ${Buffer.from('petugas:pw').toString('base64')}`);
  const hdr = buildRequest(ok({ auth_type: 'APIKEY', auth_name: 'X-API-Key' }), 'k1');
  assert.equal(hdr.headers['x-api-key'], 'k1');
  const qry = buildRequest(ok({ auth_type: 'APIKEY', auth_name: 'api_key', auth_in: 'query' }), 'k2');
  assert.equal(qry.url.searchParams.get('api_key'), 'k2'); assert.equal(qry.headers['api_key'], undefined);
  assert.equal(displayUrl(ok({ auth_type: 'APIKEY', auth_name: 'api_key', auth_in: 'query' })).includes('api_key'), false);
  assert.equal(ok({ auth_type: 'BEARER', auth_secret: 'x' }).auth_secret, undefined);
  const post = buildRequest(ok({ method: 'POST', body: '{"a":1}' }));
  assert.equal(post.headers['content-type'], 'application/json'); assert.equal(post.headers['content-length'], '7');
  assert.equal(buildRequest(ok({ method: 'POST', body: 'halo' })).headers['content-type'], 'text/plain; charset=utf-8');
});

test('hash konfigurasi berubah bila permintaan berubah, bukan bila pemetaan berubah', () => {
  const a = ok({ path: '/x' }), b = ok({ path: '/y' }), c = ok({ path: '/x', field_map: [{ target: 'udi', path: 'u' }] });
  assert.notEqual(hashConfig(a), hashConfig(b)); assert.equal(hashConfig(a), hashConfig(c));
});

test('pemetaan respons: validasi', () => {
  bad({ base_url: 'https://g.rs', field_map: [{ target: 'asset_code', path: 'x' }] }, /Pilih isian/);
  bad({ base_url: 'https://g.rs', field_map: [{ target: 'udi', path: 'a b' }] }, /Jalur JSON/);
  bad({ base_url: 'https://g.rs', field_map: [{ target: 'udi', path: 'a' }, { target: 'udi', path: 'b' }] }, /dua kali/);
  assert.deepEqual(ok({ field_map: [{ target: 'udi', path: '$.data.udi' }, { target: '', path: '' }] }).field_map, [{ target: 'udi', path: 'data.udi' }]);
});

const doc = { data: { serial: ' SN-001 ', udi: '(01)0123', cal: { last: '2026-03-04T08:00:00Z', next: '05/03/2027', cert: 'CAL/2026/77', by: 'BPFK Surabaya' }, bad: 'kemarin', obj: { a: 1 } }, items: [{ loc: 'ICU' }, { loc: 'IGD' }] };
test('getPath aman terhadap prototype dan indeks', () => {
  assert.equal(getPath(doc, 'data.serial'), ' SN-001 ');
  assert.equal(getPath(doc, 'items[1].loc'), 'IGD'); assert.equal(getPath(doc, 'items.0.loc'), 'ICU');
  assert.equal(getPath(doc, 'items[5].loc'), undefined);
  for (const p of ['__proto__', 'constructor', 'data.constructor', 'data.__proto__.x', 'toString', 'data.hasOwnProperty']) assert.equal(getPath(doc, p), undefined, p);
  assert.equal(getPath(null, 'a'), undefined); assert.equal(getPath('teks', 'length'), undefined);
});
test('flattenPaths: jalur daun dengan array diwakili elemen pertama', () => {
  const p = flattenPaths(doc).map(x => x.path);
  assert.ok(p.includes('data.serial') && p.includes('data.cal.next') && p.includes('items[0].loc') && !p.includes('items[1].loc') && !p.includes('data.obj'));
  assert.ok(p.includes('data.obj.a'));
});
test('applyFieldMap: tanggal dinormalisasi, nilai tidak ditemukan diberi alasan', () => {
  const m = applyFieldMap(doc, [
    { target: 'serial_number', path: 'data.serial' }, { target: 'udi', path: 'data.udi' }, { target: 'last_calibration', path: 'data.cal.last' }, { target: 'next_calibration', path: 'data.cal.next' },
    { target: 'calibration_cert', path: 'data.cal.cert' }, { target: 'acquired_on', path: 'data.bad' }, { target: 'notes', path: 'data.obj' }, { target: 'location', path: 'tidak.ada' }]);
  const by = Object.fromEntries(m.map(x => [x.target, x]));
  assert.equal(by.serial_number.value, 'SN-001'); assert.equal(by.udi.value, '(01)0123');
  assert.equal(by.last_calibration.value, '2026-03-04'); assert.equal(by.next_calibration.value, '2027-03-05');
  assert.equal(by.calibration_cert.value, 'CAL/2026/77');
  assert.equal(by.acquired_on.found, false); assert.match(by.acquired_on.note, /tanggal/);
  assert.equal(by.notes.found, false); assert.match(by.notes.note, /objek/);
  assert.equal(by.location.found, false);
});
test('redact menyamarkan kredensial yang dipantulkan', () => {
  assert.equal(redact('token=abc12345 ok', ['abc12345']), 'token=•••• ok');
  assert.equal(redact('aaa', ['aa']), 'aaa'); // kredensial terlalu pendek tidak dipakai (hindari merusak teks)
});

/* Integrasi lokal: callRest ke server HTTP sungguhan, hanya bila mode privat diizinkan (uji ini mengatur env sendiri) */
test('callRest: sukses, JSON, pemetaan, dan penyamaran kredensial', async () => {
  process.env.ALKES_REST_ALLOW_PRIVATE = '1';
  const { callRest } = await import('../lib/alkes-rest-net.js');
  const srv = http.createServer((req, res) => {
    if (req.url.startsWith('/redir')) { res.writeHead(302, { location: 'http://127.0.0.1:1/x' }); return res.end(); }
    if (req.url.startsWith('/slow')) return setTimeout(() => res.end('{}'), 3000);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ echo: req.headers.authorization, data: { serial: 'SN-9', udi: 'U9' } }));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const cfg = cleanRest({ base_url: base, path: '/info', auth_type: 'BEARER', field_map: [{ target: 'serial_number', path: 'data.serial' }] }, { allowPrivate: true });
    const r = await callRest(cfg, 'sangat-rahasia');
    assert.equal(r.ok, true); assert.equal(r.status, 200); assert.equal(r.json, true);
    assert.equal(r.mapped[0].value, 'SN-9');
    assert.ok(!r.body.includes('sangat-rahasia') && r.body.includes('Bearer ••••'));
    const rd = await callRest(cleanRest({ base_url: base, path: '/redir' }, { allowPrivate: true }));
    assert.equal(rd.status, 302); assert.equal(rd.ok, false); // redirect tidak diikuti
    const sl = await callRest({ ...cleanRest({ base_url: base, path: '/slow' }, { allowPrivate: true }), timeout_ms: 1000 });
    assert.equal(sl.ok, false); assert.match(sl.error, /Batas waktu/);
    // pertahanan lapis kedua: meski konfigurasi lolos validasi, koneksi ke alamat privat tetap diblokir saat resolusi DNS / IP literal
    delete process.env.ALKES_REST_ALLOW_PRIVATE;
    const viaName = await callRest(cleanRest({ base_url: base.replace('127.0.0.1', 'localhost'), path: '/info' }, { allowPrivate: true }));
    assert.equal(viaName.ok, false); assert.match(viaName.error, /privat|lokal/);
    const viaIp = await callRest(cleanRest({ base_url: base, path: '/info' }, { allowPrivate: true }));
    assert.equal(viaIp.ok, false); assert.match(viaIp.error, /privat|lokal/);
  } finally { srv.close(); delete process.env.ALKES_REST_ALLOW_PRIVATE; }
});
