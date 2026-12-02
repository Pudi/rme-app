import 'server-only';
import crypto from 'node:crypto';

/* Adapter BPJS Kesehatan V-Claim (bridging SEP, peserta, rencana kontrol).
   Kredensial HANYA dari variabel lingkungan server (tidak pernah di repositori):
     VCLAIM_BASE_URL, VCLAIM_CONS_ID, VCLAIM_SECRET, VCLAIM_USER_KEY, VCLAIM_PPK (kode faskes RS).
   Belum dikonfigurasi → mode manual: petugas membuat SEP di aplikasi V-Claim lalu mencatat nomornya di sini.
   Catatan: alur kriptografi mengikuti spesifikasi katalog BPJS (HMAC-SHA256 + AES-256-CBC + LZ-string);
   wajib diuji di lingkungan development BPJS sebelum dipakai produksi. */
export function vclaimConfig() {
  const e = process.env;
  const configured = !!(e.VCLAIM_BASE_URL && e.VCLAIM_CONS_ID && e.VCLAIM_SECRET && e.VCLAIM_USER_KEY);
  return { configured, ppk: e.VCLAIM_PPK || '', env: /dvlp|dev/i.test(e.VCLAIM_BASE_URL || '') ? 'development' : configured ? 'production' : 'none' };
}

export class VclaimError extends Error {
  constructor(message, code = 'VCLAIM') { super(message); this.code = code; }
}

function headers(ts) {
  const { VCLAIM_CONS_ID: id, VCLAIM_SECRET: secret, VCLAIM_USER_KEY: userKey } = process.env;
  const sig = crypto.createHmac('sha256', secret).update(`${id}&${ts}`).digest('base64');
  return { 'X-cons-id': id, 'X-timestamp': ts, 'X-signature': sig, user_key: userKey, Accept: 'application/json' };
}

// Respons terenkripsi: kunci = SHA256(consId + secret + timestamp), IV = 16 byte pertama kunci
export function decryptResponse(payload, ts, { id = process.env.VCLAIM_CONS_ID, secret = process.env.VCLAIM_SECRET } = {}) {
  const key = crypto.createHash('sha256').update(`${id}${secret}${ts}`).digest();
  const d = crypto.createDecipheriv('aes-256-cbc', key, key.subarray(0, 16));
  const plain = Buffer.concat([d.update(Buffer.from(payload, 'base64')), d.final()]).toString('utf8');
  return JSON.parse(lzDecompressURI(plain));
}

async function call(method, path, body) {
  const cfg = vclaimConfig();
  if (!cfg.configured) throw new VclaimError('Bridging V-Claim belum dikonfigurasi.', 'NOT_CONFIGURED');
  const ts = String(Math.floor(Date.now() / 1000));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  let res;
  try {
    res = await fetch(`${process.env.VCLAIM_BASE_URL.replace(/\/$/, '')}${path}`, {
      method, signal: ctl.signal,
      headers: { ...headers(ts), ...(body ? { 'Content-Type': 'Application/x-www-form-urlencoded' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new VclaimError(e.name === 'AbortError' ? 'Server BPJS tidak merespons (15 detik).' : `Gagal menghubungi server BPJS: ${e.message}`, 'NETWORK');
  } finally { clearTimeout(timer); }
  const j = await res.json().catch(() => null);
  const meta = j?.metaData || j?.metadata;
  if (!meta) throw new VclaimError(`Respons BPJS tidak dikenali (HTTP ${res.status}).`, 'BAD_RESPONSE');
  if (String(meta.code) !== '200') throw new VclaimError(meta.message || 'Ditolak server BPJS.', `BPJS_${meta.code}`);
  if (!j.response) return null;
  return typeof j.response === 'string' ? decryptResponse(j.response, ts) : j.response;
}

const ymd = d => String(d).slice(0, 10);

// Status kepesertaan + hak kelas pada tanggal pelayanan
export async function peserta(noKartu, tgl) {
  const r = await call('GET', `/Peserta/nokartu/${encodeURIComponent(noKartu)}/tglSEP/${ymd(tgl)}`);
  const p = r?.peserta;
  if (!p) throw new VclaimError('Data peserta tidak ditemukan.', 'NOT_FOUND');
  return {
    nama: p.nama, noKartu: p.noKartu, nik: p.nik,
    aktif: String(p.statusPeserta?.kode) === '0', status: p.statusPeserta?.keterangan || '',
    kelas: p.hakKelas?.kode || '', kelasNama: p.hakKelas?.keterangan || '',
    jenis: p.jenisPeserta?.keterangan || '', faskes1: p.provUmum?.nmProvider || '',
  };
}

// Terbitkan SEP (V-Claim 2.0). data: hasil susunan buildSepRequest()
export async function insertSep(t_sep) {
  const r = await call('POST', '/SEP/2.0/insert', { request: { t_sep } });
  const no = r?.sep?.noSep;
  if (!no) throw new VclaimError('SEP tidak diterbitkan (nomor kosong).', 'NO_SEP');
  return { noSep: no, raw: r.sep };
}

// Rencana kontrol / SKDP (pasca rawat jalan atau rawat inap) — butuh nomor SEP asal
export async function insertRencanaKontrol({ noSep, kodeDokter, poliKontrol, tglRencanaKontrol, user }) {
  const r = await call('POST', '/RencanaKontrol/insert', { request: { noSEP: noSep, kodeDokter, poliKontrol, tglRencanaKontrol: ymd(tglRencanaKontrol), user } });
  return { noSurat: r?.noSuratKontrol || null, raw: r };
}

/* Susun t_sep dari data registrasi lokal (field yang tidak tersedia di SIMRS dikosongkan sesuai katalog) */
export function buildSepRequest({ reg, noKartu, kelas, phone, user, poliCode, igd }) {
  const tgl = ymd(reg.service_date);
  return {
    noKartu, tglSep: tgl, ppkPelayanan: process.env.VCLAIM_PPK || '',
    jnsPelayanan: reg.visit_type === 'inpatient' ? '1' : '2',
    klsRawat: { klsRawatHak: kelas || '3', klsRawatNaik: '', pembiayaan: '', penanggungJawab: '' },
    noMR: reg.patient?.mrn || '',
    rujukan: igd ? { asalRujukan: '2', tglRujukan: tgl, noRujukan: '', ppkRujukan: '' }
      : { asalRujukan: '1', tglRujukan: reg.referral_date ? ymd(reg.referral_date) : tgl, noRujukan: reg.referral_number || '', ppkRujukan: '' },
    catatan: String(reg.notes || '').slice(0, 200), diagAwal: '',
    poli: { tujuan: igd ? 'IGD' : poliCode || '', eksekutif: reg.service_line === 'eksekutif' ? '1' : '0' },
    cob: { cob: '0' }, katarak: { katarak: '0' },
    jaminan: { lakaLantas: '0', noLP: '', penjamin: { tglKejadian: '', keterangan: '', suplesi: { suplesi: '0', noSepSuplesi: '', lokasiLaka: { kdPropinsi: '', kdKabupaten: '', kdKecamatan: '' } } } },
    tujuanKunj: '0', flagProcedure: '', kdPenunjang: '', assesmentPel: '',
    skdp: { noSurat: reg.skdp_number || '', kodeDPJP: '' }, dpjpLayan: '', noTelp: phone || '', user: String(user || '').slice(0, 30),
  };
}

/* LZ-string decompressFromEncodedURIComponent (algoritme publik, MIT) — dipakai untuk respons V-Claim */
const URI_KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$';
const URI_REV = Object.fromEntries([...URI_KEYS].map((c, i) => [c, i]));
export function lzDecompressURI(input) {
  if (input == null) return '';
  if (input === '') return null;
  const s = input.replace(/ /g, '+');
  return lzDecompress(s.length, 32, i => URI_REV[s.charAt(i)]);
}
function lzDecompress(length, resetValue, next) {
  const dict = [0, 1, 2]; const out = [];
  let enlargeIn = 4, dictSize = 4, numBits = 3, entry, w, c;
  const data = { val: next(0), position: resetValue, index: 1 };
  const read = n => {
    let bits = 0, power = 1; const max = 2 ** n;
    while (power !== max) {
      const b = data.val & data.position;
      data.position >>= 1;
      if (data.position === 0) { data.position = resetValue; data.val = next(data.index++); }
      bits |= (b > 0 ? 1 : 0) * power; power <<= 1;
    }
    return bits;
  };
  switch (read(2)) {
    case 0: c = String.fromCharCode(read(8)); break;
    case 1: c = String.fromCharCode(read(16)); break;
    default: return '';
  }
  dict[3] = c; w = c; out.push(c);
  for (;;) {
    if (data.index > length) return '';
    c = read(numBits);
    if (c === 0 || c === 1) { dict[dictSize++] = String.fromCharCode(read(c ? 16 : 8)); c = dictSize - 1; enlargeIn--; }
    else if (c === 2) return out.join('');
    if (enlargeIn === 0) { enlargeIn = 2 ** numBits; numBits++; }
    if (dict[c]) entry = dict[c];
    else if (c === dictSize) entry = w + w.charAt(0);
    else return null;
    out.push(entry);
    dict[dictSize++] = w + entry.charAt(0);
    enlargeIn--;
    w = entry;
    if (enlargeIn === 0) { enlargeIn = 2 ** numBits; numBits++; }
  }
}
