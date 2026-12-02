import { authed, json } from '@/lib/http';
import { searchConcepts } from '@/lib/cts';
import { clinicalForCode, effectiveFlags } from '@/lib/clinical';

/* Pencarian kode ICD-10 untuk form diagnosa klinis (hak: menu Diagnosa Klinis).
   ?q=diabetes → [{code, display, flags}]; ?code=E11 → satu kode + flag + diagnosa klinis yang sudah memuatnya. */
export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  if (sp.get('code')) {
    const code = sp.get('code');
    const [f, clinical] = await Promise.all([effectiveFlags('ICD10', [code]), clinicalForCode('ICD10', code)]);
    return json({ code, flags: f[code] || [], clinical });
  }
  const rows = await searchConcepts({ q: sp.get('q') || '', system: 'ICD10', status: 'active', limit: 12 });
  const f = await effectiveFlags('ICD10', rows.map(r => r.code));
  return json(rows.map(r => ({ code: r.code, display: r.display, kind: r.kind, matched_synonym: r.matched_synonym, flags: f[r.code] || [] })));
}, 'master.cts.icd10.clinical_dx');
