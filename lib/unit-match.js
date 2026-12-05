/* Pemetaan "Penempatan unit" (Master User) → unit worklist di Pilih Layanan. Dipakai server (otorisasi) & klien (pratinjau form).
   Urutan:
   1) unit layanan worklist yang dipilih langsung (wl.user_unit_membership)                → via 'mapping'
   2) unit kerja SIMRS yang NAMANYA sama dengan ruangan/poli/IGD (mis. "MAWAR KUNING" → Mawar Kuning Lt 1 & Lt 2,
      "TULIP lt. 3" → Tulip Lt 3, "ANAK, K" → Poli Anak)                                     → via 'unit_kerja'
   3) kode unit kerja umum (RAJAL, RANAP, ICU, NICU, VK; kode IGD selalu spesifik) — HANYA bila 1) dan 2) kosong,
      agar penempatan spesifik tidak tertimpa "semua ruangan/poli"                           → via 'umum' */
export const GENERIC = {
  IGD: u => u.type === 'IGD', RAJAL: u => u.type === 'RJ',
  RANAP: u => u.type === 'RI' && ['inpatient', 'isolation', 'observation'].includes(u.care_type),
  ICU: u => u.type === 'RI' && ['icu', 'hcu'].includes(u.care_type),
  NICU: u => u.type === 'RI' && ['nicu', 'picu', 'perinatology'].includes(u.care_type),
  VK: u => u.type === 'RI' && u.care_type === 'maternity',
};
const INST_TYPE = { 'instalasi rawat inap': 'RI', 'instalasi rawat jalan': 'RJ', 'instalasi gawat darurat': 'IGD' };

/* "Tulip · Lt 3" / "TULIP lt. 3" / "Tulip lt.3" → "tulip lt 3"; "ANAK, K" → "anak"; "Poli Anak" → "anak";
   "Instalasi Rawat Inap Mawar Kuning" → "mawar kuning" */
export function normUnit(s) {
  return String(s || '').toLowerCase().replace(/·/g, ' ').replace(/\blt\.?\s*(\d+)/g, ' lt $1').replace(/,\s*k\s*$/, '')
    .replace(/^instalasi rawat (inap|jalan)\s+/, '').replace(/^poli(klinik)?\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
}
const base = s => s.replace(/\s*lt \d+$/, '');

/* all: [{key,type,name,care_type}] · kerja: [{kode,nama,instalasi}] · keys: unit_key worklist terpilih */
export function matchUnits(all, kerja, keys) {
  const sel = new Set(keys || []);
  const out = new Map();
  for (const u of all) if (sel.has(u.key)) out.set(u.key, { ...u, via: 'mapping' });
  for (const k of kerja || []) {
    const t = k.kode === 'IGD' ? 'IGD' : INST_TYPE[String(k.instalasi || '').toLowerCase()]; // IGD hanya satu unit → selalu spesifik
    if (!t) continue;
    const n = normUnit(k.nama);
    if (!n) continue;
    for (const u of all) {
      if (u.type !== t || out.has(u.key)) continue;
      const un = normUnit(u.name);
      if (t === 'IGD' || un === n || (!/ lt \d+$/.test(n) && base(un) === n)) out.set(u.key, { ...u, via: 'unit_kerja', from: k.nama });
    }
  }
  if (!out.size) for (const k of kerja || []) {
    const f = GENERIC[k.kode]; if (!f) continue;
    for (const u of all) if (!out.has(u.key) && f(u)) out.set(u.key, { ...u, via: 'umum', from: k.nama });
  }
  return all.filter(u => out.has(u.key)).map(u => out.get(u.key));
}
