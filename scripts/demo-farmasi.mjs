/* DATA CONTOH (dummy) untuk uji coba menu KFA & ATC — BUKAN data resmi.
   - ATC: 14 kelompok utama anatomi WHO + rantai 5 level untuk obat yang umum di rumah sakit (beberapa dengan DDD)
   - KFA: rantai BZA → POV → POA untuk obat yang sama; kode berpola 91/92/93 + "99" (mis. 91990001) agar tidak bentrok
     dengan kode KFA asli; produsen & merek fiktif.
   Ditandai properties.contoh = true dan rilis "DATA CONTOH"; otomatis dihapus saat data resmi masuk (sinkron/import). */

export const DEMO_VERSION = 'DATA CONTOH — bukan data resmi';

const L1 = [['A', 'ALIMENTARY TRACT AND METABOLISM'], ['B', 'BLOOD AND BLOOD FORMING ORGANS'], ['C', 'CARDIOVASCULAR SYSTEM'], ['D', 'DERMATOLOGICALS'],
  ['G', 'GENITO URINARY SYSTEM AND SEX HORMONES'], ['H', 'SYSTEMIC HORMONAL PREPARATIONS, EXCL. SEX HORMONES AND INSULINS'], ['J', 'ANTIINFECTIVES FOR SYSTEMIC USE'],
  ['L', 'ANTINEOPLASTIC AND IMMUNOMODULATING AGENTS'], ['M', 'MUSCULO-SKELETAL SYSTEM'], ['N', 'NERVOUS SYSTEM'], ['P', 'ANTIPARASITIC PRODUCTS, INSECTICIDES AND REPELLENTS'],
  ['R', 'RESPIRATORY SYSTEM'], ['S', 'SENSORY ORGANS'], ['V', 'VARIOUS']];
// [kode, nama, ddd?] — induk dibentuk dari panjang kode
const TREE = [
  ['A02', 'DRUGS FOR ACID RELATED DISORDERS'], ['A02B', 'DRUGS FOR PEPTIC ULCER AND GASTRO-OESOPHAGEAL REFLUX DISEASE (GORD)'], ['A02BC', 'Proton pump inhibitors'],
  ['A02BC01', 'omeprazole'], ['A02BC02', 'pantoprazole'], ['A02BC03', 'lansoprazole'],
  ['A03', 'DRUGS FOR FUNCTIONAL GASTROINTESTINAL DISORDERS'], ['A03F', 'PROPULSIVES'], ['A03FA', 'Propulsives'], ['A03FA01', 'metoclopramide'],
  ['A04', 'ANTIEMETICS AND ANTINAUSEANTS'], ['A04A', 'ANTIEMETICS AND ANTINAUSEANTS'], ['A04AA', 'Serotonin (5HT3) antagonists'], ['A04AA01', 'ondansetron'],
  ['A10', 'DRUGS USED IN DIABETES'], ['A10A', 'INSULINS AND ANALOGUES'], ['A10AB', 'Insulins and analogues for injection, fast-acting'], ['A10AB01', 'insulin (human)'],
  ['A10B', 'BLOOD GLUCOSE LOWERING DRUGS, EXCL. INSULINS'], ['A10BA', 'Biguanides'], ['A10BA02', 'metformin', ['2', 'g', 'O']], ['A10BB', 'Sulfonylureas'], ['A10BB12', 'glimepiride'],
  ['B01', 'ANTITHROMBOTIC AGENTS'], ['B01A', 'ANTITHROMBOTIC AGENTS'], ['B01AB', 'Heparin group'], ['B01AB01', 'heparin'],
  ['B01AC', 'Platelet aggregation inhibitors excl. heparin'], ['B01AC04', 'clopidogrel', ['75', 'mg', 'O']], ['B01AC06', 'acetylsalicylic acid'],
  ['B03', 'ANTIANEMIC PREPARATIONS'], ['B03A', 'IRON PREPARATIONS'], ['B03AA', 'Iron bivalent, oral preparations'], ['B03AA07', 'ferrous sulfate'],
  ['C03', 'DIURETICS'], ['C03C', 'HIGH-CEILING DIURETICS'], ['C03CA', 'Sulfonamides, plain'], ['C03CA01', 'furosemide', ['40', 'mg', 'O']],
  ['C07', 'BETA BLOCKING AGENTS'], ['C07A', 'BETA BLOCKING AGENTS'], ['C07AB', 'Beta blocking agents, selective'], ['C07AB07', 'bisoprolol', ['10', 'mg', 'O']],
  ['C08', 'CALCIUM CHANNEL BLOCKERS'], ['C08C', 'SELECTIVE CALCIUM CHANNEL BLOCKERS WITH MAINLY VASCULAR EFFECTS'], ['C08CA', 'Dihydropyridine derivatives'], ['C08CA01', 'amlodipine', ['5', 'mg', 'O']],
  ['C09', 'AGENTS ACTING ON THE RENIN-ANGIOTENSIN SYSTEM'], ['C09A', 'ACE INHIBITORS, PLAIN'], ['C09AA', 'ACE inhibitors, plain'], ['C09AA01', 'captopril', ['50', 'mg', 'O']],
  ['C09C', 'ANGIOTENSIN II RECEPTOR BLOCKERS (ARBs), PLAIN'], ['C09CA', 'Angiotensin II receptor blockers (ARBs), plain'], ['C09CA01', 'losartan', ['50', 'mg', 'O']],
  ['C10', 'LIPID MODIFYING AGENTS'], ['C10A', 'LIPID MODIFYING AGENTS, PLAIN'], ['C10AA', 'HMG CoA reductase inhibitors'], ['C10AA01', 'simvastatin', ['30', 'mg', 'O']], ['C10AA05', 'atorvastatin', ['20', 'mg', 'O']],
  ['H02', 'CORTICOSTEROIDS FOR SYSTEMIC USE'], ['H02A', 'CORTICOSTEROIDS FOR SYSTEMIC USE, PLAIN'], ['H02AB', 'Glucocorticoids'], ['H02AB02', 'dexamethasone'], ['H02AB04', 'methylprednisolone'],
  ['J01', 'ANTIBACTERIALS FOR SYSTEMIC USE'], ['J01C', 'BETA-LACTAM ANTIBACTERIALS, PENICILLINS'], ['J01CA', 'Penicillins with extended spectrum'], ['J01CA04', 'amoxicillin', ['1.5', 'g', 'O']],
  ['J01D', 'OTHER BETA-LACTAM ANTIBACTERIALS'], ['J01DD', 'Third-generation cephalosporins'], ['J01DD04', 'ceftriaxone', ['2', 'g', 'P']],
  ['J01F', 'MACROLIDES, LINCOSAMIDES AND STREPTOGRAMINS'], ['J01FA', 'Macrolides'], ['J01FA10', 'azithromycin'],
  ['J01M', 'QUINOLONE ANTIBACTERIALS'], ['J01MA', 'Fluoroquinolones'], ['J01MA02', 'ciprofloxacin'],
  ['M01', 'ANTIINFLAMMATORY AND ANTIRHEUMATIC PRODUCTS'], ['M01A', 'ANTIINFLAMMATORY AND ANTIRHEUMATIC PRODUCTS, NON-STEROIDS'], ['M01AB', 'Acetic acid derivatives and related substances'],
  ['M01AB05', 'diclofenac'], ['M01AE', 'Propionic acid derivatives'], ['M01AE01', 'ibuprofen', ['1.2', 'g', 'O']],
  ['N02', 'ANALGESICS'], ['N02A', 'OPIOIDS'], ['N02AX', 'Other opioids'], ['N02AX02', 'tramadol'], ['N02B', 'OTHER ANALGESICS AND ANTIPYRETICS'], ['N02BE', 'Anilides'], ['N02BE01', 'paracetamol', ['3', 'g', 'O']],
  ['R03', 'DRUGS FOR OBSTRUCTIVE AIRWAY DISEASES'], ['R03A', 'ADRENERGICS, INHALANTS'], ['R03AC', 'Selective beta-2-adrenoreceptor agonists'], ['R03AC02', 'salbutamol'],
  ['R05', 'COUGH AND COLD PREPARATIONS'], ['R05C', 'EXPECTORANTS, EXCL. COMBINATIONS WITH COUGH SUPPRESSANTS'], ['R05CB', 'Mucolytics'], ['R05CB06', 'ambroxol'],
  ['R06', 'ANTIHISTAMINES FOR SYSTEMIC USE'], ['R06A', 'ANTIHISTAMINES FOR SYSTEMIC USE'], ['R06AE', 'Piperazine derivatives'], ['R06AE07', 'cetirizine'],
];
const parentOf = c => ({ 3: c.slice(0, 1), 4: c.slice(0, 3), 5: c.slice(0, 4), 7: c.slice(0, 5) }[c.length] || null);
const levelOf = c => ({ 1: 1, 3: 2, 4: 3, 5: 4, 7: 5 }[c.length]);
export const DEMO_ATC = [...L1.map(([c, n]) => [c, n]), ...TREE].map(([code, display, ddd]) => ({
  code, display, parent_code: parentOf(code), kind: `level${levelOf(code)}`,
  properties: { level: levelOf(code), contoh: true, ...(ddd ? { ddd: [{ ddd: ddd[0], uom: ddd[1], route: ddd[2], note: '' }] } : {}) },
}));

// [zat aktif (BZA), kekuatan, bentuk sediaan, ATC, merek fiktif]
const DRUGS = [
  ['Metformin Hidroklorida', '500 mg', 'Tablet', 'A10BA02', 'Metforin'], ['Glimepirid', '2 mg', 'Tablet', 'A10BB12', 'Glimeprex'],
  ['Amlodipin Besilat', '5 mg', 'Tablet', 'C08CA01', 'Amlovas'], ['Kaptopril', '25 mg', 'Tablet', 'C09AA01', 'Kaptosen'],
  ['Losartan Kalium', '50 mg', 'Tablet Salut Selaput', 'C09CA01', 'Losacor'], ['Bisoprolol Fumarat', '5 mg', 'Tablet', 'C07AB07', 'Bisocard'],
  ['Furosemid', '40 mg', 'Tablet', 'C03CA01', 'Furomex'], ['Simvastatin', '20 mg', 'Tablet Salut Selaput', 'C10AA01', 'Simvaco'],
  ['Atorvastatin Kalsium', '20 mg', 'Tablet Salut Selaput', 'C10AA05', 'Atorlip'], ['Klopidogrel Bisulfat', '75 mg', 'Tablet Salut Selaput', 'B01AC04', 'Klopivas'],
  ['Omeprazol', '20 mg', 'Kapsul Lepas Tunda', 'A02BC01', 'Omezol'], ['Ondansetron Hidroklorida', '4 mg/2 mL', 'Injeksi', 'A04AA01', 'Ondavell'],
  ['Amoksisilin Trihidrat', '500 mg', 'Kapsul', 'J01CA04', 'Amoxinal'], ['Seftriakson Natrium', '1 g', 'Serbuk Injeksi', 'J01DD04', 'Seftrion'],
  ['Parasetamol', '500 mg', 'Tablet', 'N02BE01', 'Paracet'],
];
const pad = n => String(n).padStart(4, '0');
export const DEMO_KFA = DRUGS.flatMap(([zat, kuat, sediaan, atc, merek], i) => {
  const bza = `9199${pad(i + 1)}`, pov = `9299${pad(i + 1)}`, poa = `9399${pad(i + 1)}`;
  const common = { contoh: true, atc, sumber: 'DATA CONTOH' };
  return [
    { code: bza, display: zat, kind: 'BZA', parent_code: null, properties: { ...common, level: 'BZA' } },
    { code: pov, display: `${zat} ${kuat} ${sediaan}`, kind: 'POV', parent_code: bza, properties: { ...common, level: 'POV', dosage_form: sediaan, active_ingredients: [`${zat} ${kuat}`] } },
    { code: poa, display: `${zat} ${kuat} ${sediaan} (${merek})`, kind: 'POA', parent_code: pov,
      properties: { ...common, level: 'POA', dosage_form: sediaan, active_ingredients: [`${zat} ${kuat}`], brand: `${merek} (merek contoh)`, manufacturer: 'PT Farmasi Contoh', nie: '' } },
  ];
});

// query(sql, params) → { rows }
export async function loadDemo(query, system, userId = null) {
  const list = system === 'ATC' ? DEMO_ATC : DEMO_KFA;
  const rel = (await query(`INSERT INTO cts_releases (system_code, version, source, status, imported_by) VALUES ($1, $2, 'Data contoh bawaan aplikasi (uji coba)', 'IMPORTING', $3) RETURNING id`,
    [system, DEMO_VERSION, userId])).rows[0];
  await query(`INSERT INTO cts_concepts (system_code, code, display, status, kind, parent_code, properties, release_id, updated_at)
    SELECT $1, c, d, 'active', k, NULLIF(p, ''), pr::jsonb, $2, now() FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[]) AS t(c, d, k, p, pr)
    ON CONFLICT (system_code, code) DO NOTHING`,
    [system, rel.id, list.map(x => x.code), list.map(x => x.display), list.map(x => x.kind), list.map(x => x.parent_code || ''), list.map(x => JSON.stringify(x.properties))]);
  const n = (await query(`SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code = $1 AND release_id = $2`, [system, rel.id])).rows[0].n;
  await query(`UPDATE cts_releases SET status = 'ACTIVE', concept_count = $2, activated_at = now() WHERE id = $1`, [rel.id, n]);
  return n;
}
// Hapus data contoh (dipanggil manual, atau otomatis sebelum data resmi masuk)
export async function clearDemo(query, system) {
  const n = (await query(`DELETE FROM cts_concepts WHERE system_code = $1 AND properties->>'contoh' = 'true' RETURNING code`, [system])).rows.length;
  await query(`UPDATE cts_releases SET status = 'INACTIVE' WHERE system_code = $1 AND version = $2 AND status = 'ACTIVE'`, [system, DEMO_VERSION]);
  return n;
}
