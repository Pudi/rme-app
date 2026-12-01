/* Impor paket pegawai & unit SIMRS (data/staff-seed.enc) saat build.
   - Golongan/role baru dari peran SIMRS (hak awal disalin dari golongan dasar, sekali saat dibuat).
   - Unit billing per instalasi → master unit (penempatan unit di Master User).
   - Pegawai → akun TANPA password (belum dapat login sampai diaktivasi admin). Akun yang sudah ada ditautkan, bukan digandakan.
   - Sekali per paket (seed_import_log), satu transaksi, kueri massal. */
import { pool, hashPassword } from './_db.mjs';
import { openPackage } from './_seedpkg.mjs';

const log = (...a) => console.log('[staff-seed]', ...a);
const db = pool();
if (!db) { log('DATABASE_URL belum diset, dilewati.'); process.exit(0); }
const { pkg, data: P, skip } = openPackage(new URL('../data/staff-seed.enc', import.meta.url));
if (skip) { log(`${skip}, impor dilewati.`); process.exit(0); }
if (P.format !== 'rme-staff-seed/1') { log('format paket tidak dikenal, dilewati.'); process.exit(0); }

const c = await db.connect();
const Q = (sql, params = []) => c.query(sql, params).then(r => r.rows);
const J = v => JSON.stringify(v);
const core = s => String(s || '').toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();
try {
  if ((await Q('SELECT 1 FROM seed_import_log WHERE payload_hash = $1', [pkg.hash])).length) { log(`paket ${pkg.hash.slice(0, 12)} sudah diimpor sebelumnya.`); process.exit(0); }
  const t0 = Date.now();
  await Q('BEGIN');
  // 1) golongan
  const have = new Map((await Q('SELECT id, kode FROM user_groups')).map(g => [g.kode, Number(g.id)]));
  let newGroups = 0;
  for (const g of P.groups) {
    if (have.has(g.kode)) continue;
    const [r] = await Q(`INSERT INTO user_groups (kode, nama, deskripsi, permissions, simrs_roles) VALUES ($1,$2,$3,'[]',$4) RETURNING id`, [g.kode, g.nama, g.deskripsi, g.simrs]);
    have.set(g.kode, Number(r.id)); newGroups++;
    if (g.base && have.has(g.base)) await Q(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT $1, menu_code, can_read, can_write FROM role_menu_permissions WHERE group_id = $2 ON CONFLICT DO NOTHING`, [r.id, have.get(g.base)]);
  }
  const roleBy = {}; for (const [n, k] of Object.entries(P.role_map)) (roleBy[k] ||= []).push(n);
  for (const [k, names] of Object.entries(roleBy)) if (have.has(k)) await Q(`UPDATE user_groups SET simrs_roles = (SELECT ARRAY(SELECT DISTINCT unnest(simrs_roles || $2::text[]) ORDER BY 1)) WHERE id = $1`, [have.get(k), names]);
  // 2) unit billing
  const un = await Q(`INSERT INTO units (kode, nama, jenis, instalasi, billing_unit_id)
    SELECT 'UB' || lpad(x.billing_id::text, 3, '0'), x.nama, x.jenis, x.instalasi, x.billing_id FROM jsonb_to_recordset($1::jsonb) AS x(billing_id int, nama text, jenis text, instalasi text)
    WHERE NOT EXISTS (SELECT 1 FROM units u WHERE u.billing_unit_id = x.billing_id) ON CONFLICT DO NOTHING RETURNING id`, [J(P.units)]);
  // 3) pegawai → akun
  const users = await Q('SELECT id, lower(username) AS u, nama, sdm_pegawai_id FROM users');
  const bySdm = new Map(users.filter(u => u.sdm_pegawai_id).map(u => [Number(u.sdm_pegawai_id), u]));
  const taken = new Set(users.map(u => u.u));
  const unlinked = users.filter(u => !u.sdm_pegawai_id).map(u => ({ ...u, c: ` ${core(u.nama)} ` }));
  const link = [], create = [];
  for (const s of P.staff) {
    if (bySdm.has(s.sdm_id)) { link.push({ id: Number(bySdm.get(s.sdm_id).id), ...s }); continue; }
    const k = core(s.nama);
    const m = k.length >= 8 ? unlinked.filter(u => u.c.includes(` ${k} `)) : [];
    if (m.length === 1 && !link.some(l => l.id === Number(m[0].id))) { link.push({ id: Number(m[0].id), ...s }); continue; }
    let name = s.username_base || 'pegawai', n = 1;
    while (taken.has(name)) name = `${s.username_base}${++n}`;
    taken.add(name); create.push({ ...s, username: name });
  }
  if (link.length) await Q(`UPDATE users u SET sdm_pegawai_id = x.sdm_id, billing_pegawai_id = x.billing_id, gelar_depan = x.gelar_depan, gelar_belakang = x.gelar_belakang,
      simrs_roles = ARRAY(SELECT jsonb_array_elements_text(x.roles)), updated_at = now()
    FROM jsonb_to_recordset($1::jsonb) AS x(id int, sdm_id int, billing_id int, gelar_depan text, gelar_belakang text, roles jsonb) WHERE u.id = x.id`, [J(link)]);
  const made = create.length ? await Q(`INSERT INTO users (username, nama, group_id, password_hash, active, sdm_pegawai_id, billing_pegawai_id, gelar_depan, gelar_belakang, simrs_roles)
    SELECT x.username, x.nama_tampil, g.id, NULL, true, x.sdm_id, x.billing_id, x.gelar_depan, x.gelar_belakang, ARRAY(SELECT jsonb_array_elements_text(x.roles))
    FROM jsonb_to_recordset($1::jsonb) AS x(username text, nama_tampil text, "group" text, sdm_id int, billing_id int, gelar_depan text, gelar_belakang text, roles jsonb)
    JOIN user_groups g ON g.kode = x."group" ON CONFLICT DO NOTHING RETURNING id`, [J(create)]) : [];
  // 4) aktivasi password default (hanya akun pegawai SIMRS yang BELUM punya password): wajib ganti saat login pertama
  let activated = 0;
  const act = P.activation;
  if (act?.default_password && act.default_password.length >= 6) {
    const days = Math.min(Math.max(Number(act.valid_days) || 7, 1), 30);
    // satu hash untuk semua akun: password awalnya memang sama & wajib diganti; menghindari ribuan scrypt saat build
    const r = await Q(`UPDATE users SET password_hash = $1, must_change = true, temp_password_expires = now() + make_interval(days => $2), updated_at = now()
      WHERE password_hash IS NULL AND active AND sdm_pegawai_id = ANY($3::int[]) RETURNING id, username`, [hashPassword(act.default_password), days, P.staff.map(x => x.sdm_id)]);
    activated = r.length;
    if (r.length) await Q(`INSERT INTO login_log (user_id, username, method, success, event_type, status, reason)
      SELECT x.id, x.username, 'ADMIN', true, 'ACCOUNT_ACTIVATED_DEFAULT', 'SUCCESS', $2 FROM jsonb_to_recordset($1::jsonb) AS x(id int, username text)`,
      [J(r), `aktivasi massal password default saat impor pegawai SIMRS (berlaku ${days} hari, wajib ganti)`]);
  }
  const sum = { golongan_baru: newGroups, unit_baru: un.length, akun_baru: made.length, akun_ditautkan: link.length, akun_diaktivasi: activated };
  await Q(`INSERT INTO notifications (user_id, level, title, message) VALUES (NULL, 'info', 'Impor pegawai & unit SIMRS', $1)`,
    [`${made.length} akun pegawai dibuat, ${activated} diaktivasi dengan password default (wajib ganti saat login pertama), ${link.length} akun ditautkan, ${newGroups} golongan baru, ${un.length} unit baru. Tinjau golongan "Superadmin SIMRS" & hak golongan baru di menu Golongan/Role.`]);
  await Q('INSERT INTO seed_import_log (payload_hash, kind, summary) VALUES ($1, $2, $3)', [pkg.hash, 'staff', J(sum)]);
  await Q('COMMIT');
  log(`selesai ${Math.round((Date.now() - t0) / 100) / 10} dtk: ${made.length} akun baru, ${activated} diaktivasi, ${link.length} ditautkan, ${newGroups} golongan baru, ${un.length} unit baru`);
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  console.error('[staff-seed] GAGAL, seluruh impor dibatalkan (tidak ada perubahan):', e.message);
} finally { c.release(); await db.end(); }
