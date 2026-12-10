/* Logika murni PPI (dipakai server & klien): visibilitas item bersyarat, kepatuhan bundle, evaluasi aturan kandidat. */
/* ---------- Bundle & rules engine ---------- */
export const visible = (it, ans) => {
  if (!it.when) return true;
  const v = ans[it.when.k];
  return Array.isArray(it.when.v) ? it.when.v.includes(v) : v === it.when.v;
};
/* Kepatuhan hanya menghitung komponen eligible: N/A dikecualikan, belum dijawab tidak dianggap tidak patuh (bab 10.1) */
export function bundleOf(items, ans) {
  let eligible = 0, met = 0; const miss = [];
  for (const it of items || []) {
    if (!it.b || !visible(it, ans)) continue;
    const v = ans[it.k];
    if (v == null || v === '' || (it.b.na || []).includes(v)) continue;
    eligible++;
    if ((it.b.good || ['ya']).includes(v)) met++; else miss.push(it.l);
  }
  return { eligible, met, miss };
}
export function evalLogic(l, a) {
  if (!l || typeof l !== 'object') return false;
  const yes = k => a[k] === 'ya';
  if (l.any) return l.any.some(yes);
  if (l.all) return l.all.every(yes);
  if (l.min) return l.min.of.filter(yes).length >= Number(l.min.n || 1);
  if (l.eq) return a[l.eq.k] === l.eq.v;
  if (l.in) return (l.in.v || []).includes(a[l.in.k]);
  if (l.gte) { const n = Number(a[l.gte.k]); return Number.isFinite(n) && n >= Number(l.gte.v); }
  if (l.and) return l.and.every(x => evalLogic(x, a));
  if (l.or) return l.or.some(x => evalLogic(x, a));
  return false;
}
export const ruleKeys = l => !l || typeof l !== 'object' ? [] : [
  ...(l.any || []), ...(l.all || []), ...(l.min?.of || []), ...(l.eq ? [l.eq.k] : []), ...(l.in ? [l.in.k] : []), ...(l.gte ? [l.gte.k] : []),
  ...(l.and || []).flatMap(ruleKeys), ...(l.or || []).flatMap(ruleKeys)];

