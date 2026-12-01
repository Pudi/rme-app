'use client';
import { useEffect } from 'react';

/* Tabel "cardify" tampil sebagai kartu di layar HP: label kolom diambil dari <th> dan dipasang ke data-label setiap <td>. */
function label(root = document) {
  for (const t of root.querySelectorAll('table.cardify')) {
    const heads = [...t.querySelectorAll('thead th')].map(th => th.textContent.trim());
    for (const tr of t.querySelectorAll('tbody tr')) {
      const cells = tr.children;
      if (cells.length === 1) continue; // baris kosong / grup
      for (let i = 0; i < cells.length; i++) if (heads[i] && cells[i].dataset.label !== heads[i]) cells[i].dataset.label = heads[i];
    }
  }
}
export default function TableLabels() {
  useEffect(() => {
    let t = null;
    const run = () => { clearTimeout(t); t = setTimeout(() => label(), 60); };
    run();
    const mo = new MutationObserver(run);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); clearTimeout(t); };
  }, []);
  return null;
}
