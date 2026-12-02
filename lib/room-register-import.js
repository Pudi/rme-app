/* Impor register ruangan ke database dalam SATU transaksi (pg Client), berbasis himpunan (jsonb_to_recordset) agar cepat di Neon.
   Aditif & idempoten: gedung/lantai/bangsal/kamar yang sudah ada tidak ditimpa; register ruang (rwm.space) disinkronkan per kode;
   bed hanya dibuat untuk kamar yang baru dibuat; tidak ada penghapusan. */
const J = v => JSON.stringify(v);

export async function importRoomRegister(client, plan, { actorId = null, hash = '', fileName = '', createUnits = true } = {}) {
  const Q = (sql, p = []) => client.query(sql, p).then(r => r.rows);
  const t0 = Date.now();
  await Q('BEGIN');
  try {
    // 1) Gedung (kode Gxx) & lantai
    const bNew = await Q(`INSERT INTO rwm.building (code, name, sort_order)
      SELECT x.code, left(x.name, 120), x.ord FROM jsonb_to_recordset($1::jsonb) AS x(code text, name text, ord int)
      ON CONFLICT (code) DO NOTHING RETURNING code`, [J(plan.buildings.map((b, i) => ({ code: b.code, name: b.name, ord: 100 + i })))]);
    const fNew = await Q(`INSERT INTO rwm.floor (building_id, level, name)
      SELECT b.building_id, x.level, 'Lantai ' || x.level FROM jsonb_to_recordset($1::jsonb) AS x(building text, level int)
      JOIN rwm.building b ON b.code = x.building ON CONFLICT (building_id, level) DO NOTHING RETURNING floor_id`, [J(plan.floors)]);

    // 2) Unit/Instalasi dari jabatan PJ: pakai unit yang sudah ada (nama sama), selain itu buat baru
    const existing = await Q('SELECT id, kode, nama FROM units');
    const byName = new Map(existing.map(u => [u.nama.trim().toLowerCase(), u]));
    const byKode = new Map(existing.map(u => [u.kode, u]));
    const toCreate = [];
    for (const u of plan.units) {
      const ex = byName.get(u.nama.trim().toLowerCase());
      if (ex) { u.id = ex.id; u.kode = ex.kode; continue; }
      let k = u.kode, n = 2; while (byKode.has(k)) k = `${u.kode.slice(0, 13)}${n++}`;
      u.kode = k; byKode.set(k, u); toCreate.push(u);
    }
    if (!createUnits) toCreate.length = 0;
    if (toCreate.length) {
      const made = await Q(`INSERT INTO units (kode, nama, jenis, instalasi)
        SELECT x.kode, x.nama, x.jenis, x.instalasi FROM jsonb_to_recordset($1::jsonb) AS x(kode text, nama text, jenis text, instalasi text)
        ON CONFLICT (kode) DO NOTHING RETURNING id, kode`, [J(toCreate.map(({ kode, nama, jenis, instalasi }) => ({ kode, nama, jenis, instalasi })))]);
      const ids = new Map(made.map(r => [r.kode, r.id]));
      for (const u of toCreate) u.id = ids.get(u.kode);
    }
    const unitId = new Map(plan.units.map(u => [u.key, u.id]));

    // 3) Register ruang: sinkron per kode (nama, gedung/lantai, PJ, unit, kategori); tautan kamar & catatan tidak diubah
    const sp = await Q(`INSERT INTO rwm.space (code, building_id, floor_id, name, pj_title, unit_id, category, flags, source_row)
      SELECT x.code, f.building_id, f.floor_id, x.name, x.pj, x.unit_id, x.category, x.flags, x.row
      FROM jsonb_to_recordset($1::jsonb) AS x(code text, building text, level int, name text, pj text, unit_id int, category text, flags text[], row int)
      JOIN rwm.building b ON b.code = x.building JOIN rwm.floor f ON f.building_id = b.building_id AND f.level = x.level
      ON CONFLICT (code) DO UPDATE SET building_id = EXCLUDED.building_id, floor_id = EXCLUDED.floor_id, name = EXCLUDED.name, pj_title = EXCLUDED.pj_title,
        unit_id = EXCLUDED.unit_id, category = EXCLUDED.category, flags = EXCLUDED.flags, source_row = EXCLUDED.source_row, updated_at = now()
      RETURNING (xmax = 0) AS inserted`,
      [J(plan.spaces.map(s => ({ code: s.code, building: s.building, level: s.level, name: s.name, pj: s.pj, unit_id: unitId.get(s.unitKey) ?? null, category: s.category, flags: s.flags, row: s.row })))]);

    // 4) Bangsal usulan yang dipilih (belum terverifikasi fisik → go-live gate tetap berlaku)
    const wards = plan.wards.filter(w => w.include !== false && w.rooms.length);
    let wNew = [], rNew = [], beds = 0, linked = 0;
    if (wards.length) {
      wNew = await Q(`INSERT INTO rwm.ward (floor_id, code, name, care_type, class_code, unit_id, notes)
        SELECT f.floor_id, x.code, x.name, x.care_type, x.class_code, x.unit_id, 'Dibuat dari impor register ruangan — wajib verifikasi fisik'
        FROM jsonb_to_recordset($1::jsonb) AS x(code text, name text, building text, level int, care_type text, class_code text, unit_id int)
        JOIN rwm.building b ON b.code = x.building JOIN rwm.floor f ON f.building_id = b.building_id AND f.level = x.level
        ON CONFLICT (code) DO NOTHING RETURNING ward_id`,
        [J(wards.map(w => ({ code: w.code, name: w.name, building: w.building, level: w.level, care_type: w.care_type, class_code: w.class_code, unit_id: unitId.get(w.unitKey) ?? null })))]);
      await Q(`UPDATE rwm.ward w SET unit_id = x.unit_id FROM jsonb_to_recordset($1::jsonb) AS x(code text, unit_id int) WHERE w.code = x.code AND w.unit_id IS NULL AND x.unit_id IS NOT NULL`,
        [J(wards.map(w => ({ code: w.code, unit_id: unitId.get(w.unitKey) ?? null })))]);
      // 5) Kamar: hanya untuk ruang yang belum tertaut ke kamar
      const rooms = wards.flatMap(w => w.rooms.map((r, i) => ({ ward: w.code, space: r.space, code: r.code, name: r.name, class_code: r.class_code, beds: w.beds, ord: i + 1,
        isolation: w.care_type === 'isolation' ? 'contact' : 'none' })));
      rNew = await Q(`WITH x AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(ward text, space text, code text, name text, class_code text, beds int, ord int, isolation text))
        INSERT INTO rwm.room (ward_id, code, name, class_code, isolation, sort_order)
        SELECT w.ward_id, x.code, x.name, x.class_code, x.isolation, x.ord FROM x JOIN rwm.ward w ON w.code = x.ward
        JOIN rwm.space s ON s.code = x.space WHERE s.room_id IS NULL
        ON CONFLICT (ward_id, code) DO NOTHING RETURNING room_id, ward_id, code`, [J(rooms)]);
      // tautkan ruang register ↔ kamar (baru maupun yang sudah ada dengan kode sama di bangsal tsb.)
      linked = (await Q(`UPDATE rwm.space s SET room_id = r.room_id, updated_at = now()
        FROM jsonb_to_recordset($1::jsonb) AS x(ward text, space text, code text) JOIN rwm.ward w ON w.code = x.ward
        JOIN rwm.room r ON r.ward_id = w.ward_id AND r.code = x.code
        WHERE s.code = x.space AND s.room_id IS NULL RETURNING s.space_id`, [J(rooms)])).length;
      // 6) Bed usulan untuk kamar yang baru dibuat: A, B, C … (label <kamar>-<bed>)
      const per = new Map(rooms.map(r => [`${r.ward}|${r.code}`, r.beds]));
      const wardCode = new Map((await Q('SELECT ward_id, code FROM rwm.ward WHERE ward_id = ANY($1::uuid[])', [[...new Set(rNew.map(r => r.ward_id))]])).map(w => [w.ward_id, w.code]));
      const bedRows = rNew.map(r => ({ room_id: r.room_id, code: r.code, n: Math.max(0, Math.min(12, per.get(`${wardCode.get(r.ward_id)}|${r.code}`) ?? 0)) })).filter(r => r.n > 0);
      if (bedRows.length) beds = (await Q(`INSERT INTO rwm.bed (room_id, code, label, sort_order)
        SELECT x.room_id, chr(64 + g), left(x.code || '-' || chr(64 + g), 40), g - 1 FROM jsonb_to_recordset($1::jsonb) AS x(room_id uuid, code text, n int)
        CROSS JOIN LATERAL generate_series(1, x.n) g ON CONFLICT (room_id, code) DO NOTHING RETURNING bed_id`, [J(bedRows)])).length;
    }
    const summary = {
      gedung_baru: bNew.length, lantai_baru: fNew.length, unit_baru: toCreate.filter(u => u.id).length, unit_cocok: plan.units.filter(u => u.id).length - toCreate.filter(u => u.id).length, unit_dilewati: plan.units.filter(u => !u.id).length,
      ruang_baru: sp.filter(r => r.inserted).length, ruang_diperbarui: sp.filter(r => !r.inserted).length,
      bangsal_baru: wNew.length, kamar_baru: rNew.length, kamar_tertaut: linked, bed_baru: beds,
    };
    const [imp] = await Q(`INSERT INTO rwm.register_import (hash, file_name, summary, actor_id) VALUES ($1,$2,$3,$4) RETURNING import_id`, [hash, String(fileName).slice(0, 200), J(summary), actorId]);
    await Q(`INSERT INTO rwm.audit_event (actor_id, action, entity, entity_id, detail) VALUES ($1, 'REGISTER_IMPORT', 'register', $2, $3)`, [actorId, imp.import_id, J({ ...summary, hash: hash.slice(0, 16), file: fileName })]);
    await Q('COMMIT');
    return { summary, ms: Date.now() - t0 };
  } catch (e) { await Q('ROLLBACK').catch(() => {}); throw e; }
}
