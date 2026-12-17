import 'server-only';
import { q, one, tx } from './db';
import { auditQ, bad, txt } from './inv';

/* Jangkar hash harian (v0.107.0): ringkasan kepala rantai audit + buku besar stok disimpan sekali sehari di inv.anchor (append-only, berantai).
   Penghapusan/perubahan catatan lama — walau lewat akses langsung ke tabel — membuat verifikasi gagal. Agar menjadi WORM sejati, salin hash jangkar ke
   penyimpanan luar (cetak, surel Komite Mutu, atau arsip tak dapat diubah): endpoint ekspor menyediakan teksnya, dan `anchorCompare` memeriksa salinan itu. */
export async function ensureAnchor() {
  try {
    const has = await one(`SELECT 1 AS x FROM inv.anchor WHERE day = (now() AT TIME ZONE 'Asia/Jakarta')::date`);
    if (!has) await one(`SELECT inv.anchor_now(NULL, 'AUTO', 'Otomatis (pemakaian pertama hari ini)')`);
  } catch { /* jangkar tidak boleh menggagalkan layar utama */ }
}
export async function anchorList(limit = 30) {
  const rows = await q(`SELECT a.id, a.day::text AS day, a.at, a.audit_id, a.audit_count, a.ledger_id, a.ledger_count, a.source, a.anchor_hash, a.prev_hash, a.audit_hash, a.ledger_digest, a.note, u.nama AS actor_name
    FROM inv.anchor a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT $1`, [Math.min(400, Math.max(1, Number(limit) || 30))]);
  const total = await one('SELECT count(*)::int AS n FROM inv.anchor');
  return { rows, total: total?.n || 0 };
}
export async function anchorVerify() {
  const r = await one('SELECT checked, broken_id, reason FROM inv.anchor_verify()');
  return { checked: Number(r?.checked || 0), ok: !r?.broken_id, broken_id: r?.broken_id ? Number(r.broken_id) : null, reason: r?.reason || null };
}
export async function anchorNow(user, ip, source = 'MANUAL') {
  const before = await one(`SELECT 1 AS x FROM inv.anchor WHERE day = (now() AT TIME ZONE 'Asia/Jakarta')::date`);
  if (before) throw bad('Jangkar hari ini sudah dibuat (satu jangkar per hari).', null, 409, 'INV-ANCHOR');
  const a = await one(`SELECT a.anchor_hash, a.day::text AS day FROM inv.anchor_now($1, $2, $3) a`, [user?.id ?? null, source, user ? `Manual oleh ${txt(user.nama, 80)}` : 'Otomatis']);
  await tx([auditQ(user, ip, 'ANCHOR', 'anchor', a.day, null, { hash: a.anchor_hash.slice(0, 16) }, 'Jangkar hash harian')]);
  return { ok: true, day: a.day, hash: a.anchor_hash };
}
/* Teks ekspor: satu baris per jangkar (hari, hash) — mudah dicetak/disalin ke arsip luar */
export async function anchorExport() {
  const { rows } = await anchorList(400);
  const lines = rows.slice().reverse().map(r => `${r.day}  ${r.anchor_hash}  audit#${r.audit_id ?? 0}  ledger#${r.ledger_id}`);
  return `SIM-Farmasi RSUD R.T. Notopuro — jangkar hash harian\n${new Date().toISOString()}\n\n${lines.join('\n')}\n`;
}
/* Bandingkan salinan luar: "tanggal  hash" (atau hanya hash) terhadap jangkar tersimpan */
export async function anchorCompare(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 500)) {
    const m = /(?:(\d{4}-\d{2}-\d{2})\s+)?([0-9a-f]{64})/i.exec(line);
    if (!m) continue;
    const hash = m[2].toLowerCase();
    const row = m[1] ? await one('SELECT anchor_hash FROM inv.anchor WHERE day = $1', [m[1]]) : await one('SELECT day::text AS day, anchor_hash FROM inv.anchor WHERE anchor_hash = $1', [hash]);
    out.push({ day: m[1] || row?.day || '', hash: hash.slice(0, 16), match: !!row && row.anchor_hash === hash, found: !!row });
  }
  return { checked: out.length, mismatch: out.filter(x => !x.match).length, rows: out };
}
