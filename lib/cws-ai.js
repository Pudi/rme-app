import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { q } from './db';
import { workspace } from './cws';
import { WlError } from './worklist';
import { NEWS2_LEVEL } from './ews';

/* AI Assistant klinis (blueprint 8.4): hanya menghasilkan DRAF untuk ditinjau PPA — tidak pernah menyimpan/menandatangani sendiri.
   Dengan ANTHROPIC_API_KEY memakai Claude; tanpa kunci memakai ringkasan berbasis aturan. Data dikirim tanpa nama/NIK/No. RM. */
const MODEL = 'claude-opus-5-5';
const KINDS = {
  summary: 'Ringkasan klinis singkat episode ini untuk serah terima (SBAR): kondisi terkini, tren TTV/NEWS2, hasil penunjang bermakna, terapi berjalan, hal yang perlu ditindaklanjuti.',
  cppt: 'Draf CPPT format SOAP berdasarkan data objektif yang tersedia. Bagian S hanya berisi hal yang tercatat; jangan mengarang keluhan. Kembalikan dengan judul baris "S:", "O:", "A:", "P:".',
  discharge: 'Draf ringkasan pulang (resume medis): diagnosa, tindakan/pemeriksaan penting, terapi pulang, kondisi saat pulang, instruksi & tanda bahaya, rencana kontrol.',
};
const SYSTEM = `Anda adalah asisten dokumentasi klinis di RSUD (Indonesia). Tulis dalam Bahasa Indonesia baku, ringkas, terstruktur.
Gunakan HANYA data yang diberikan; jika data tidak ada tulis "belum tercatat". Jangan membuat diagnosis atau dosis baru — ajukan sebagai pertimbangan bertanda "(pertimbangkan)".
Keluaran adalah DRAF yang wajib ditinjau dan ditandatangani PPA yang berwenang.`;

function facts(w) {
  const v = w.vitals.slice(0, 6).map(x => `${new Date(x.measured_at).toISOString().slice(0, 16)} TD ${x.sbp ?? '-'}/${x.dbp ?? '-'} N ${x.hr ?? '-'} RR ${x.rr ?? '-'} S ${x.temp ?? '-'} SpO2 ${x.spo2 ?? '-'}${x.o2_supplement ? '(O2)' : ''} ACVPU ${x.consciousness ?? '-'} NEWS2 ${x.ews_score ?? '-'}`);
  const res = w.orders.flatMap(o => o.items.filter(i => i.result && i.result.status !== 'preliminary').map(i => `${i.name}: ${i.result.value_num ?? i.result.value_text ?? (i.result.report_text || '').slice(0, 300)} ${i.result.unit || ''} ${i.result.flag && i.result.flag !== 'N' ? `[${i.result.flag}]` : ''}`));
  const pend = w.orders.filter(o => ['ordered', 'accepted', 'in_progress'].includes(o.status)).map(o => `${o.number}: ${o.items.map(i => i.name).join(', ')}`);
  const rx = w.prescriptions.filter(p => p.status !== 'cancelled').flatMap(p => p.items.map(i => `${i.name} ${i.qty} ${i.unit} — ${i.signa}${p.kind === 'pulang' ? ' (pulang)' : ''}`));
  const notes = w.notes.filter(n => n.status === 'signed').slice(0, 3).map(n => `[${n.profession}] S: ${n.s} | O: ${n.o} | A: ${n.a} | P: ${n.p}`.slice(0, 900));
  return [`Pasien: ${w.patient.sex}, ${w.patient.age ?? '?'} th. Layanan: ${w.type} ${w.encounter.clinic || ''}. Masuk: ${w.encounter.arrival_at || '-'}. ESI: ${w.encounter.esi ?? '-'}.`,
    `Diagnosa: ${w.diagnoses.map(d => `${d.code} ${d.display}${d.rank === 'primary' ? ' (utama)' : ''}`).join('; ') || 'belum tercatat'}`,
    `TTV terakhir:\n${v.join('\n') || 'belum tercatat'}`, `Hasil penunjang:\n${res.join('\n') || 'belum ada'}`, `Order berjalan: ${pend.join('; ') || '-'}`,
    `Obat: ${rx.join('; ') || '-'}`, `CPPT terakhir:\n${notes.join('\n') || '-'}`, `Status pasien: ${w.discharge && !w.discharge.revoked_at ? w.discharge.disposition : 'dalam perawatan'}`].join('\n\n');
}
function ruleBased(kind, w) {
  const last = w.vitals[0];
  const lv = last?.ews_level ? NEWS2_LEVEL[last.ews_level] : null;
  const abn = w.orders.flatMap(o => o.items.filter(i => i.result && ['H', 'L', 'HH', 'LL', 'A'].includes(i.result.flag)).map(i => `${i.name} ${i.result.value_num ?? i.result.value_text ?? ''} ${i.result.unit || ''} (${i.result.flag})`));
  const dx = w.diagnoses.map(d => `${d.code} ${d.display}`).join('; ') || 'belum tercatat';
  const vit = last ? `TD ${last.sbp ?? '-'}/${last.dbp ?? '-'} mmHg, N ${last.hr ?? '-'} x/m, RR ${last.rr ?? '-'} x/m, S ${last.temp ?? '-'} °C, SpO2 ${last.spo2 ?? '-'}%${last.o2_supplement ? ' dengan O2' : ''}, kesadaran ${last.consciousness ?? '-'}` : 'TTV belum tercatat';
  const ews = last?.ews_score != null ? `NEWS2 ${last.ews_score} (${lv?.label}) — ${lv?.response}` : 'NEWS2 belum dihitung';
  const pend = w.orders.filter(o => ['ordered', 'accepted', 'in_progress'].includes(o.status)).map(o => o.items.map(i => i.name).join(', '));
  const rx = w.prescriptions.filter(p => ['ordered', 'verified', 'dispensed'].includes(p.status)).flatMap(p => p.items.map(i => `${i.name} ${i.signa}`));
  if (kind === 'cppt') return `S: (lengkapi keluhan pasien)\nO: ${vit}. ${ews}.${abn.length ? ` Penunjang: ${abn.join(', ')}.` : ''}\nA: ${dx}\nP: ${pend.length ? `Tunggu hasil ${pend.join('; ')}. ` : ''}${rx.length ? `Lanjutkan terapi: ${rx.join('; ')}.` : 'Rencana terapi (lengkapi).'}`;
  if (kind === 'discharge') return `Diagnosa: ${dx}\nKondisi saat pulang: ${vit}\nPemeriksaan bermakna: ${abn.join(', ') || '-'}\nTerapi pulang: ${w.prescriptions.filter(p => p.kind === 'pulang' && p.status !== 'cancelled').flatMap(p => p.items.map(i => `${i.name} ${i.qty} ${i.unit} ${i.signa}`)).join('; ') || '(lengkapi)'}\nInstruksi & tanda bahaya: (lengkapi)\nKontrol: ${w.discharge?.followup_date || '(lengkapi)'}`;
  return `S — Situasi: ${w.patient.sex}, ${w.patient.age ?? '?'} th, ${w.type}; diagnosa ${dx}.\nB — Latar: ${w.notes.find(n => n.status === 'signed')?.a || 'asesmen belum tercatat'}.\nA — Asesmen: ${vit}. ${ews}. ${abn.length ? `Abnormal: ${abn.join(', ')}.` : 'Tidak ada hasil abnormal tercatat.'}${w.critical.length ? ` NILAI KRITIS belum dikonfirmasi: ${w.critical.map(c => c.name).join(', ')}.` : ''}\nR — Rekomendasi: ${pend.length ? `pantau hasil ${pend.join('; ')}; ` : ''}${lv && ['medium', 'high'].includes(last.ews_level) ? 'eskalasi ke dokter sesuai NEWS2; ' : ''}lanjutkan rencana DPJP.`;
}
export async function assist(user, encounterId, kind) {
  if (!KINDS[kind]) throw new WlError('Jenis bantuan AI tidak dikenal.');
  const w = await workspace(user, encounterId);
  let text, engine;
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const client = new Anthropic();
      const r = await client.beta.messages.create({
        model: MODEL, max_tokens: 4000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
        output_config: { effort: 'low' }, system: SYSTEM,
        messages: [{ role: 'user', content: `${KINDS[kind]}\n\nDATA EPISODE:\n${facts(w)}` }],
      });
      if (r.stop_reason === 'refusal') throw new Error('refusal');
      text = r.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
      engine = r.model || MODEL;
    } catch (e) {
      console.error('[ai] Claude gagal, memakai ringkasan aturan:', e?.status || e?.message);
      text = null;
    }
  }
  if (!text) { text = ruleBased(kind, w); engine = 'rule-based v1'; }
  const row = await q(`INSERT INTO cws.ai_log (user_id, encounter_id, kind, engine, output) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [user.id, encounterId, kind, engine, text]);
  return { id: row[0].id, text, engine, disclaimer: 'Draf AI — tinjau, koreksi, dan tanda tangani sendiri. Tidak menggantikan penilaian klinis.' };
}
export async function aiFeedback(user, id, accepted) {
  await q(`UPDATE cws.ai_log SET accepted = $3 WHERE id = $1 AND user_id = $2`, [id, user.id, !!accepted]);
  return { ok: true };
}
