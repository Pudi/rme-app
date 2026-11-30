'use client';
import Link from 'next/link';

/* Renderer Markdown sederhana & aman untuk konten Panduan/FAQ/Catatan Rilis.
   Tidak memakai HTML mentah (tidak ada dangerouslySetInnerHTML). Mendukung: ## judul, paragraf,
   daftar - / 1., **tebal**, *miring*, `kode`, [teks](/path-internal atau https://…). */
function inline(text, keyBase) {
  const out = [];
  const re = /(\*\*([^*]+)\*\*)|(\*([^*]+)\*)|(`([^`]+)`)|(\[([^\]]+)\]\(([^)\s]+)\))/g;
  let last = 0, m, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${keyBase}-${i++}`;
    if (m[2]) out.push(<strong key={k}>{m[2]}</strong>);
    else if (m[4]) out.push(<em key={k}>{m[4]}</em>);
    else if (m[6]) out.push(<code key={k}>{m[6]}</code>);
    else if (m[8]) {
      const href = m[9];
      if (href.startsWith('/')) out.push(<Link key={k} href={href}>{m[8]}</Link>);
      else if (/^https:\/\//.test(href)) out.push(<a key={k} href={href} target="_blank" rel="noopener noreferrer">{m[8]}</a>);
      else out.push(m[8]);
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export default function Markdown({ text = '' }) {
  const blocks = [];
  const lines = String(text).replace(/\r/g, '').split('\n');
  let list = null, para = [];
  const flushPara = () => { if (para.length) { blocks.push({ t: 'p', text: para.join(' ') }); para = []; } };
  const flushList = () => { if (list) { blocks.push(list); list = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    const ul = line.match(/^\s*[-*]\s+(.*)$/);
    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    const nested = /^\s{2,}[-*]\s+/.test(raw);
    if (h) { flushPara(); flushList(); blocks.push({ t: 'h', level: h[1].length, text: h[2] }); }
    else if (ul || ol) {
      flushPara();
      const type = ol ? 'ol' : 'ul';
      if (nested && list?.items.length) { list.items[list.items.length - 1].sub.push((ul || ol)[1]); continue; }
      if (!list || list.t !== type) { flushList(); list = { t: type, items: [] }; }
      list.items.push({ text: (ul || ol)[1], sub: [] });
    } else if (!line.trim()) { flushPara(); flushList(); }
    else { flushList(); para.push(line.trim()); }
  }
  flushPara(); flushList();
  return (
    <div className="md">
      {blocks.map((b, i) => {
        if (b.t === 'h') { const H = b.level === 1 ? 'h3' : 'h4'; return <H key={i}>{inline(b.text, i)}</H>; }
        if (b.t === 'p') return <p key={i}>{inline(b.text, i)}</p>;
        const L = b.t;
        return <L key={i}>{b.items.map((it, j) => <li key={j}>{inline(it.text, `${i}-${j}`)}{it.sub.length > 0 && <ul>{it.sub.map((s, k) => <li key={k}>{inline(s, `${i}-${j}-${k}`)}</li>)}</ul>}</li>)}</L>;
      })}
    </div>
  );
}
