import { wlRoute, json, err } from '@/lib/wl-http';
import { body } from '@/lib/http';
import { WlError } from '@/lib/worklist';
import * as inv from '@/lib/inv';
import * as proc from '@/lib/inv-proc';
import * as dist from '@/lib/inv-dist';
import * as fm from '@/lib/inv-fm';
import * as depo from '@/lib/inv-depo';
import * as integ from '@/lib/inv-integrity';
import * as cost from '@/lib/inv-cost';
import * as epi from '@/lib/inv-epi';
import * as bcma from '@/lib/inv-bcma';
import * as machine from '@/lib/inv-machine';
import * as ekat from '@/lib/inv-ekat';
import * as integ2 from '@/lib/inv-integ';

/* SIM-Farmasi (v0.106.0): satu pintu API — GET ?view=… (baca) dan POST {action} (tulis). Hak akses diperiksa per tampilan/aksi di sini
   (golongan dapat dibatasi per menu svc.resep.*), penugasan lokasi diperiksa di lib/inv.js (assertLoc), dan pemisahan tugas di fungsi masing-masing. */
const M = inv.MENU;
const ALL = Object.values(M).filter(m => m !== M.bcma); // BCMA (perawat) hanya untuk tampilan/aksi BCMA — bukan pintu masuk ke dasbor/stok
const deny = (write) => new WlError(write ? 'Anda tidak memiliki kewenangan untuk aksi ini.' : 'Tidak memiliki hak akses ke fitur ini.', 403, { code: 'ACC-403' });
const guard = (can, write, ...menus) => { if (!menus.some(m => can(m, write ? 'write' : 'read'))) throw deny(write); };
const ip = ctx => ctx.ip || '';
const sp = req => new URL(req.url).searchParams;
const LOGI = [M.stok, M.gudang, M.pengadaan, M.mutu];

export const GET = wlRoute(async (req, ctx) => {
  const { user, can } = ctx, s = sp(req), view = s.get('view') || 'boot';
  const g = (...m) => guard(can, false, ...m);
  switch (view) {
    case 'boot': g(...ALL); return json(await inv.boot(user));
    case 'locations': g(...ALL); if (s.get('all') === '1') g(M.config); return json(await inv.locations(user, { all: s.get('all') === '1' }));
    case 'items': g(...ALL); return json({ rows: await inv.searchItems({ q: s.get('q') || '', kind: s.get('kind') || '' }) });
    case 'stock': g(...LOGI); return json(await inv.stockList({ loc: s.get('loc') || '', q: s.get('q') || '', filter: s.get('filter') || 'stok', kind: s.get('kind') || '', limit: s.get('limit'), offset: s.get('offset') }));
    case 'item': g(...LOGI, M.kft); return json(await inv.itemDetail(s.get('id')));
    case 'ledger': g(...LOGI); return json(await inv.cardLedger({ item: s.get('id'), loc: s.get('loc') || '', from: s.get('from') || '', to: s.get('to') || '', batch: s.get('batch') || '', kind: s.get('kind') || '', before: s.get('before') }));
    case 'opname': g(M.stok); return json({ rows: await inv.opnameList(s.get('loc')) });
    case 'suppliers': g(M.gudang, M.pengadaan, M.mutu); return json({ rows: await proc.listSuppliers({ q: s.get('q') || '', all: s.get('all') === '1' }) });
    case 'scores': g(M.pengadaan); return json({ rows: await proc.supplierScores() });
    case 'reorder': g(M.pengadaan); return json(await proc.reorderTable({ q: s.get('q') || '', only: s.get('only') || 'trigger' }));
    case 'prs': g(M.pengadaan); return json({ rows: await proc.listPr({ status: s.get('status') || '' }) });
    case 'pr': g(M.pengadaan); return json(await proc.getPr(s.get('id')));
    case 'pos': g(M.gudang, M.pengadaan); return json({ rows: await proc.listPo({ status: s.get('status') || '', supplier: s.get('supplier') || '', open: s.get('open') === '1' }) });
    case 'po': g(M.gudang, M.pengadaan); return json(await proc.getPo(s.get('id')));
    case 'receipts': g(M.gudang, M.pengadaan, M.mutu); return json({ rows: await proc.receiptList({}) });
    case 'receipt': g(M.gudang, M.pengadaan, M.mutu); return json(await proc.receiptDetail(s.get('id')));
    case 'quarantine': g(M.gudang, M.mutu, M.stok); return json({ rows: await proc.quarantineList() });
    case 'transfers': g(M.gudang, M.stok); return json({ rows: await dist.listTransfers({ status: s.get('status') || '', loc: s.get('loc') || '', open: s.get('open') === '1' }) });
    case 'transfer': g(M.gudang, M.stok); return json(await dist.getTransfer(s.get('id')));
    case 'batches': g(M.mutu); return json({ rows: await dist.searchBatches({ q: s.get('q') || '' }) });
    case 'recall_preview': g(M.mutu); return json(await dist.recallPreview((s.get('ids') || '').split(',')));
    case 'recalls': g(M.mutu); return json({ rows: await dist.listRecalls() });
    case 'recall': g(M.mutu); return json(await dist.getRecall(s.get('id')));
    case 'fm_list': g(M.kft, M.propose); return json({ rows: await fm.listProposals({ status: s.get('status') || '', mine: can(M.kft) ? null : user.id }) });
    case 'fm': g(M.kft, M.propose); return json(await fm.getProposal(s.get('id')));
    case 'fm_items': g(M.kft, M.stok); return json({ rows: await fm.formularyItems({ q: s.get('q') || '', filter: s.get('filter') || '' }) });
    case 'quality': g(M.mutu, M.pengadaan); return json(await inv.qualityDashboard());
    case 'audit': g(M.mutu); return json(await inv.auditList({ q: s.get('q') || '', entity: s.get('entity') || '', before: s.get('before') }));
    case 'audit_verify': g(M.mutu); return json(await inv.auditVerify());
    case 'admin': g(M.config); return json({ users: await inv.pharmacyUsers(), locations: (await inv.locations(user, { all: true })).rows, settings: await inv.getSettings() });
    case 'unit_cost': g(M.mutu, M.pengadaan); return json(await cost.unitCostReport({ days: s.get('days') }));
    case 'usage_list': g(M.stok, M.gudang); return json({ rows: await cost.listUsage({ loc: s.get('loc') || '', q: s.get('q') || '', days: s.get('days') }) });
    case 'epi_forecast': g(M.pengadaan, M.mutu, M.stok); return json(await epi.epiForecast({ horizon: s.get('horizon') }));
    case 'bcma_mode': g(M.bcma); return json({ mode: (await inv.getSettings()).bcma });
    case 'machines': { if (!can(M.serah, 'write')) g(M.config, M.mutu); const m = await machine.machines(); if (!can(M.config, 'read') && !can(M.mutu, 'read')) m.rows.forEach(r => { delete r.key_hint; }); return json(m); }
    case 'machine_cells': g(M.config); return json({ rows: await machine.cellList(s.get('id')) });
    case 'machine_jobs': if (!can(M.serah, 'write')) g(M.config, M.mutu); return json(await machine.jobList({ machine: s.get('machine') || '', status: s.get('status') || '' }));
    case 'ekat_status': g(M.config, M.pengadaan, M.mutu); return json(await ekat.ekatStatus());
    case 'ekat_search': g(M.config, M.pengadaan, M.kft); return json({ rows: await ekat.ekatSearch({ q: s.get('q') || '' }) });
    case 'ekat_items': { g(M.pengadaan, M.gudang); const ids = (s.get('ids') || '').split(',').filter(Boolean).slice(0, 100); return json({ rows: Object.fromEntries(await ekat.ekatForItems(ids.map(item_id => ({ item_id })))) }); }
    case 'integration': g(M.config, M.mutu); return json(await integ2.integrationStatus());
    case 'bcma_stats': g(M.mutu); return json({ stats: await bcma.stats(Number(s.get('days')) || 30), recent: await bcma.recentMismatches() });
    case 'anchors': g(M.mutu); await integ.ensureAnchor(); return json(await integ.anchorList(Number(s.get('limit')) || 30));
    case 'anchor_verify': g(M.mutu); return json(await integ.anchorVerify());
    case 'anchor_export': g(M.mutu); return new Response(await integ.anchorExport(), { headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': 'attachment; filename="jangkar-hash-farmasi.txt"' } });
    case 'depo_rules': g(M.config, M.mutu); return json(await depo.ruleAdmin());
    case 'dispense': g(M.serah, M.farmasi, 'svc.resep.etiket', 'svc.resep.telaah'); return json(await inv.dispensePreview(user, s.get('rx'), s.get('depo') || ''));
    default: return err('Tampilan tidak dikenal.', 400);
  }
}, [...ALL, M.bcma, 'svc.resep.etiket', 'svc.resep.telaah', 'svc.resep.racik']);

export const POST = wlRoute(async (req, ctx) => {
  const { user, can } = ctx, b = await body(req), a = b.action, w = (...m) => guard(can, true, ...m), at = ip(ctx);
  try {
    switch (a) {
      case 'settings_save': w(M.config); return json({ ok: true, settings: await inv.saveSettings(user, at, b) });
      case 'usage_record': w(M.stok, M.gudang); return json(await cost.recordUsage(user, at, b));
      case 'usage_void': w(M.stok, M.gudang); return json(await cost.voidUsage(user, at, b));
      case 'machine_save': w(M.config); return json({ ok: true, ...(await machine.machineSave(user, at, b)) });
      case 'machine_cells_save': w(M.config); return json(await machine.cellSave(user, at, b));
      case 'machine_job_create': w(M.serah, M.config); return json({ ok: true, ...(await machine.jobCreate(user, at, b)) });
      case 'machine_job_cancel': w(M.serah, M.config); return json(await machine.jobCancel(user, at, b));
      case 'ekat_import': w(M.config, M.pengadaan); return json({ ok: true, ...(await ekat.ekatImport(user, at, b)) });
      case 'ekat_sync': w(M.config, M.pengadaan); return json({ ok: true, ...(await ekat.ekatSync(user, at)) });
      case 'bcma_verify': w(M.bcma); return json(await bcma.verify(user, b));
      case 'anchor_now': w(M.mutu); return json(await integ.anchorNow(user, at));
      case 'anchor_compare': w(M.mutu); return json(await integ.anchorCompare(b.text));
      case 'depo_rule_save': w(M.config); return json(await depo.saveRule(user, at, b));
      case 'depo_rule_delete': w(M.config); return json(await depo.deleteRule(user, at, b));
      case 'depo_sim': w(M.config, M.mutu); return json(await depo.simulate(b));
      case 'location_save': w(M.config); return json({ ok: true, ...(await inv.saveLocation(user, at, b)) });
      case 'user_locations': w(M.config); return json(await inv.userLocations(user, at, b));
      case 'attr_save': w(M.stok, M.kft); return json(await inv.saveAttr(user, at, b));
      case 'par_save': w(M.stok); return json(await inv.savePar(user, at, b));
      case 'adjust': w(M.stok); return json(await inv.adjustStock(user, at, b, can));
      case 'opname': w(M.stok); return json(await inv.opnameSubmit(user, at, b));
      case 'signa_save': w('svc.resep.telaah', 'svc.resep.etiket'); return json(await inv.saveSignaFinal(user, at, b));
      case 'supplier_save': w(M.pengadaan); return json({ ok: true, ...(await proc.saveSupplier(user, at, b)) });
      case 'pr_create': w(M.pengadaan); return json({ ok: true, ...(await proc.createPr(user, at, b)) });
      case 'pr_rop': w(M.pengadaan); return json({ ok: true, ...(await proc.createPrFromRop(user, at)) });
      case 'pr_supplier': w(M.pengadaan); return json(await proc.prSetSupplier(user, at, b));
      case 'pr_split': w(M.pengadaan); return json(await proc.prSplit(user, at, b));
      case 'pr_decide': w(M.approve); return json(await proc.decidePr(user, at, b));
      case 'pr_convert': w(M.pengadaan); return json(await proc.convertPr(user, at, b.id));
      case 'po_save': w(M.pengadaan); return json({ ok: true, ...(await proc.savePo(user, at, b)) });
      case 'po_act': w(M.pengadaan, M.approve); return json(await proc.poAction(user, at, b, can));
      case 'receive': w(M.gudang); return json(await proc.receive(user, at, b));
      case 'quarantine_decide': w(M.mutu); return json(await proc.quarantineDecide(user, at, b));
      case 'transfer_create': w(M.gudang, M.stok); return json({ ok: true, ...(await dist.createTransfer(user, at, b)) });
      case 'transfer_par': w(M.gudang, M.stok); return json({ ok: true, ...(await dist.transferFromPar(user, at, b)) });
      case 'transfer_pick': w(M.gudang); return json(await dist.startPicking(user, at, b.id));
      case 'transfer_pack': w(M.gudang); return json(await dist.packTransfer(user, at, b.id));
      case 'transfer_ship': w(M.gudang); return json(await dist.shipTransfer(user, at, b));
      case 'transfer_receive': w(M.gudang, M.stok); return json(await dist.receiveTransfer(user, at, b));
      case 'transfer_resolve': w(M.gudang); return json(await dist.resolvePick(user, at, b));
      case 'transfer_cancel': w(M.gudang, M.stok); return json(await dist.cancelTransfer(user, at, b));
      case 'recall_start': w(M.mutu); return json(await dist.startRecall(user, at, b));
      case 'recall_close': w(M.mutu); return json(await dist.closeRecall(user, at, b));
      case 'fm_submit': w(M.propose, M.kft); return json({ ok: true, ...(await fm.submitProposal(user, at, b)) });
      case 'fm_advance': w(M.kft, M.propose); return json(await fm.fmAdvance(user, at, { ...b, can_kft: can(M.kft, 'write') }));
      case 'fm_vote': w(M.kft); return json(await fm.fmVote(user, at, b));
      case 'fm_decide': w(M.decide); return json(await fm.fmDecide(user, at, b));
      default: return err('Aksi tidak dikenal.', 400);
    }
  } catch (e) {
    // galat terstruktur dari fungsi database (INV-NEG, INV-SHORT, INV-TRF, …) → pesan ramah untuk pengguna
    const m = /(INV-[A-Z]+): ([^\n]*)/.exec(String(e?.message || ''));
    if (m && !(e instanceof WlError)) return err(m[2].trim(), 409, { code: m[1] });
    throw e;
  }
}, [...ALL, M.bcma, 'svc.resep.etiket', 'svc.resep.telaah']);
