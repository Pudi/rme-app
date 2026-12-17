import 'server-only';
import { q, one } from './db';
import { ssConfig } from './satusehat';
import { ekatApiConfigured } from './inv-ekat';

/* Ringkasan integrasi eksternal untuk Farmasi › Integrasi (v0.107.0): hanya BACA. Antrean SATUSEHAT dikelola di monitor yang sudah ada (Master › Konektor SATUSEHAT);
   di sini hanya status job obat (MedicationDispense) dan kesiapan prasyarat (KFA, IHS dokter) agar farmasi tahu apa yang menahan pengiriman. */
export async function integrationStatus() {
  const cfg = ssConfig();
  const [counts, recent, kfa, rxs] = await Promise.all([
    q(`SELECT status, count(*)::int AS n FROM integ.satusehat_integration_log WHERE resource_type = 'MedicationDispense' AND local_resource_type = 'prescription' GROUP BY status`),
    q(`SELECT l.integration_id, l.status, l.attempt_count, l.last_error_code, l.last_error_message, l.created_at, l.processed_at, p.number
      FROM integ.satusehat_integration_log l LEFT JOIN cws.prescription p ON p.id = l.local_resource_id
      WHERE l.resource_type = 'MedicationDispense' AND l.local_resource_type = 'prescription' ORDER BY (l.status IN ('failed','dead_letter','retry')) DESC, l.created_at DESC LIMIT 12`),
    one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE kfa_code IS NOT NULL AND kfa_code <> '')::int AS with_kfa FROM cws.drug WHERE is_active`).catch(() => ({ total: 0, with_kfa: 0 })),
    one(`SELECT count(*)::int AS n FROM cws.prescription WHERE status = 'dispensed' AND dispensed_at > now() - interval '30 days'`).catch(() => ({ n: 0 })),
  ]);
  return {
    satusehat: { configured: cfg.configured, env: cfg.env, counts: Object.fromEntries(counts.map(c => [c.status, c.n])), recent, kfa, dispensed_30d: rxs.n },
    ekatalog: { api: ekatApiConfigured() },
  };
}
