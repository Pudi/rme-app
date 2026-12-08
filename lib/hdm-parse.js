/* HDM — parser template surat dari teks PDF (hasil pdf.js di browser atau pdftotext).
   Murni (tanpa I/O) agar dapat dipakai server (analisis impor) & skrip. Tidak menyimpan data pribadi:
   nama dokter, SIP/NIK/NIP pada blok penandatangan diganti binding penandatangan dari master user. */

const KOP = /^(PEMERINTAH KABUPATEN|RUMAH SAKIT UMUM DAERAH|R\.?\s?T\.?\s?NOTOPURO|RSUD R\.?\s?T\.?|JALAN MOJOPAHIT|JL\.? MOJOPAHIT|TELEPON|POS-EL|LAMAN|EMAIL)/i;
const DOTS = /[.…_]{3,}/;
const norm = s => String(s || '').replace(/ /g, ' ').replace(/[\t ]+/g, ' ').trim();
export const slug = s => norm(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'field';

/* Kamus binding: label formulir → sumber data sistem (efisiensi input: field otomatis terisi) */
export const BINDINGS = [
  [/^(nama( pasien| lengkap)?|name|patient name)$/i, 'patient.name', 'patient'],
  [/^(tanggal lahir|tgl\.? lahir|date of birth|tempat,? tanggal lahir|tempat\/tgl\.? lahir|ttl)$/i, 'patient.birth', 'patient'],
  [/^(no\.? ?rm|nomor rekam medis|no\.? rekam medis|medical record( no\.?| number)?)$/i, 'patient.mrn', 'patient'],
  [/^(nik|no\.? ktp|nomor induk kependudukan|id number|no\.? identitas)$/i, 'patient.nik', 'patient'],
  [/^(alamat|address)$/i, 'patient.address', 'patient'],
  [/^(jenis kelamin|sex|gender|l\/p)$/i, 'patient.gender', 'patient'],
  [/^(umur|usia|age)$/i, 'patient.age', 'patient'],
  [/^(no\.? ?(bpjs|jkn|kartu)|nomor kartu( bpjs)?)$/i, 'patient.jkn', 'patient'],
  [/^(diagnosa|diagnosis|diagnose)( utama| kerja)?$/i, 'rme.diagnosis', 'clinical'],
  [/^(dpjp|dokter( yang)? merawat|dokter penanggung jawab)$/i, 'rme.dpjp', 'clinical'],
  [/^(ruang(an)?( rawat| perawatan)?|ruang rawat inap|bangsal|ward)$/i, 'ri.ward', 'admin'],
  [/^(kelas( perawatan| rawat)?|hak kelas)$/i, 'ri.class', 'admin'],
  [/^(mulai tanggal|tanggal masuk|tgl\.? masuk|masuk tanggal|mrs( tanggal)?)$/i, 'ri.admit', 'admin'],
  [/^(tanggal (keluar|pulang)|tgl\.? (keluar|pulang)|krs)$/i, 'ri.discharge', 'admin'],
  [/^(tanggal (kunjungan|berobat|pemeriksaan|periksa)|tgl\.? (kunjungan|periksa)|date of (visit|examination))$/i, 'enc.date', 'admin'],
  [/^(poli(klinik)?|klinik|unit( pelayanan)?)$/i, 'enc.unit', 'admin'],
  [/^(penjamin|cara bayar|jaminan)$/i, 'enc.payer', 'admin'],
  [/^(no\.? (episode|registrasi|kunjungan))$/i, 'enc.number', 'admin'],
  [/^(tinggi badan|height)$/i, 'vital.height', 'clinical'],
  [/^(berat badan|weight)$/i, 'vital.weight', 'clinical'],
  [/^(tekanan darah|tensi|blood pressure)$/i, 'vital.bp', 'clinical'],
  [/^(golongan darah|blood type)$/i, 'patient.blood', 'patient'],
  [/^(keperluan|untuk keperluan|tujuan|purpose)$/i, 'doc.purpose', 'admin'],
];
export function bindOf(label) {
  const l = norm(label).replace(/[:.*)]+$/g, '').replace(/^\d+\.\s*/, '').trim();
  for (const [re, bind, group] of BINDINGS) if (re.test(l)) return { bind, group };
  return null;
}

const SIGNER_ROLE = /^(dokter yang memeriksa|dokter pemeriksa|dpjp|dokter penanggung jawab|kepala (ruangan|instalasi|bidang|seksi)[\w ]*|direktur[\w ]*|petugas[\w ]*|yang (membuat|menyatakan|memberi) pernyataan|yang menerangkan|pembuat pernyataan|examining doctor|physician|doctor in charge|saksi[\w ]*|perawat[\w ]*|bidan[\w ]*|kepala[\w ]*)[,.:]?$/i;
const PERSON = /\b(dr|drg|ns|bd|apt)\.\s?[A-Z][\w'’.-]*(\s+[A-Z][\w'’.-]*)*(,\s?[A-Za-z.]+)*/;
const IDNUM = /\b(SIP|STR|NIP|NIK|NRP)\b\.?\s*:?\s*[\d./A-Z -]{6,}/i;
const LONGNUM = /\b\d[\d.\s]{9,}\d\b/;

/* Satu baris "Label : nilai" (boleh beberapa per baris, mis. "1. Nama : (L/P) 2. No. RM :") */
function splitFields(line) {
  const out = []; const re = /(?:^|\s{2,}|\s(?=\d+\.\s))(\d+\.\s*)?([A-Za-z][A-Za-z ./()'’-]{1,38}?)\s*:\s*/g;
  const hits = [...line.matchAll(re)];
  if (!hits.length) return null;
  if (hits[0].index > 3 && !/^\s*\d+\./.test(line)) return null; // titik dua di tengah kalimat → bukan field
  hits.forEach((m, i) => {
    const start = m.index + m[0].length; const end = i + 1 < hits.length ? hits[i + 1].index : line.length;
    out.push({ label: norm(m[2]), value: norm(line.slice(start, end)) });
  });
  return out;
}

/* Rekonstruksi: hapus kolom kembar (form dicetak 2 lajur) & halaman ganda */
function dedupeLayout(lines) {
  const out = [];
  for (let l of lines) {
    const parts = l.split(/\s{3,}/).map(norm).filter(Boolean);
    if (parts.length >= 2 && parts.length % 2 === 0) {
      const h = parts.length / 2;
      if (parts.slice(0, h).join(' ') === parts.slice(h).join(' ')) l = parts.slice(0, h).join('   ');
    }
    if (out.length && norm(out[out.length - 1]) === norm(l) && norm(l)) continue; // baris kembar berurutan
    out.push(l);
  }
  return out;
}

export function parseTemplate(raw, { filename = '' } = {}) {
  const redactions = [];
  let lines = dedupeLayout(String(raw || '').replace(/\r/g, '').split('\n')).map(l => l.replace(/\s+$/, ''));
  // potong halaman kedua bila judul berulang
  const kopIdx = lines.map((l, i) => (/PEMERINTAH KABUPATEN/i.test(l) ? i : -1)).filter(i => i >= 0);
  if (kopIdx.length > 1) lines = lines.slice(0, kopIdx[1]);
  lines = lines.filter(l => norm(l) && norm(l) !== '.');
  const body = lines.filter(l => { const t = norm(l).replace(/^([.\w]\s)+(?=[A-Z]{3})/, ''); return !KOP.test(t) && !/^[^a-z]*PEMERINTAH KABUPATEN[^a-z]*$|^[^a-z]*RUMAH SAKIT UMUM DAERAH[^a-z]*$/.test(t); });
  let i = 0; const titleParts = [];
  while (i < body.length && titleParts.length < 3) {
    const t = norm(body[i]);
    if (/^(no|nomor)\b\.?\s*:?/i.test(t)) break;
    const letters = t.replace(/[^A-Za-z]/g, ''); const upper = t.replace(/[^A-Z]/g, '');
    if (letters.length >= 4 && upper.length / letters.length > 0.8 && !/:/.test(t)) { titleParts.push(t.replace(/\s*\*\)?$/, '')); i++; continue; }
    if (titleParts.length) break; i++;
  }
  const fileTitle = cleanFileTitle(filename);
  let title = norm(titleParts.join(' ')).replace(/\s*\(.*?\)\s*$/, '').replace(/[.…]{3,}/g, '').trim();
  // judul generik ("SURAT KETERANGAN") → lengkapi dari nama berkas bila lebih spesifik
  if ((!title || /^(SURAT KETERANGAN|SURAT PERNYATAAN|SURAT|SIDOARJO|PEMBERIAN INFORMASI)$/i.test(title) || /NOTOPURO|SIDOARJO/i.test(title)) && fileTitle && normalizeTitle(fileTitle).length > normalizeTitle(title).length) title = fileTitle.toUpperCase();
  if (!title) title = fileTitle.toUpperCase();
  let numberPattern = null, formCode = null, service = null;
  const fields = []; const paras = []; const signers = []; let opening = ''; let closing = ''; let inSignerBlock = false;
  let lastQuestion = null; let place = null;
  for (const l0 of body.slice(i)) {
    const l = norm(l0);
    const fc = l.match(/\bSK\s*\/\s*[\d.]+\s*\/\s*Rev\.?\s*\d+\s*\/\s*(RI|RJ|IGD|RANAP|RAJAL)?\s*\/?\s*\d{4}/i);
    if (fc) { formCode = fc[0].replace(/\s+/g, ''); service = (fc[1] || '').toUpperCase().replace('RANAP', 'RI').replace('RAJAL', 'RJ') || null; if (norm(l.replace(fc[0], '').replace(/\*\).*$/, '')) === '') continue; }
    if (/^(no|nomor)\b\.?\s*:?/i.test(l) && !numberPattern) {
      const v = l.replace(/^(no|nomor)\b\.?\s*:?\s*/i, '');
      numberPattern = DOTS.test(v) && !/\d{3}\./.test(v) ? '{SEQ}/{ROMAN}/{YYYY}' : v.replace(/\/\s*\/|\/\s+\//g, '/{SEQ}/').replace(/\s*20[.…]+\s*$|\/\s*20[.…]+/, '/{YYYY}').replace(/\s+/g, '').replace(/\/{2,}/g, '/') || '{SEQ}/{YYYY}';
      if (!/\{SEQ\}/.test(numberPattern)) numberPattern = numberPattern.replace(/\/\{YYYY\}/, '/{SEQ}/{YYYY}');
      continue;
    }
    if (/^\*\)/.test(l) || /coret yang tidak perlu/i.test(l)) continue;
    const pm = l.match(/^(sidoarjo|surabaya)\s*,/i); if (pm) { place = pm[1][0].toUpperCase() + pm[1].slice(1).toLowerCase(); continue; }
    if (/^yang bertanda tangan di ?bawah ini\s*:?$/i.test(l) || /^the undersigned/i.test(l)) { inSignerBlock = true; opening = opening || l; continue; }
    if (/^(menerangkan bahwa|dengan ini menerangkan|hereby certify)/i.test(l)) { inSignerBlock = false; opening = norm(`${opening} ${l}`); continue; }
    if (SIGNER_ROLE.test(l) && l.length < 60) { signers.push(l.replace(/[,.:]$/, '')); continue; }
    if (/^\(?[.…_\s]{6,}\)?$/.test(l)) continue; // garis tanda tangan
    if (PERSON.test(l) && l.length < 70 && !/:/.test(l)) { redactions.push('nama penandatangan'); continue; }
    if (IDNUM.test(l) && l.length < 70) { redactions.push('nomor identitas penandatangan'); continue; }
    const box = l.match(/^[□☐▢❑■◻o]\s*(.+)$/);
    if (box) {
      const opt = norm(box[1].replace(DOTS, '').replace(/[:/]\s*$/, ''));
      const target = lastQuestion || (fields.length ? fields[fields.length - 1] : null);
      if (target) { target.type = target.type === 'text' || target.type === 'textarea' ? 'multi' : target.type; target.options = [...(target.options || []), opt || 'Lainnya']; if (!opt || DOTS.test(box[1])) target.other = true; }
      continue;
    }
    const fs = splitFields(l);
    if (fs) {
      for (const f of fs) {
        if (inSignerBlock) { if (/nama|sip|nip|jabatan|instansi|name|position/i.test(f.label)) { redactions.push(`penandatangan: ${f.label}`); continue; } }
        const b = bindOf(f.label);
        const lp = f.value.match(/\(\s*L\s*\/\s*P\s*\)|laki\s*[-–]\s*laki\s*\/\s*perempuan/i);
        const val = f.value.replace(/\(\s*L\s*\/\s*P\s*\)\s*\*?\)?/i, '').trim();
        const filled = val && !DOTS.test(val) && !/^\(?[\s.]*\)?$/.test(val) && !lp;
        const key = b ? b.bind.split('.').pop() : slug(f.label);
        if (fields.some(x => x.key === key)) continue;
        const fld = { key, label: f.label.replace(/^\d+\.\s*/, ''), type: /alamat|address|terapi|keterangan|anamnesa|hasil|kesimpulan|alasan/i.test(f.label) ? 'textarea' : /tanggal|tgl|date/i.test(f.label) ? 'date' : 'text', required: !!b && b.group === 'patient' };
        if (b) { fld.bind = b.bind; fld.group = b.group; } else fld.group = 'manual';
        if (lp && !b) fld.options = ['Laki-laki', 'Perempuan'];
        if (filled && !b) fld.default = val.slice(0, 200);
        fields.push(fld); lastQuestion = /:\s*$/.test(l) && fs.length === 1 ? fld : null;
        // sisa kalimat setelah titik-titik pada baris yang sama (mis. "Mulai tanggal : .... sampai saat ini dirawat di ...")
        const tail = val.split(DOTS).slice(1).join(' ').trim();
        if (tail && tail.length > 8) paras.push(`{{${key}}} ${tail}`);
      }
      continue;
    }
    if (/:\s*$/.test(l) && l.length < 70 && !/menerangkan|bahwa|bertanda ?tangan|dengan ini|certify|explained|sebagai berikut/i.test(l)) { // pertanyaan diikuti opsi kotak
      const q = { key: slug(l.replace(/^\d+\.\s*/, '')), label: norm(l.replace(/^\d+\.\s*/, '').replace(/:\s*$/, '')), type: 'textarea', group: 'manual' };
      if (!fields.some(x => x.key === q.key)) { fields.push(q); lastQuestion = q; }
      continue;
    }
    lastQuestion = null;
    if (/^demikian|^this (certificate|letter)/i.test(l)) { closing = l; continue; }
    if (closing && !/^demikian/i.test(l) && paras.length && !/[.:]$/.test(closing)) { closing = norm(`${closing} ${l}`); continue; }
    const t = l.replace(/[.…_]{3,}/g, '{{_}}');
    if (paras.length && !/[.:;]$/.test(paras[paras.length - 1]) && !/^\d+\.\s/.test(l)) paras[paras.length - 1] = norm(`${paras[paras.length - 1]} ${t}`);
    else paras.push(t);
  }
  if (closing && /keperluan$/i.test(closing)) closing = `${closing} {{purpose}}.`;
  if (closing && /\{\{purpose\}\}/.test(closing) && !fields.some(x => x.key === 'purpose')) fields.push({ key: 'purpose', label: 'Keperluan', type: 'text', group: 'admin', bind: 'doc.purpose', required: true });
  // opening yang terpecah dua baris ("…dokter RSUD R. T." + "Notopuro Sidoarjo, dengan ini menerangkan bahwa :")
  if (!opening && paras.length > 1 && /^yang bertanda tangan/i.test(paras[0]) && /menerangkan bahwa\s*:?$/i.test(paras[1])) opening = norm(`${paras.shift()} ${paras.shift()}`);
  if (paras.length && /menerangkan bahwa\s*:?$/i.test(paras[0]) && !opening) opening = paras.shift();
  // placeholder {{_}} di paragraf → field manual bernama
  let n = 0;
  const body2 = paras.map(p => p.replace(/\{\{_\}\}/g, (m, off) => {
    n += 1; const key = `isian_${n}`;
    const ctx = p.slice(Math.max(0, off - 40), off).toLowerCase();
    const label = /keperluan\W*$/.test(ctx) ? 'Keperluan' : /tanggal\W*$/.test(ctx) ? 'Tanggal' : /selama\W*$/.test(ctx) ? 'Lama (hari)' : /di\W*$/.test(ctx) ? 'Tempat' : `Isian ${n}`;
    const k2 = label === 'Keperluan' ? 'purpose' : key;
    if (!fields.some(x => x.key === k2)) fields.push({ key: k2, label, type: label === 'Tanggal' ? 'date' : 'text', group: k2 === 'purpose' ? 'admin' : 'manual', ...(k2 === 'purpose' ? { bind: 'doc.purpose' } : {}) });
    return `{{${k2}}}`;
  })).filter(p => norm(p.replace(/\{\{\w+\}\}/g, '')).length > 1);
  const text = `${title} ${opening} ${body2.join(' ')} ${closing}`;
  const english = /\b(hereby|certify|certificate|date of birth|physician|healthy)\b/i.test(text) && !/\b(menerangkan|bahwa)\b/i.test(text);
  return {
    title, title_norm: normalizeTitle(title), number_pattern: numberPattern, form_code: formCode, service,
    locale: english ? 'en-US' : 'id-ID', opening: opening || null, fields, body: body2, closing: closing || null,
    signer: { role: signers.find(s => !/saksi|pernyataan|menyatakan/i.test(s)) || signers[0] || 'Dokter yang memeriksa', others: [...new Set(signers)].slice(0, 4) },
    place: place || 'Sidoarjo', redactions: [...new Set(redactions)], redaction_count: redactions.length,
  };
}

/* Judul ternormalisasi untuk deduplikasi (abaikan tahun, revisi, nama dokter, kata umum) */
export function cleanFileTitle(f) {
  return norm(String(f || '').split(/[\\/]|__/).pop().replace(/\.[a-z0-9]+$/i, '').replace(/^[\d.\s-]+/, '').replace(/\(\d+\)/g, '')
    .replace(/\b(DR\.?|dr\.?)\s+[A-Za-z]+\b/g, '').replace(/\b20\d\d\b/g, '').replace(/\bREV\s*\d+\b/ig, '').replace(/\bKOSONGAN\b/ig, '')
    .replace(/\bSUKET\b/ig, 'Surat Keterangan').replace(/\bSUPER\b/ig, 'Surat Pernyataan').replace(/\bGCU\b/g, '')
    .replace(/(NARKOBA\s*\d(?:\s*ZAT)?)\s+[A-Za-z]+$/i, '$1')).trim();
}
export function normalizeTitle(t) {
  return norm(t).toUpperCase().replace(/\b(20\d\d|REV\.?\s*\d+|DR\.?|DRG\.?)\b/g, ' ').replace(/\bSUKET\b/g, 'SURAT KETERANGAN').replace(/\bSUPER\b/g, 'SURAT PERNYATAAN')
    .replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const tokens = s => new Set(normalizeTitle(s).split(' ').filter(w => w.length > 2 && !['SURAT', 'DAN', 'YANG', 'UNTUK', 'DARI', 'PADA'].includes(w)));
export function similarity(a, b) {
  const A = tokens(a), B = tokens(b); if (!A.size || !B.size) return 0;
  let n = 0; for (const x of A) if (B.has(x)) n++;
  return n / (A.size + B.size - n);
}
/* Seberapa lengkap nama jenis (b) terkandung dalam judul (a) — "SK Kelahiran Birth Certificate" ⊇ "SK Kelahiran" */
export function containment(a, b) {
  const A = tokens(a), B = tokens(b); if (!A.size || B.size < 2) return 0;
  let n = 0; for (const x of B) if (A.has(x)) n++;
  return n / B.size;
}

/* Klasifikasi substansi (bab 4). CON → tetap DCMS; SKDP/SPRI → fitur Surat Kontrol yang sudah ada */
export function classify(title, text = '') {
  const t = `${normalizeTitle(title)} ${String(text).toUpperCase().slice(0, 600)}`;
  const T = normalizeTitle(title); const X = String(text).toUpperCase();
  if (/CAPD|PERITONEAL DIALYSIS|DOUBLE LUMEN|\bCDL\b|HEMODIALI/.test(T)) return { category: 'CON', reason: 'Persetujuan tindakan dialisis/akses vaskular — dikelola DCMS (Special Consent).' };
  if (/PERSETUJUAN TINDAKAN|PENOLAKAN TINDAKAN|INFORMED CONSENT|PERMINTAAN PEMERIKSAAN HIV|PERSETUJUAN PEMERIKSAAN HIV/.test(T) || (!/^SURAT (KETERANGAN|PERNYATAAN|PENGANTAR)/.test(T) && /PERSETUJUAN\s*\/\s*PENOLAKAN|INFORMED CONSENT|TES HIV|PERSETUJUAN TINDAKAN/.test(X))) return { category: 'CON', reason: 'Persetujuan/penolakan tindakan klinis — dikelola DCMS (Permenkes 290/2008).' };
  if (/DALAM PERAWATAN|SKDP|SURAT KONTROL/.test(t) && /BPJS|SKDP|KLINIK|KONTROL/.test(t)) return { category: 'LINK', link: 'SKDP', reason: 'SKDP/surat kontrol sudah dikelola di Pendaftaran (Surat Kontrol/SKDP).' };
  if (/PERINTAH RAWAT INAP|SPRI/.test(T)) return { category: 'LINK', link: 'SPRI', reason: 'SPRI sudah dikelola di Pendaftaran (Surat Kontrol/SPRI).' };
  if (/PENGANTAR|KRONOLOGI|RUJUKAN|DECLARE LETTER/.test(T)) return { category: 'REF', reason: 'Korespondensi/pengantar ke pihak luar — wajib kontrol disclosure.' };
  if (/PERNYATAAN|PERMOHONAN/.test(T)) return { category: 'DEC', reason: 'Pernyataan/permohonan pasien atau wakil.' };
  if (/BERKUNJUNG|MENGURUS BPJS|KELAS PERAWATAN|PASIEN UMUM|FINGER ?PRINT/.test(T)) return { category: 'ADM', reason: 'Keterangan administratif berbasis transaksi SIMRS.' };
  if (/SEHAT|NARKOBA|DIAGNOS|DIRAWAT|ISTIRAHAT|DISABILITAS|CACAT|TATO|TINDIK|KELAHIRAN|KEMATIAN|JIWA|ISPA|ALAT BANTU|RESUME|RAWAT DARURAT|KETERANGAN DOKTER|MEDIS|HEALTH|MEDICAL/.test(t)) return { category: 'MED', reason: 'Keterangan medis — wajib validasi dokter berwenang.' };
  return { category: 'ADM', reason: 'Belum terklasifikasi pasti — tinjau substansi.' };
}

/* Atribut varian (bukan jenis baru): panel narkoba, spesialisasi, bahasa, unit */
export function variantOf(title, filename = '') {
  const s = `${title} ${filename}`.toUpperCase();
  const panel = s.match(/NARKOBA\s*(\d)\s*(ZAT)?/); const lang = /ENGLISH|INGGRIS/.test(s) ? 'en-US' : null;
  const klinik = s.match(/KLINIK\s+([A-Z &]+?)(\s{2,}|$)/);
  return { panel: panel ? Number(panel[1]) : null, locale: lang, specialty: klinik ? klinik[1].trim() : null };
}
