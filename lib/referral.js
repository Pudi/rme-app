/* Ringkasan rujukan keluar (v0.83.0): status Dirujuk / Pindah RS wajib memuat alasan, kondisi saat dirujuk,
   terapi yang sudah diberikan, dan pendamping, agar surat rujukan dapat dicetak. Murni (tanpa DB). */
export const REFERRAL_FIELDS = [
  ['reason', 'Alasan rujukan'],
  ['condition', 'Kondisi saat dirujuk (kesadaran, TTV)'],
  ['therapy', 'Terapi/tindakan yang sudah diberikan'],
  ['escort', 'Pendamping (petugas/keluarga) & transportasi'],
];
const t = (v, n = 1000) => String(v ?? '').trim().slice(0, n);
export function referralInput(b = {}) {
  const r = b.referral && typeof b.referral === 'object' ? b.referral : {};
  const data = Object.fromEntries(REFERRAL_FIELDS.map(([k]) => [k, t(r[k])]));
  const miss = REFERRAL_FIELDS.find(([k]) => data[k].length < 3);
  if (miss) return { error: `Lengkapi ringkasan rujukan: ${miss[1].toLowerCase()}.`, field: `referral.${miss[0]}` };
  return { data };
}
