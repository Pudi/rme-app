import { ATTRIBUTES, OPERATORS } from './abac';

// Validasi input kebijakan ABAC
export function validatePolicy(b) {
  const name = String(b.name || '').trim();
  if (name.length < 5) return { error: 'Nama kebijakan minimal 5 karakter.' };
  if (!['read', 'write', 'all'].includes(b.action)) return { error: 'Aksi tidak valid.' };
  const conditions = Array.isArray(b.conditions) ? b.conditions : [];
  if (!conditions.length) return { error: 'Minimal satu kondisi. Kebijakan tanpa kondisi akan menolak semua user.' };
  for (const c of conditions) {
    if (!ATTRIBUTES.some(a => a.attr === c.attr) || !OPERATORS.some(o => o[0] === c.op) || String(c.value ?? '').trim() === '') return { error: 'Kondisi tidak lengkap/valid.' };
    if (['between', 'not_between'].includes(c.op) && !/^\d+-\d+$/.test(String(c.value).trim())) return { error: 'Rentang harus berformat angka-angka, mis. 7-16.' };
  }
  return { name, description: String(b.description || '').trim(), menu_scope: String(b.menu_scope || '*').trim() || '*', action: b.action,
    conditions: conditions.map(c => ({ attr: c.attr, op: c.op, value: String(c.value).trim() })), is_active: b.is_active !== false };
}
