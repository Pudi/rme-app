'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search, ChevronDown, MessageCircle, Sparkles, ArrowLeft } from 'lucide-react';
import { api, fmtDate } from '@/lib/client';
import { Badge, InfoTip } from '../ui';
import Markdown from '../Markdown';

// Label versi: "Baru" bila diperbarui di versi aplikasi saat ini
export function VersionTag({ a, version }) {
  if (a.updated_version === version) return <Badge kind="ok">{a.since_version === version ? 'Baru' : 'Diperbarui'} v{version}</Badge>;
  return <Badge kind="gray">v{a.updated_version}</Badge>;
}

function useArticles(kind) {
  const [d, setD] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => api(`/api/help/articles?kind=${kind}&q=${encodeURIComponent(q)}`).then(setD).catch(() => setD({ items: [] })), 200);
    return () => clearTimeout(t);
  }, [kind, q]);
  return { d, q, setQ };
}
const groupBy = items => items.reduce((m, a) => ((m[a.category] ||= []).push(a), m), {});

/* ===== Panduan Penggunaan ===== */
export function GuideView() {
  const params = useSearchParams();
  const router = useRouter();
  const slug = params.get('a');
  const { d, q, setQ } = useArticles('GUIDE');
  if (slug) return <ArticleView slug={slug} onBack={() => router.push('/help')} />;
  return (
    <>
      <HelpTabs current="guide" />
      <div className="top"><div><h2 style={{ margin: 0 }}>Panduan Penggunaan</h2>
        <div className="muted small">Panduan menyesuaikan versi aplikasi {d ? `v${d.version}` : ''} dan menu yang dapat Anda akses.</div></div>
        <Link className="btn" href="/chat"><MessageCircle size={16} /> Tanya Helpdesk</Link></div>
      <div className="field" style={{ marginBottom: 14 }}><Search size={18} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari panduan…" aria-label="Cari panduan" /></div>
      {!d ? <p className="muted">Memuat…</p> : !d.items.length ? <p className="muted">Tidak ada panduan yang cocok.</p> : Object.entries(groupBy(d.items)).map(([cat, items]) => (
        <section key={cat} style={{ marginBottom: 18 }}>
          <h3 className="muted small" style={{ textTransform: 'uppercase', letterSpacing: '.06em' }}>{cat}</h3>
          <div className="module-grid">{items.map(a => (
            <Link key={a.slug} href={`/help?a=${a.slug}`} className="module" style={{ alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0 }}><b>{a.title}</b> {a.status === 'draft' && <Badge kind="warn">Draft</Badge>}<small>{a.excerpt.slice(0, 110)}…</small>
                <div style={{ marginTop: 6 }}><VersionTag a={a} version={d.version} /></div></div>
            </Link>))}</div>
        </section>))}
    </>
  );
}

function ArticleView({ slug, onBack }) {
  const [a, setA] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { setA(null); api(`/api/help/articles/${slug}`).then(setA).catch(e => setError(e.message)); }, [slug]);
  return (
    <article style={{ maxWidth: 820 }}>
      <button className="btn-ghost" onClick={onBack} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginBottom: 8 }}><ArrowLeft size={16} /> Semua panduan</button>
      {error && <div className="alert">{error}</div>}
      {a && <>
        <div className="muted small">{a.category}</div>
        <h2 style={{ marginTop: 2 }}>{a.title}</h2>
        <div className="row small muted" style={{ marginBottom: 12 }}>
          <span>Berlaku sejak v{a.since_version}</span><span>·</span><span>Diperbarui v{a.updated_version}</span>
          {a.menu_label && <><span>·</span><span>Menu: {a.menu_path ? <Link href={a.menu_path}>{a.menu_label}</Link> : a.menu_label}</span></>}
        </div>
        <div className="card"><Markdown text={a.body} /></div>
        {a.revisions.length > 0 && <details style={{ marginTop: 14 }}><summary className="small muted">Riwayat versi artikel ({a.revisions.length})</summary>
          <ul className="small">{a.revisions.map((r, i) => <li key={i}>v{r.version} — {r.note}{r.oleh ? ` oleh ${r.oleh}` : ''} ({fmtDate(r.created_at)})</li>)}</ul></details>}
        <p className="small muted" style={{ marginTop: 14 }}>Masih bingung? <Link href="/chat">Tanya Helpdesk IT</Link>.</p>
      </>}
    </article>
  );
}

/* Navigasi antar halaman bantuan (pengganti menu Bantuan di sidebar) */
export function HelpTabs({ current }) {
  const tabs = [['guide', '/help', 'Panduan'], ['faq', '/help/faq', 'FAQ'], ['releases', '/help/releases', 'Catatan Rilis'], ['chat', '/chat', 'Chat & Helpdesk']];
  return <nav className="seg help-tabs" aria-label="Bantuan">{tabs.map(([k, href, l]) => <Link key={k} href={href} className={k === current ? 'on' : ''} aria-current={k === current ? 'page' : undefined}>{l}</Link>)}</nav>;
}

/* ===== FAQ ===== */
export function FaqView() {
  const { d, q, setQ } = useArticles('FAQ');
  const [open, setOpen] = useState(null);
  return (
    <>
      <HelpTabs current="faq" />
      <div className="top"><div><h2 style={{ margin: 0 }}>FAQ</h2><div className="muted small">Pertanyaan yang sering diajukan {d ? `— versi aplikasi v${d.version}` : ''}</div></div>
        <Link className="btn" href="/chat"><MessageCircle size={16} /> Tidak menemukan jawaban?</Link></div>
      <div className="field" style={{ marginBottom: 14 }}><Search size={18} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari pertanyaan…" aria-label="Cari FAQ" /></div>
      {!d ? <p className="muted">Memuat…</p> : !d.items.length ? <p className="muted">Tidak ada FAQ yang cocok.</p> : Object.entries(groupBy(d.items)).map(([cat, items]) => (
        <section key={cat} style={{ marginBottom: 16 }}>
          <h3 className="muted small" style={{ textTransform: 'uppercase', letterSpacing: '.06em' }}>{cat}</h3>
          <div className="card" style={{ padding: 0 }}>{items.map(a => (
            <FaqItem key={a.slug} a={a} version={d.version} open={open === a.slug} onToggle={() => setOpen(o => (o === a.slug ? null : a.slug))} />))}</div>
        </section>))}
    </>
  );
}
function FaqItem({ a, version, open, onToggle }) {
  const [full, setFull] = useState(null);
  useEffect(() => { if (open && !full) api(`/api/help/articles/${a.slug}`).then(setFull).catch(() => {}); }, [open, full, a.slug]);
  return (
    <div className="faq">
      <button className="faq-q" aria-expanded={open} onClick={onToggle}>
        <span>{a.title}</span><span className="row" style={{ flexWrap: 'nowrap' }}><VersionTag a={a} version={version} /><ChevronDown size={18} style={{ transform: open ? 'rotate(180deg)' : 'none' }} /></span>
      </button>
      {open && <div className="faq-a">{full ? <Markdown text={full.body} /> : <span className="muted">Memuat…</span>}</div>}
    </div>
  );
}

/* ===== Catatan Rilis ===== */
export function ReleasesView() {
  const [d, setD] = useState(null);
  useEffect(() => { api('/api/help/releases').then(setD).catch(() => setD({ releases: [] })); }, []);
  return (
    <>
      <HelpTabs current="releases" />
      <div className="top"><div><h2 style={{ margin: 0 }}>Catatan Rilis</h2><div className="muted small">Riwayat perubahan aplikasi RME. Versi berjalan: <b>v{d?.version}</b></div></div></div>
      {d?.releases.map(r => (
        <section key={r.version} className="card" style={{ marginBottom: 12, maxWidth: 820 }}>
          <div className="row between"><h3 style={{ margin: 0 }}>v{r.version} — {r.title}</h3>{r.version === d.version ? <Badge kind="ok">Versi saat ini</Badge> : <span className="muted small">{fmtDate(r.released_at)}</span>}</div>
          <Markdown text={r.notes} />
          {r.articles.length > 0 && <p className="small" style={{ marginBottom: 0 }}>Panduan/FAQ terkait: {r.articles.map((a, i) => <span key={a.slug}>{i ? ', ' : ''}<Link href={a.kind === 'GUIDE' ? `/help?a=${a.slug}` : '/help/faq'}>{a.title}</Link></span>)}</p>}
        </section>))}
    </>
  );
}

/* ===== "Apa yang baru" — muncul sekali saat user pertama membuka versi baru ===== */
const WN_SECS = 20;
export function WhatsNew() {
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(0);
  useEffect(() => { api('/api/help/releases', 'GET', undefined, { background: true }).then(r => { if (r.unseen) setD(r); }).catch(() => {}); }, []);
  // Semua versi sejak terakhir dilihat (maks. 6), terbaru di atas — agar user yang melewatkan beberapa update tetap mendapat informasi lengkap
  const list = useMemo(() => {
    if (!d) return [];
    const v = s => String(s || '0').split('.').map(Number).reduce((a, n) => a * 1000 + (n || 0), 0);
    const seen = v(d.last_seen);
    return d.releases.filter(r => v(r.version) <= v(d.version) && (!d.last_seen || v(r.version) > seen)).slice(0, d.last_seen ? 6 : 1);
  }, [d]);
  // Tutup otomatis dengan hitung mundur; berhenti sementara saat disentuh/diarahkan, berhenti total bila pengguna membuka detail
  const [left, setLeft] = useState(WN_SECS);
  const [hold, setHold] = useState(false);
  const [stopped, setStopped] = useState(false);
  const show = !!(d && list.length);
  useEffect(() => {
    if (!show || hold || stopped) return;
    const t = setInterval(() => setLeft(x => Math.max(0, x - 1)), 1000);
    return () => clearInterval(t);
  }, [show, hold, stopped]);
  const close = useCallback(() => { api('/api/help/seen', 'POST', undefined, { background: true }).catch(() => {}); setD(null); }, []);
  useEffect(() => { if (show && left === 0) close(); }, [show, left, close]);
  if (!show) return null;
  return (
    <div className="modal-bg" onMouseDown={e => e.target === e.currentTarget && close()}>
      <div className="modal wide whatsnew" role="dialog" aria-modal="true" aria-label="Apa yang baru"
        onPointerEnter={() => setHold(true)} onPointerLeave={() => setHold(false)} onTouchStart={() => setHold(true)}>
        {!stopped && <i className="wn-timer" aria-hidden="true" style={{ width: `${(left / WN_SECS) * 100}%` }} />}
        <h3 className="row"><Sparkles size={20} /> Aplikasi telah diperbarui ke v{d.version}
          <InfoTip>Jika ada menu yang terasa berbeda, buka <b>Bantuan</b> (ikon ?) untuk panduan lengkap. Tampilan ini hanya muncul sekali per pembaruan.</InfoTip></h3>
        <p className="muted small" style={{ marginTop: 0 }}>{d.last_seen ? <>Terakhir Anda membuka v{d.last_seen}. {list.length > 1 ? `Ada ${list.length} pembaruan sejak itu:` : 'Perubahan pada versi ini:'}</> : 'Perubahan pada versi ini:'}</p>
        <div className="wn-list">{list.map((r, i) => (
          <section key={r.version} className={`wn-item${open === i ? ' open' : ''}`}>
            <button className="wn-h" onClick={() => { setStopped(true); setOpen(open === i ? -1 : i); }} aria-expanded={open === i}>
              <span><b>v{r.version}</b> — {r.title}</span><span className="muted small">{fmtDate(r.released_at)} <ChevronDown size={16} style={{ transform: open === i ? 'rotate(180deg)' : 'none', verticalAlign: 'middle' }} /></span></button>
            {open === i && <div className="wn-b"><Markdown text={r.notes} />
              {r.articles.length > 0 && <p className="small" style={{ marginBottom: 0 }}>Pelajari: {r.articles.map((a, j) => <span key={a.slug}>{j ? ', ' : ''}<Link href={a.kind === 'GUIDE' ? `/help?a=${a.slug}` : '/help/faq'} onClick={close}>{a.title}</Link></span>)}</p>}</div>}
          </section>))}</div>
        <div className="row end" style={{ marginTop: 12 }}><Link className="btn" href="/help/releases" onClick={close}>Semua catatan rilis</Link>
          <button className="btn primary" onClick={close}>Mengerti{!stopped && <span className="pwa-count">{hold ? '❚❚' : `${left}s`}</span>}</button></div>
      </div>
    </div>
  );
}
