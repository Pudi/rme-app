/* SIM-Farmasi — antarmuka mesin ATDPS/UDD (v0.107.0). Logika murni (tanpa DB) agar dapat diuji.
   Protokol sengaja generik (JSON lewat HTTPS) karena setiap vendor mesin (mis. pengemas dosis unit/ATDPS, lemari dispensing, UDD) memakai format sendiri:
   RME menyediakan "gerbang" — mesin atau middleware vendor menarik pekerjaan (GET) lalu melaporkan hasil (POST) dengan kunci API per mesin.
   Adaptor khusus vendor ditulis di sisi middleware vendor; RME tidak menyimpan kunci vendor mana pun. */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const KINDS = { ATDPS: 'ATDPS (pengemas dosis unit otomatis)', UDD: 'UDD (unit dose dispensing / lemari dispensing)' };
export const JOB_STATUS = { QUEUED: 'Antre', SENT: 'Diambil mesin', DONE: 'Selesai', PARTIAL: 'Sebagian', FAILED: 'Gagal', CANCELLED: 'Dibatalkan' };

export const keyHash = key => createHash('sha256').update(String(key || ''), 'utf8').digest('hex');
/* Kunci acak 256-bit; ditampilkan SEKALI saat dibuat, yang disimpan hanya hash-nya. */
export function newKey() {
  const key = `ihsm_${randomBytes(32).toString('base64url')}`;
  return { key, hash: keyHash(key), hint: key.slice(-6) };
}
export function keyMatches(key, hash) {
  if (!key || !hash || !/^[0-9a-f]{64}$/.test(hash)) return false;
  const a = Buffer.from(keyHash(key), 'hex'), b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
export const bearer = header => { const m = /^Bearer\s+(\S{20,200})$/i.exec(String(header || '').trim()); return m ? m[1] : ''; };

/* "kode;sel" per baris (pemisah ; , tab) → { rows: [{code, cell}], bad: [noBaris] } */
export function parseCells(text) {
  const rows = [], bad = [];
  String(text || '').split(/\r?\n/).forEach((ln, i) => {
    const s = ln.trim();
    if (!s || s.startsWith('#')) return;
    const [code, cell] = s.split(/[;,\t]/).map(x => x.trim());
    if (!code || !cell || cell.length > 30) bad.push(i + 1); else rows.push({ code: code.toUpperCase(), cell });
  });
  return { rows, bad };
}

/* Muatan pekerjaan untuk mesin. items: [{seq, item_id, code, name, qty, unit, signa}] ; cells: Map item_id → sel.
   Obat tanpa sel di mesin ini → `unmapped` (tetap dikirim tanpa sel; operator mengisi manual) dan muncul sebagai peringatan. */
export function buildJob({ machine, rx, patient, items = [], cells = new Map() }) {
  const lines = items.map((it, k) => ({
    seq: it.seq ?? k + 1, item_code: it.code || '', name: it.name, qty: Number(it.qty) || 0, unit: it.unit || '', signa: it.signa || '',
    cell: cells.get(it.item_id) || null,
  }));
  const unmapped = lines.filter(l => !l.cell).map(l => l.name);
  return {
    unmapped,
    payload: {
      protocol: 'ihs-dispense-job/1', machine: machine.code, kind: machine.kind,
      prescription: { number: rx.number, issued_at: rx.created_at || null },
      patient: { mrn: patient.mrn || '', name: patient.name || '', birth_date: patient.birth_date || null, sex: patient.sex || '', ward: patient.ward || '' },
      lines,
    },
  };
}

/* Hasil dari mesin: body { job_id, status?: 'DONE'|'FAILED', error?, lines: [{seq, qty_done, error?}] }.
   Status ditentukan dari angka, bukan percaya status kiriman: semua terpenuhi = DONE, sebagian = PARTIAL, tidak ada = FAILED. */
export function evaluateResult(payload, body) {
  const planned = new Map((payload?.lines || []).map(l => [l.seq, l]));
  const given = Array.isArray(body?.lines) ? body.lines : [];
  const out = [], problems = [];
  const seen = new Set();
  for (const g of given.slice(0, 200)) {
    const seq = Number(g.seq), p = planned.get(seq);
    if (!p) { problems.push(`Baris ${g.seq} tidak ada di pekerjaan.`); continue; }
    if (seen.has(seq)) { problems.push(`Baris ${seq} terkirim ganda.`); continue; }
    seen.add(seq);
    const done = Number(g.qty_done);
    if (!Number.isFinite(done) || done < 0) { problems.push(`Baris ${seq}: jumlah tidak valid.`); continue; }
    if (done > p.qty * 1.0001) problems.push(`Baris ${seq} (${p.name}): mesin melaporkan ${done} > rencana ${p.qty}.`);
    out.push({ seq, name: p.name, planned: p.qty, done, error: String(g.error || '').slice(0, 160) });
  }
  for (const [seq, p] of planned) if (!seen.has(seq)) out.push({ seq, name: p.name, planned: p.qty, done: 0, error: 'tidak dilaporkan' });
  out.sort((a, b) => a.seq - b.seq);
  const total = out.reduce((n, x) => n + x.planned, 0), got = out.reduce((n, x) => n + Math.min(x.done, x.planned), 0);
  let status = got <= 0 ? 'FAILED' : got + 1e-9 >= total && out.every(x => x.done >= x.planned) ? 'DONE' : 'PARTIAL';
  if (body?.status === 'FAILED' && got <= 0) status = 'FAILED';
  return { status, lines: out, problems, short: out.filter(x => x.done < x.planned).map(x => `${x.name} ${x.done}/${x.planned}`) };
}
