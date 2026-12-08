import { sakRoute, json, err, deny } from '@/lib/sak-http';
import { body } from '@/lib/http';
import { tx } from '@/lib/db';
import * as S from '@/lib/sak';

/* Evaluasi SAK — GET ?view=…, POST { action, … }. Semua akses ke data klinis bersifat read-only (BR-017). */
export const GET = sakRoute(async (req, { sc, user }) => {
  const sp = new URL(req.url).searchParams;
  const view = sp.get('view') || 'dashboard';
  const id = sp.get('id');
  const pid = Number(sp.get('period_id')) || null;
  switch (view) {
    case 'dashboard': return json({ ...(await S.dashboard(sc, { period_id: pid, type: sp.get('type') || '' })), me: perms(sc) });
    case 'sessions': return json({ sessions: await S.sessions(sc, { period_id: pid, type: sp.get('type') || '', status: sp.get('status') || '' }), periods: await S.periods(), units: sc.audit ? await S.sakUnits() : [], me: perms(sc) });
    case 'session': return json({ ...(await S.sessionDetail(sc, id)), me: perms(sc) });
    case 'sample': return json({ ...(await S.sampleDetail(sc, id)), me: perms(sc) });
    case 'verify': if (!sc.audit && !sc.approve) return deny(); return json(await S.verifySampling(id));
    case 'findings': return json({ findings: await S.findings(sc, { status: sp.get('status') || '', unit: sp.get('unit') || '', severity: sp.get('severity') || '', period_id: pid, overdue: sp.get('overdue') === '1' }),
      periods: await S.periods(), units: (await S.sakUnits()).filter(u => sc.inScope(u.key)), status: S.FINDING_STATUS, me: perms(sc) });
    case 'finding': return json({ ...(await S.findingDetail(sc, id)), roots: S.ROOT_CAUSES, status: S.FINDING_STATUS, me: perms(sc) });
    case 'instrument': {
      const versions = await S.instrumentOverview();
      const vid = Number(id) || versions.find(v => ['DRAFT', 'REVIEW'].includes(v.status))?.id || versions.find(v => v.status === 'PUBLISHED')?.id;
      return json({ versions, current: vid ? await S.instrumentOf(vid) : null, settings: await S.settings(), units: await S.sakUnits(), me: perms(sc) });
    }
    case 'users': if (!sc.rtl && !sc.audit && !sc.approve) return deny(); return json({ users: await S.userSearch(sp.get('q')) });
    case 'export': {
      if (!pid) return err('Pilih periode.', 400, { field: 'period_id' });
      const { csv, count } = await S.exportCsv(sc, { period_id: pid });
      await tx([S.alog(user.id, { entity: 'export', id: pid, action: 'EXPORT_AGGREGATE', after: { rows: count } })]);
      return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="evaluasi-sak-agregat-${pid}.csv"` } });
    }
    default: return err('Tampilan tidak dikenal.', 400);
  }
});

export const POST = sakRoute(async (req, { sc, user }) => {
  const b = await body(req);
  const A = sc.audit; const AP = sc.approve; const I = sc.instrument;
  switch (b.action) {
    case 'period_create': if (!A) return deny('Hanya auditor SAK yang dapat membuat periode.'); return json(await S.createPeriod(user, b));
    case 'session_create': if (!A) return deny('Hanya auditor SAK yang dapat membuat sesi.'); return json(await S.createSessions(user, b));
    case 'population_refresh': if (!A) return deny(); return json(await S.refreshPopulation(user, b.id));
    case 'sampling': if (!A) return deny(); return json(await S.runSampling(user, b.id, b));
    case 'replace': if (!A) return deny(); return json(await S.replaceSample(user, b.sample_id, b.reason));
    case 'rerun': if (!A) return deny(); return json(await S.rerunSample(user, b.sample_id));
    case 'answer': if (!A) return deny('Validasi indikator hanya oleh auditor SAK.'); return json(await S.answer(user, b.result_id, b));
    case 'bulk': if (!A) return deny(); return json(await S.bulkConfirm(user, b));
    case 'finalize': if (!A) return deny('Finalisasi hanya oleh auditor berwenang.'); return json(await S.finalize(user, b.id));
    case 'reopen': if (!AP) return deny('Pembukaan kembali hasil final hanya oleh approver.'); return json(await S.reopen(user, b.id, b.reason));
    case 'cancel': if (!A) return deny(); return json(await S.cancelSession(user, b.id, b.reason));
    case 'finding_create': if (!A && !AP && !sc.rtl) return deny(); return json(await S.createFinding(user, sc, b));
    case 'finding': return json(await S.updateFinding(user, sc, b.id, { ...b, action: b.sub }));
    case 'version_clone': if (!I) return deny('Hanya admin instrumen.'); return json(await S.cloneVersion(user, b.id));
    case 'indicator': if (!I) return deny('Hanya admin instrumen.'); return json(await S.updateIndicator(user, b.id, b));
    case 'version': if (!I && !AP) return deny(); return json(await S.versionAction(user, sc, b.id, { ...b, action: b.sub }));
    case 'setting': if (!I && !AP) return deny(); return json(await S.saveSetting(user, sc, b.key, b.value || {}));
    case 'unit': if (!I) return deny('Hanya admin instrumen.'); return json(await S.saveUnit(user, b.key, b));
    default: return err('Aksi tidak dikenal.', 400);
  }
});

function perms(sc) { return { audit: sc.audit, approve: sc.approve, instrument: sc.instrument, rtl: sc.rtl, all: sc.all, identity: sc.identity, sys: sc.sys }; }
