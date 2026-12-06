import { mppRoute, json, err } from '@/lib/mpp-http';
import { body } from '@/lib/http';
import { q, one, tx } from '@/lib/db';
import { auditQ, settings } from '@/lib/mpp';

const txt = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
const CARE = ['inpatient', 'icu', 'hcu', 'nicu', 'picu', 'isolation', 'maternity', 'perinatology', 'observation'];

/* Konfigurasi MPP (Master Configuration): Expected LOS terversi, kriteria skrining, checklist klaim, kategori hambatan, ambang.
   Prinsip BR-005/006: target diganti dengan VERSI BARU (histori perhitungan lama tetap dapat ditelusuri), tidak dihapus. */
export const GET = mppRoute(async () => {
  const [cfg, targets, criteria, claims, barriers, cps] = await Promise.all([
    settings(),
    q(`SELECT t.*, u.nama AS created_by_name FROM mpp.los_target t LEFT JOIN users u ON u.id = t.created_by ORDER BY t.scope, t.code, t.version DESC`),
    q('SELECT * FROM mpp.screening_criterion ORDER BY sort, code'),
    q('SELECT * FROM mpp.claim_item_def ORDER BY sort, code'),
    q('SELECT * FROM mpp.barrier_category ORDER BY sort, code'),
    q(`SELECT code, name, version, target_los, icd10_codes FROM cws.pathway WHERE status = 'active' ORDER BY code`),
  ]);
  return json({ settings: cfg, targets, criteria, claims, barriers, pathways: cps, care_types: CARE });
}, ['svc.mpp.config']);

export const POST = mppRoute(async (req, { user }) => {
  const b = await body(req);
  switch (b.kind) {
    case 'setting': {
      const key = ['screening', 'los', 'task'].includes(b.key) ? b.key : null;
      if (!key) return err('Pengaturan tidak dikenal.', 400);
      const cur = await one('SELECT value, version FROM mpp.setting WHERE key = $1', [key]);
      const v = b.value || {};
      const value = key === 'screening' ? { medium: num(v.medium, 1, 50, 3), high: num(v.high, 1, 60, 6), overdue_hours: num(v.overdue_hours, 1, 240, 24) }
        : key === 'los' ? { method: v.method === 'HOURS' ? 'HOURS' : 'MIDNIGHT', warn_pct: num(v.warn_pct, 50, 100, 80), escalate_days: num(v.escalate_days, 1, 30, 2), default_los: num(v.default_los, 1, 60, 5) }
        : { default_due_hours: num(v.default_due_hours, 1, 240, 24) };
      if (key === 'screening' && value.high <= value.medium) return err('Ambang risiko TINGGI harus lebih besar dari ambang SEDANG.', 400, { field: 'high' });
      await tx([[`INSERT INTO mpp.setting (key, value, version, updated_by) VALUES ($1,$2,1,$3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, version = mpp.setting.version + 1, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [key, JSON.stringify(value), user.id]], auditQ(user.id, 'CONFIG_SETTING', 'setting', key, null, cur ? { ...cur.value, version: cur.version } : null, value)]);
      return json({ ok: true });
    }
    case 'target': {
      const scope = ['ICD', 'CARE', 'DEFAULT'].includes(b.scope) ? b.scope : 'ICD';
      const code = txt(b.code, 40).toUpperCase().replace(/\s+/g, '-');
      const label = txt(b.label, 160);
      const los = num(b.expected_los, 1, 365, 0);
      if (!code || !label || !los) return err('Kode, nama, dan Expected LOS wajib diisi.', 400, { field: !code ? 'code' : !label ? 'label' : 'expected_los' });
      const icd = scope === 'ICD' ? String(b.icd_prefixes || '').split(/[\s,;]+/).map(s => s.trim().toUpperCase()).filter(Boolean).slice(0, 40) : [];
      const care = scope === 'CARE' ? (Array.isArray(b.care_types) ? b.care_types : []).filter(c => CARE.includes(c)) : [];
      if (scope === 'ICD' && !icd.length) return err('Isi minimal satu awalan kode ICD-10 (mis. J18).', 400, { field: 'icd_prefixes' });
      if (scope === 'CARE' && !care.length) return err('Pilih minimal satu jenis perawatan.', 400, { field: 'care_types' });
      const from = /^\d{4}-\d{2}-\d{2}$/.test(b.effective_from || '') ? b.effective_from : new Date().toISOString().slice(0, 10);
      const prev = await one('SELECT * FROM mpp.los_target WHERE code = $1 ORDER BY version DESC LIMIT 1', [code]);
      const version = prev ? prev.version + 1 : 1;
      const qs = [];
      // Versi lama tetap tersimpan (histori), berakhir sehari sebelum versi baru berlaku
      if (prev) qs.push([`UPDATE mpp.los_target SET effective_to = ($2::date - 1) WHERE code = $1 AND (effective_to IS NULL OR effective_to >= $2::date) AND version < $3`, [code, from, version]]);
      qs.push([`INSERT INTO mpp.los_target (code, label, scope, icd_prefixes, care_types, expected_los, source, version, effective_from, verified, note, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [code, label, scope, icd, care, los, txt(b.source, 120) || 'Kebijakan internal RS', version, from, !!b.verified, txt(b.note, 500), user.id]]);
      qs.push(auditQ(user.id, prev ? 'CONFIG_TARGET_VERSION' : 'CONFIG_TARGET_ADD', 'los_target', `${code}:v${version}`, null, prev ? { expected_los: prev.expected_los, version: prev.version } : null, { expected_los: los, version, effective_from: from }));
      await tx(qs);
      return json({ ok: true, version });
    }
    case 'target_toggle': {
      const t = await one('SELECT * FROM mpp.los_target WHERE id = $1', [b.id]);
      if (!t) return err('Target tidak ditemukan.', 404);
      await tx([['UPDATE mpp.los_target SET is_active = $2 WHERE id = $1', [t.id, !!b.is_active]], auditQ(user.id, 'CONFIG_TARGET_TOGGLE', 'los_target', `${t.code}:v${t.version}`, null, { is_active: t.is_active }, { is_active: !!b.is_active })]);
      return json({ ok: true });
    }
    case 'criterion': {
      const code = txt(b.code, 30).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      if (!code) return err('Kode kriteria wajib diisi.', 400, { field: 'code' });
      const cur = await one('SELECT * FROM mpp.screening_criterion WHERE code = $1', [code]);
      const label = txt(b.label, 160) || cur?.label;
      if (!label) return err('Nama kriteria wajib diisi.', 400, { field: 'label' });
      const params = cur?.kind === 'AUTO' && b.params && typeof b.params === 'object' ? b.params : cur?.params || {};
      await tx([[`INSERT INTO mpp.screening_criterion (code, label, domain, kind, weight, params, description, is_active, sort) VALUES ($1,$2,$3,'MANUAL',$4,$5,$6,$7,$8)
          ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, domain = EXCLUDED.domain, weight = EXCLUDED.weight, params = $5, description = EXCLUDED.description, is_active = EXCLUDED.is_active, updated_at = now()`,
        [code, label, txt(b.domain, 20) || cur?.domain || 'KLINIS', num(b.weight, 0, 10, cur?.weight ?? 1), JSON.stringify(params), txt(b.description, 500) || cur?.description || '', b.is_active !== false, cur?.sort ?? 500]],
        // perubahan kriteria = versi rule skrining baru
        [`UPDATE mpp.setting SET version = version + 1, updated_by = $1, updated_at = now() WHERE key = 'screening'`, [user.id]],
        auditQ(user.id, cur ? 'CONFIG_CRITERION_UPDATE' : 'CONFIG_CRITERION_ADD', 'criterion', code, null, cur ? { weight: cur.weight, is_active: cur.is_active, params: cur.params } : null, { weight: b.weight, is_active: b.is_active !== false, params })]);
      return json({ ok: true });
    }
    case 'claim_item': {
      const code = txt(b.code, 30).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      if (!code) return err('Kode item wajib diisi.', 400, { field: 'code' });
      const cur = await one('SELECT * FROM mpp.claim_item_def WHERE code = $1', [code]);
      const label = txt(b.label, 160) || cur?.label;
      if (!label) return err('Nama item wajib diisi.', 400, { field: 'label' });
      await tx([[`INSERT INTO mpp.claim_item_def (code, label, owner, required, payer_scope, is_active, sort) VALUES ($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, owner = EXCLUDED.owner, required = EXCLUDED.required, payer_scope = EXCLUDED.payer_scope, is_active = EXCLUDED.is_active`,
        [code, label, txt(b.owner, 60) || cur?.owner || '', b.required !== false, b.payer_scope === 'JKN' ? 'JKN' : 'ALL', b.is_active !== false, cur?.sort ?? 500]],
        auditQ(user.id, cur ? 'CONFIG_CLAIM_UPDATE' : 'CONFIG_CLAIM_ADD', 'claim_item', code, null, cur ? { required: cur.required, is_active: cur.is_active } : null, { required: b.required !== false, is_active: b.is_active !== false })]);
      return json({ ok: true });
    }
    case 'barrier_cat': {
      const code = txt(b.code, 30).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      const label = txt(b.label, 160);
      if (!code || !label) return err('Kode dan nama kategori wajib diisi.', 400, { field: !code ? 'code' : 'label' });
      await tx([[`INSERT INTO mpp.barrier_category (code, label, owner_hint, is_discharge, is_active, sort) VALUES ($1,$2,$3,$4,$5,500)
          ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, owner_hint = EXCLUDED.owner_hint, is_discharge = EXCLUDED.is_discharge, is_active = EXCLUDED.is_active`,
        [code, label, txt(b.owner_hint, 80), !!b.is_discharge, b.is_active !== false]], auditQ(user.id, 'CONFIG_BARRIER_CAT', 'barrier_cat', code, null, null, { label, is_active: b.is_active !== false })]);
      return json({ ok: true });
    }
    default: return err('Jenis konfigurasi tidak dikenal.', 400);
  }
}, ['svc.mpp.config']);
