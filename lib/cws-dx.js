import 'server-only';
import { q, one } from './db';
import { WlError, authorizeEncounter } from './worklist';
import { writable, addDiagnosis, searchIcd } from './cws';
import { addProcedure, searchIcd9 } from './cws-soap';

/* Diagnosa & Tindakan (v0.95.0): satu form untuk diagnosa ICD-10 dan tindakan ICD-9-CM di EHR.
   - pencarian gabungan (master ICD-10, master ICD-9-CM, dan nama di Master Tindakan Healthcare Services),
   - riwayat diagnosa/tindakan kunjungan sebelumnya + salin ke kunjungan aktif (validasi sama seperti input biasa),
   - diagnosa/tindakan yang paling sering dipakai oleh pengguna yang sedang login.
   Penulisan tetap lewat addDiagnosis (lib/cws.js) dan addProcedure (lib/cws-soap.js) agar semua aturan validasi
   (kode di luar master wajib alasan, edit jenis kelamin/usia, duplikat) tidak terlewat. */
const txt = (v, n = 4000) => String(v ?? '').trim().slice(0, n);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROC = 'ICD-9-CM';

/* Nama tindakan di Master Tindakan RS (hcs.procedure) yang sudah dipetakan ke ICD-9-CM — hanya kode yang ada di master ICD-9-CM */
async function searchMasterTindakan(t) {
  return q(`SELECT x.code, c.display, p.name AS hint FROM hcs.procedure p CROSS JOIN LATERAL unnest(p.icd9cm) AS x(code)
      JOIN cts_concepts c ON c.system_code = 'ICD9CM' AND c.code = x.code AND c.status = 'active'
    WHERE p.is_active AND p.name ILIKE $1 ORDER BY p.sort_order, p.name, x.code LIMIT 12`, [`%${t.replace(/[%_]/g, '')}%`]).catch(() => []);
}

/* Pencarian gabungan: { diagnoses: [{code, display, src}], procedures: [{code, display, src, hint?}] } */
export async function searchDx(term, type = 'all') {
  const t = txt(term, 60);
  if (t.length < 2) return { diagnoses: [], procedures: [] };
  const [dx, px, mt] = await Promise.all([
    type === 'icd9' ? [] : searchIcd(t),
    type === 'icd10' ? [] : searchIcd9(t),
    type === 'icd10' ? [] : searchMasterTindakan(t),
  ]);
  // Hasil Master Tindakan (istilah RS) di depan; kode yang sama dari master ICD-9-CM digabung, bukan ditampilkan dua kali
  const seen = new Set(), procedures = [];
  for (const x of mt) if (!seen.has(x.code)) { seen.add(x.code); procedures.push({ code: x.code, display: x.display, src: 'Master Tindakan', hint: x.hint }); }
  for (const x of px) if (!seen.has(x.code)) { seen.add(x.code); procedures.push(x); }
  return { diagnoses: dx.map(x => ({ ...x, system: 'ICD-10' })), procedures: procedures.map(x => ({ ...x, system: PROC })) };
}

/* Yang paling sering dicatat pengguna ini (12 bulan terakhir, hanya catatan aktif; urut jumlah kunjungan lalu terbaru) */
export async function frequentDx(user, limit = 10) {
  const n = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 20);
  const rows = await q(`SELECT code_system, code, (array_agg(display ORDER BY created_at DESC))[1] AS display,
      count(DISTINCT encounter_id)::int AS n, max(created_at) AS last_at
    FROM cws.diagnosis WHERE recorded_by = $1 AND status = 'active' AND created_at > now() - interval '12 months'
    GROUP BY code_system, code ORDER BY n DESC, max(created_at) DESC, code LIMIT 200`, [user.id]);
  const cut = proc => rows.filter(r => (r.code_system === PROC) === proc).slice(0, n)
    .map(r => ({ code: r.code, display: r.display, n: r.n, last_at: r.last_at, system: proc ? PROC : 'ICD-10' }));
  return { diagnoses: cut(false), procedures: cut(true) };
}

/* Riwayat pasien: diagnosa & tindakan aktif di kunjungan-kunjungan sebelumnya, dikelompokkan per kunjungan (terbaru dulu) */
export async function dxHistory(user, encounterId, limit = 12) {
  const { e } = await authorizeEncounter(user, encounterId);
  const n = Math.min(Math.max(parseInt(limit, 10) || 12, 1), 30);
  const rows = await q(`WITH enc AS (
      SELECT en.encounter_id, COALESCE(en.period_start, en.created_at) AS at FROM reg.encounter en
      WHERE en.patient_id = $1 AND en.encounter_id <> $2 AND EXISTS (SELECT 1 FROM cws.diagnosis d WHERE d.encounter_id = en.encounter_id AND d.status = 'active')
      ORDER BY at DESC LIMIT ${n})
    SELECT d.id, d.encounter_id, d.code_system, d.code, d.display, d.rank, d.kind, d.created_at, u.nama AS recorded_by_name,
      en.encounter_number, en.encounter_class, enc.at, c.name AS clinic
    FROM enc JOIN reg.encounter en ON en.encounter_id = enc.encounter_id
      JOIN cws.diagnosis d ON d.encounter_id = en.encounter_id AND d.status = 'active'
      LEFT JOIN reg.clinic c ON c.code = en.service_type_code LEFT JOIN users u ON u.id = d.recorded_by
    ORDER BY enc.at DESC, (d.code_system = '${PROC}'), d.rank = 'primary' DESC, d.created_at`, [e.patient_id, encounterId]);
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.encounter_id)) by.set(r.encounter_id, { encounter_id: r.encounter_id, encounter_number: r.encounter_number, encounter_class: r.encounter_class, clinic: r.clinic, at: r.at, items: [] });
    by.get(r.encounter_id).items.push({ id: r.id, system: r.code_system === PROC ? PROC : 'ICD-10', code: r.code, display: r.display, rank: r.rank, kind: r.kind, recorded_by_name: r.recorded_by_name, created_at: r.created_at });
  }
  return { encounters: [...by.values()] };
}

/* Salin diagnosa/tindakan kunjungan sebelumnya ke kunjungan aktif. Setiap item melewati validasi yang sama dengan input biasa;
   hasilnya per item: added | skipped (mis. sudah ada) | confirm (perlu alasan klinis, mis. kode di luar master atau tak sesuai jenis kelamin/usia). */
export async function copyDx(user, encounterId, b) {
  const { e } = await writable(user, encounterId, { allowClosed: true });
  const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(x => String(x)).filter(x => UUID.test(x)))].slice(0, 40);
  if (!ids.length) throw new WlError('Pilih minimal satu diagnosa atau tindakan untuk disalin.');
  const [src, cur] = await Promise.all([
    q(`SELECT d.id, d.code_system, d.code, d.display, d.rank, en.encounter_number FROM cws.diagnosis d JOIN reg.encounter en ON en.encounter_id = d.encounter_id
       WHERE d.id = ANY($1::uuid[]) AND d.patient_id = $2 AND d.status = 'active' AND d.encounter_id <> $3`, [ids, e.patient_id, encounterId]),
    q(`SELECT code_system, code, rank FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active'`, [encounterId]),
  ]);
  const have = new Set(cur.map(x => `${x.code_system === PROC ? PROC : 'ICD-10'}:${x.code}`));
  let hasPrimary = cur.some(x => x.rank === 'primary' && x.code_system !== PROC);
  // urutan: diagnosa dulu (utama paling awal), tindakan kemudian; selebihnya mengikuti urutan pilihan
  const order = Object.fromEntries(ids.map((id, i) => [id, i]));
  src.sort((x, y) => (x.code_system === PROC) - (y.code_system === PROC) || (y.rank === 'primary') - (x.rank === 'primary') || order[x.id] - order[y.id]);
  const confirmEdit = !!b.confirm_edit, editReason = txt(b.edit_reason, 300);
  const added = [], skipped = [], confirm = [];
  const found = new Set(src.map(x => x.id));
  for (const id of ids) if (!found.has(id)) skipped.push({ id, reason: 'Data tidak ditemukan pada riwayat pasien ini.' });
  for (const s of src) {
    const isProc = s.code_system === PROC, key = `${isProc ? PROC : 'ICD-10'}:${s.code}`;
    const item = { id: s.id, code: s.code, display: s.display, system: isProc ? PROC : 'ICD-10' };
    if (have.has(key)) { skipped.push({ ...item, reason: 'Sudah tercatat pada kunjungan ini.' }); continue; }
    const note = `Disalin dari ${s.encounter_number}`;
    try {
      if (isProc) await addProcedure(user, encounterId, { code: s.code, display: s.display, note });
      else {
        const rank = s.rank === 'primary' && !hasPrimary ? 'primary' : 'secondary';
        await addDiagnosis(user, encounterId, { code: s.code, display: s.display, rank, note, confirm_edit: confirmEdit, edit_reason: editReason });
        if (rank === 'primary') hasPrimary = true;
      }
      have.add(key); added.push(item);
    } catch (er) {
      if (!(er instanceof WlError)) throw er;
      if (er.extra?.code === 'CWS-DX-EDIT') confirm.push({ ...item, message: er.message });
      else skipped.push({ ...item, reason: er.message });
    }
  }
  return { added, skipped, confirm };
}
