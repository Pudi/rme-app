/* Definisi atribut & operator ABAC (dipakai server dan UI).
   Model hybrid:  izin = (RBAC golongan ATAU override ALLOW user)
                        DAN BUKAN override DENY user
                        DAN BUKAN kebijakan ABAC (DENY) yang kondisinya terpenuhi.
   Write selalu mensyaratkan Read. */

export const ATTRIBUTES = [
  { attr: 'user.user_type', label: 'Jenis akun', type: 'enum', options: ['STAFF', 'PPDS'] },
  { attr: 'user.group', label: 'Kode golongan', type: 'string' },
  { attr: 'user.units', label: 'Unit penempatan (daftar)', type: 'list' },
  { attr: 'user.rotation_unit', label: 'Unit rotasi PPDS aktif', type: 'string' },
  { attr: 'session.method', label: 'Metode login sesi', type: 'enum', options: ['PASSWORD', 'PASSKEY'] },
  { attr: 'env.hour', label: 'Jam (WIB, 0–23)', type: 'number' },
  { attr: 'env.weekday', label: 'Hari (1=Senin … 7=Minggu)', type: 'number' },
  { attr: 'env.ip', label: 'Alamat IP', type: 'string' },
];

export const OPERATORS = [
  ['eq', 'sama dengan'], ['neq', 'tidak sama dengan'],
  ['in', 'salah satu dari (pisahkan koma)'], ['not_in', 'bukan salah satu dari'],
  ['contains', 'memuat'], ['not_contains', 'tidak memuat'],
  ['between', 'di antara (mis. 7-16)'], ['not_between', 'di luar rentang (mis. 7-16)'],
  ['starts_with', 'diawali'],
];
export const opLabel = op => OPERATORS.find(o => o[0] === op)?.[1] || op;
export const attrLabel = a => ATTRIBUTES.find(x => x.attr === a)?.label || a;

const norm = v => String(v ?? '').trim().toLowerCase();
const list = v => String(v ?? '').split(',').map(norm).filter(Boolean);
const range = v => { const [a, b] = String(v).split('-').map(Number); return [a, b]; };

export function checkCondition(attrs, { attr, op, value }) {
  const actual = attrs[attr];
  const arr = Array.isArray(actual) ? actual.map(norm) : null;
  switch (op) {
    case 'eq': return norm(actual) === norm(value);
    case 'neq': return norm(actual) !== norm(value);
    case 'in': return list(value).includes(norm(actual));
    case 'not_in': return !list(value).includes(norm(actual));
    case 'contains': return arr ? arr.includes(norm(value)) : norm(actual).includes(norm(value));
    case 'not_contains': return arr ? !arr.includes(norm(value)) : !norm(actual).includes(norm(value));
    case 'between': { const [a, b] = range(value); const n = Number(actual); return n >= a && n <= b; }
    case 'not_between': { const [a, b] = range(value); const n = Number(actual); return !(n >= a && n <= b); }
    case 'starts_with': return norm(actual).startsWith(norm(value));
    default: return false;
  }
}

export const inScope = (code, scope) => scope === '*' || code === scope || code.startsWith(scope + '.');

/* Evaluasi murni (tanpa DB) — dipakai server & simulator.
   input: menus[], rolePerms{code:{read,write}}, overrides[], policies[], isSystem, attrs
   output: { [code]: { read, write, reasons: [] } } untuk setiap PAGE */
export function evaluate({ menus, rolePerms, overrides, policies, isSystem, attrs }) {
  const out = {};
  for (const m of menus) {
    if (m.kind !== 'PAGE') continue;
    const reasons = [];
    let read, write;
    if (m.is_public) { read = true; write = true; reasons.push('Menu umum untuk semua user'); }
    else if (isSystem) { read = true; write = true; reasons.push('Golongan sistem (Administrator) — akses penuh'); }
    else {
      const rp = rolePerms[m.code] || {};
      read = !!rp.can_read; write = !!rp.can_write;
      reasons.push(`Golongan: ${read ? (write ? 'baca & tulis' : 'baca') : 'tidak ada akses'}`);
      for (const o of overrides.filter(x => x.menu_code === m.code)) {
        const allow = o.effect === 'ALLOW';
        if (o.action === 'read') read = allow; else write = allow;
        reasons.push(`Override user: ${allow ? 'izinkan' : 'tolak'} ${o.action === 'read' ? 'baca' : 'tulis'}${o.valid_until ? ` s/d ${String(o.valid_until).slice(0, 10)}` : ''}`);
      }
    }
    // ABAC berlaku untuk semua kecuali menu umum dan golongan sistem (mencegah admin terkunci)
    if (!m.is_public && !isSystem) {
      for (const p of policies) {
        if (!inScope(m.code, p.menu_scope)) continue;
        if (!(p.conditions || []).every(c => checkCondition(attrs, c))) continue;
        if (p.action === 'read' || p.action === 'all') { if (read) reasons.push(`ABAC "${p.name}": tolak baca`); read = false; }
        if (p.action === 'write' || p.action === 'all') { if (write && read) reasons.push(`ABAC "${p.name}": tolak tulis`); write = false; }
      }
    }
    if (!read) write = false; // tulis mensyaratkan baca
    out[m.code] = { read, write, reasons };
  }
  return out;
}

// Susun pohon menu yang boleh dilihat (induk tampil bila ada turunan yang boleh dibaca)
export function visibleTree(menus, perms) {
  const byParent = {};
  for (const m of menus) (byParent[m.parent_code || ''] ||= []).push(m);
  const build = parent => (byParent[parent] || [])
    .map(m => (m.kind === 'PAGE' ? (perms[m.code]?.read ? { ...m, children: [] } : null)
      : (() => { const children = build(m.code); return children.length ? { ...m, children } : null; })()))
    .filter(Boolean);
  return build('');
}

export const menuHref = m => m.path || `/m/${m.code}`;
