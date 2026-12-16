import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import { isIP } from 'node:net';
import { buildRequest, displayUrl, applyFieldMap, flattenPaths, isPrivateAddress, redact, LIMITS, RESPONSE_HEADERS } from './alkes-rest-core.js';

/* REST client unit alat (v0.100.0) — lapisan jaringan (tanpa DB; dapat diuji sendiri). Pengaman:
   - hanya HTTPS; alamat privat/lokal/metadata cloud ditolak, dicek pada saat koneksi (anti DNS-rebinding) kecuali ALKES_REST_ALLOW_PRIVATE=1 (on-premise)
   - tanpa pengalihan (redirect) otomatis; batas waktu & ukuran respons
   - kredensial disamarkan bila dipantulkan server tujuan */
export const allowPrivate = () => process.env.ALKES_REST_ALLOW_PRIVATE === '1';
class NetError extends Error { constructor(message, code) { super(message); this.code = code; } }
const guardedLookup = allow => (hostname, options, cb) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (!allow && addrs.some(a => isPrivateAddress(a.address))) return cb(new NetError('Alamat tujuan berada di jaringan privat/lokal.', 'ADDR_BLOCKED'));
    return options?.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family);
  });
};
const NET_MSG = {
  ENOTFOUND: 'Nama host tidak ditemukan (DNS). Periksa penulisan alamat.', EAI_AGAIN: 'DNS tidak merespons. Coba lagi sebentar lagi.',
  ECONNREFUSED: 'Koneksi ditolak server tujuan (port salah atau layanan mati).', ECONNRESET: 'Koneksi diputus oleh server tujuan.', EHOSTUNREACH: 'Server tujuan tidak terjangkau dari jaringan RME.',
  ENETUNREACH: 'Jaringan tujuan tidak terjangkau dari server RME.', EPIPE: 'Koneksi terputus saat mengirim permintaan.',
  CERT_HAS_EXPIRED: 'Sertifikat TLS server sudah kedaluwarsa.', DEPTH_ZERO_SELF_SIGNED_CERT: 'Sertifikat TLS server ditandatangani sendiri (tidak tepercaya).', SELF_SIGNED_CERT_IN_CHAIN: 'Rantai sertifikat TLS memuat sertifikat tanda tangan sendiri.',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'Sertifikat TLS server tidak dapat diverifikasi (rantai tidak lengkap).', ERR_TLS_CERT_ALTNAME_INVALID: 'Sertifikat TLS tidak cocok dengan nama host.',
  ADDR_BLOCKED: 'Alamat tujuan berada di jaringan privat/lokal. Server RME di cloud tidak dapat/tidak diizinkan menjangkaunya: pakai alamat HTTPS publik (gateway RS atau API vendor).',
};
const netMessage = (e, ms) => (e.code === 'TIMEOUT' ? `Batas waktu ${Math.round(ms / 1000)} detik terlampaui.` : NET_MSG[e.code] || (e.code ? `Gagal terhubung (${e.code}).` : 'Gagal terhubung ke server tujuan.'));

function send({ url, method, headers, body }, timeoutMs, allow) {
  return new Promise(resolve => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const t0 = Date.now();
    let done = false, timer;
    const finish = r => { if (done) return; done = true; clearTimeout(timer); resolve({ ms: Date.now() - t0, ...r }); };
    if (isIP(host) && !allow && isPrivateAddress(host)) return finish({ error: NET_MSG.ADDR_BLOCKED, code: 'ADDR_BLOCKED' });
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request({ protocol: url.protocol, hostname: host, port: url.port || undefined, path: `${url.pathname}${url.search}`, method, headers, lookup: guardedLookup(allow), agent: false }, res => {
      const chunks = []; let size = 0, truncated = false;
      res.on('data', c => {
        if (size < LIMITS.response) chunks.push(c.subarray(0, LIMITS.response - size));
        size += c.length;
        if (size > LIMITS.response && !truncated) { truncated = true; res.destroy(); finish({ res, buf: Buffer.concat(chunks), bytes: size, truncated }); }
      });
      res.on('end', () => finish({ res, buf: Buffer.concat(chunks), bytes: size, truncated }));
      res.on('error', e => finish({ error: netMessage(e, timeoutMs), code: e.code }));
      res.on('close', () => finish({ res, buf: Buffer.concat(chunks), bytes: size, truncated }));
    });
    timer = setTimeout(() => { const e = new NetError('timeout', 'TIMEOUT'); finish({ error: netMessage(e, timeoutMs), code: 'TIMEOUT' }); req.destroy(e); }, timeoutMs);
    req.on('error', e => finish({ error: netMessage(e, timeoutMs), code: e.code }));
    if (body) req.write(body);
    req.end();
  });
}

/* Jalankan satu panggilan & susun hasil siap tampil. Tidak melempar untuk kegagalan jaringan (dikembalikan sebagai ok:false). */
export async function callRest(cfg, secret = '') {
  const reqd = buildRequest(cfg, secret);
  const r = await send(reqd, cfg.timeout_ms, allowPrivate());
  const out = { ok: false, status: null, status_text: '', ms: r.ms, content_type: '', bytes: 0, truncated: false, headers: {}, body: '', json: false, paths: [], mapped: [], error: null,
    request: { method: cfg.method, url: displayUrl(cfg) } };
  if (r.error) return { ...out, error: r.error };
  const { res } = r;
  const secrets = [secret, cfg.auth_type === 'BASIC' ? Buffer.from(`${cfg.auth_name}:${secret}`).toString('base64') : null];
  out.status = res.statusCode; out.status_text = res.statusMessage || ''; out.ok = res.statusCode >= 200 && res.statusCode < 300;
  out.content_type = String(res.headers['content-type'] || '').split(';')[0].trim();
  out.bytes = r.bytes; out.truncated = r.truncated;
  for (const k of RESPONSE_HEADERS) if (res.headers[k] != null) out.headers[k] = redact(res.headers[k], secrets).slice(0, 300);
  if (cfg.method === 'HEAD') return out;
  const text = r.buf.toString('utf8');
  let parsed;
  if (!r.truncated && (/json/i.test(out.content_type) || /^\s*[[{]/.test(text))) { try { parsed = JSON.parse(text); out.json = true; } catch { parsed = undefined; } }
  const shown = out.json ? JSON.stringify(parsed, null, 2) : text;
  out.body = redact(shown, secrets).slice(0, LIMITS.excerpt) + (shown.length > LIMITS.excerpt || r.truncated ? '\n… (dipotong)' : '');
  if (out.json) {
    out.paths = flattenPaths(parsed).map(p => ({ ...p, preview: redact(p.preview, secrets) }));
    out.mapped = applyFieldMap(parsed, cfg.field_map).map(m => ({ ...m, value: m.value == null ? null : redact(m.value, secrets) }));
  } else if (cfg.field_map.length) out.mapped = cfg.field_map.map(m => ({ ...m, found: false, value: null, note: 'Respons bukan JSON, pemetaan tidak dapat diterapkan.' }));
  return out;
}

