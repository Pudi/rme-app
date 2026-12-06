'use client';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, LogOut, Hospital, GraduationCap, ChevronRight, Menu as MenuIcon, X, MessageCircle, CircleHelp, ShieldCheck, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { WhatsNew } from './help/HelpViews';
import { notify, canNotify } from '@/lib/pwa-client';
import { useToast, Badge } from './ui';
import OfflineBar from './OfflineBar';
import Icon from './Icon';
import { api, fmtTime, fmtDate } from '@/lib/client';
import { menuHref } from '@/lib/abac';
import { startRealtime, stopRealtime, useRealtime, realtimeOn } from '@/lib/realtime-client';
import { ensurePush, unsubscribePush } from '@/lib/push-client';

export const MeCtx = createContext(null);
export const useMe = () => useContext(MeCtx)?.me;
/* Hak akses di browser (hanya untuk tampilan; server tetap memeriksa ulang setiap permintaan) */
export function useCan(code) {
  const p = useContext(MeCtx)?.perms?.[code];
  return { read: !!p, write: p === 'RW' };
}

export function PpdsBanner({ ppds }) {
  if (!ppds) return null;
  const r = ppds.rotation;
  return (
    <div className="ppds-banner" role="note">
      <GraduationCap size={20} aria-hidden="true" />
      <div>
        <b>PPDS · {ppds.program}{ppds.tingkat ? ` (${ppds.tingkat})` : ''}</b> — {ppds.institusi}
        {r && <div className="meta"><span>Rotasi: <b>{r.unit}</b></span><span>Supervisor: <b>{r.supervisor}</b></span><span>Berlaku s/d {fmtDate(r.end)}</span></div>}
        <div className="meta">Dokumentasi Anda tercatat atas nama Anda sendiri dan berstatus draft hingga direview supervisor.</div>
      </div>
    </div>
  );
}

// Badge "Baca saja" untuk halaman yang hanya boleh dibaca
export function ReadOnlyBadge({ code }) {
  const { write } = useCan(code);
  return write ? null : <Badge kind="gray">Mode baca saja</Badge>;
}

function containsPath(node, pathname) {
  if (node.kind === 'PAGE') return pathname === menuHref(node);
  return node.children.some(c => containsPath(c, pathname));
}

function NavNode({ node, pathname, depth, open, toggle, onExpand }) {
  if (node.kind === 'SECTION') {
    return (<>
      <div className="sec">{node.label}</div>
      {node.children.map(c => <NavNode key={c.code} node={c} pathname={pathname} depth={0} open={open} toggle={toggle} onExpand={onExpand} />)}
    </>);
  }
  if (node.kind === 'GROUP') {
    const isOpen = open[node.code] ?? containsPath(node, pathname);
    return (
      <div className="nav-group">
        <button type="button" className={`nav-item group ${containsPath(node, pathname) ? 'in' : ''}`} style={{ paddingLeft: 10 + depth * 14 }}
          aria-expanded={isOpen} title={node.label} onClick={() => { if (onExpand?.()) { toggle(node.code, true); return; } toggle(node.code, !isOpen); }}>
          <Icon name={node.icon || 'Folder'} /> <span>{node.label}</span>
          <ChevronRight size={15} className="chev" style={{ transform: isOpen ? 'rotate(90deg)' : 'none' }} aria-hidden="true" />
        </button>
        {isOpen && node.children.map(c => <NavNode key={c.code} node={c} pathname={pathname} depth={depth + 1} open={open} toggle={toggle} onExpand={onExpand} />)}
      </div>
    );
  }
  const href = menuHref(node);
  const active = pathname === href;
  return (
    <Link href={href} className={`nav-item ${active ? 'on' : ''}`} style={{ paddingLeft: 10 + depth * 14 }} aria-current={active ? 'page' : undefined} title={node.label}>
      <Icon name={node.icon} /> <span>{node.label}</span>
      {node.status === 'PLANNED' && <i className="plan-dot" title="Dalam pengembangan" aria-label="dalam pengembangan" />}
    </Link>
  );
}

export default function Shell({ me, tree, perms, version, children }) {
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [notifs, setNotifs] = useState({ items: [], unread: 0 });
  const [chatUnread, setChatUnread] = useState(0);
  const [bellOpen, setBellOpen] = useState(false);
  const [drawer, setDrawer] = useState(false);
  // Sidebar ciut (desktop/PWA lebar): hanya ikon; pilihan tersimpan di perangkat. Ctrl+B untuk ciut/lebarkan.
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { try { setCollapsed(localStorage.getItem('rme.sideCollapsed') === '1'); } catch { /* abaikan */ } }, []);
  const setSide = v => { setCollapsed(v); try { localStorage.setItem('rme.sideCollapsed', v ? '1' : '0'); } catch { /* abaikan */ } };
  useEffect(() => { const k = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); setCollapsed(c => { const v = !c; try { localStorage.setItem('rme.sideCollapsed', v ? '1' : '0'); } catch { /* */ } return v; }); } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  const expandIfCollapsed = () => { if (collapsed && window.innerWidth > 800) { setSide(false); return true; } return false; };
  const [open, setOpen] = useState({});
  // v0.52.1 Header tombol (menu, bantuan, chat, notifikasi, akun) tetap terlihat saat halaman digulir
  const topRef = useRef(null);
  useEffect(() => {
    const el = topRef.current; if (!el) return;
    const root = document.documentElement;
    const setH = () => root.style.setProperty('--top-h', `${Math.round(el.getBoundingClientRect().height)}px`);
    const onScroll = () => el.classList.toggle('stuck', window.scrollY > 4);
    setH(); onScroll();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(setH) : null; ro?.observe(el);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { ro?.disconnect(); window.removeEventListener('scroll', onScroll); };
  }, []);
  const lastMax = useRef(0);
  const ctx = useMemo(() => ({ me, perms }), [me, perms]);

  useEffect(() => { try { setOpen(JSON.parse(localStorage.getItem('rme-nav') || '{}')); } catch {} }, []);
  const toggle = (code, v) => setOpen(o => { const n = { ...o, [code]: v }; try { localStorage.setItem('rme-nav', JSON.stringify(n)); } catch {} return n; });
  useEffect(() => { setDrawer(false); }, [pathname]);

  useEffect(() => {
    if (me.must_change && pathname !== '/security') {
      router.replace('/security');
      toast('Ganti password', 'Anda wajib mengganti password sebelum melanjutkan.', 'warn', 10000);
    }
  }, [me.must_change, pathname, router, toast]);

  const pollRef = useRef(null);
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const [r, c] = await Promise.all([api('/api/notifications', 'GET', undefined, { background: true }),
          api('/api/chat/unread', 'GET', undefined, { background: true }).catch(() => ({ unread: 0 }))]);
        if (!alive) return;
        setChatUnread(c.unread);
        setNotifs(r);
        const fresh = r.items.filter(i => !i.is_read && i.id > lastMax.current);
        if (lastMax.current) fresh.reverse().forEach(i => {
          toast(i.title, i.message, i.level === 'danger' ? 'danger' : i.level === 'info' ? 'ok' : 'warn', 10000);
          if (document.hidden) notify(i.title, i.message, { tag: `notif-${i.id}` });
        });
        lastMax.current = Math.max(lastMax.current, ...r.items.map(i => i.id), 1);
      } catch (e) { if (e.status === 401 && e.code !== 'AUTH-008') router.replace('/login?reason=idle'); } // AUTH-008 ditangani api() → /login?reason=replaced
    };
    pollRef.current = poll;
    poll();
    // Real-time (SSE) memberi sinyal seketika; polling hanya cadangan: 15 dtk bila SSE putus, 60 dtk bila tersambung.
    // Tidak polling saat aplikasi/tab tidak terlihat (hemat baterai, kuota & beban database); langsung segarkan saat kembali dibuka
    let last = Date.now();
    const t = setInterval(() => { if (document.hidden) return; if (realtimeOn() && Date.now() - last < 60000) return; last = Date.now(); poll(); }, 15000);
    const onVis = () => { if (!document.hidden) { last = Date.now(); poll(); } };
    document.addEventListener('visibilitychange', onVis);
    const stopRt = startRealtime();
    ensurePush();
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', onVis); stopRt(); pollRef.current = null; };
  }, [router, toast]);
  useRealtime(['notif', 'chat'], () => pollRef.current?.(), { wait: 250 });

  useEffect(() => {
    if (!bellOpen) return;
    const close = e => { if (!e.target.closest('.bell')) setBellOpen(false); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [bellOpen]);

  async function toggleBell() {
    const next = !bellOpen;
    setBellOpen(next);
    if (next && notifs.unread) {
      await api('/api/notifications/read', 'POST', undefined, { background: true });
      setTimeout(() => setNotifs(n => ({ ...n, unread: 0 })), 600);
    }
  }
  async function logout() {
    // Data offline: cegah kehilangan input yang belum terkirim; hapus cache data pasien di perangkat
    const off = await import('@/lib/offline');
    const w = await off.wipeOnLogout();
    if (w.blocked) {
      if (!confirm(`${w.pending} data klinis yang diinput saat offline BELUM terkirim ke server. Keluar sekarang akan MEMBUANG data tersebut.\n\nPilih "Batal" lalu sambungkan internet agar tersinkron otomatis. Tetap keluar?`)) return;
      await off.wipeOnLogout({ force: true });
    }
    stopRealtime();
    await unsubscribePush();
    await api('/api/auth/logout', 'POST');
    router.replace('/login'); router.refresh();
  }

  return (
    <MeCtx.Provider value={ctx}>
      <div className={`app${collapsed ? ' side-collapsed' : ''}`}>
        <aside className={`side ${drawer ? 'open' : ''}`} aria-label="Navigasi">
          <div className="logo"><i className="logo-img"><img src="/brand/logo-rsud-128.png" alt="" width="30" height="30" /></i><div><b>RME NOTOPURO</b><div className="muted small">RSUD R.T. Notopuro</div></div>
            <button className="btn icon drawer-close" onClick={() => setDrawer(false)} aria-label="Tutup menu"><X size={18} /></button>
            <button className="side-toggle" onClick={() => setSide(!collapsed)} aria-label={collapsed ? 'Lebarkan menu' : 'Ciutkan menu'} title={`${collapsed ? 'Lebarkan' : 'Ciutkan'} menu (Ctrl+B)`}>{collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}</button></div>
          <nav aria-label="Menu utama" onClick={e => { if (e.target.closest('a')) setDrawer(false); }}>
            {tree.map(n => <NavNode key={n.code} node={n} pathname={pathname} depth={0} open={open} toggle={toggle} onExpand={expandIfCollapsed} />)}
          </nav>
          <div className="app-version"><span>RME v{version}</span><Link href="/help/releases">Catatan rilis</Link></div>
        </aside>
        {drawer && <div className="drawer-bg" onClick={() => setDrawer(false)} />}
        <main className="main" data-area={/^\/(cts|master|nursing|users|groups|ppds|recovery|log)(\/|$)/.test(pathname || '') ? 'master' : undefined}>
          <div className="top" ref={topRef}>
            <div className="row" style={{ minWidth: 0, flexWrap: 'nowrap' }}>
              <button className="btn icon drawer-btn hb hb-menu" onClick={() => setDrawer(true)} aria-label="Buka menu"><MenuIcon size={19} /></button>
            </div>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <Link className="btn icon hb hb-help" href="/help" aria-label="Panduan, FAQ & catatan rilis" title="Panduan & FAQ"><CircleHelp size={19} /></Link>
              <Link className={`btn icon hb hb-chat ${chatUnread > 0 ? 'has-new' : ''}`} href="/chat" aria-label={`Chat, ${chatUnread} pesan belum dibaca`} title="Chat" style={{ position: 'relative' }}>
                <MessageCircle size={19} />{chatUnread > 0 && <span className="hdr-badge hb-badge">{chatUnread > 99 ? '99+' : chatUnread}</span>}</Link>
              <div className="bell">
                <button className={`btn icon hb hb-bell ${notifs.unread > 0 ? 'has-new' : ''} ${bellOpen ? 'on' : ''}`} onClick={toggleBell} aria-label={`Notifikasi, ${notifs.unread} belum dibaca`} title="Notifikasi">
                  <Bell size={19} />{notifs.unread > 0 && <span className="n hb-badge">{notifs.unread > 99 ? '99+' : notifs.unread}</span>}
                </button>
                {bellOpen && (
                  <div className="card dropdown">
                    {notifs.items.length ? notifs.items.map(i => (
                      <div key={i.id} className={`notif ${i.is_read ? '' : 'unread'} ${i.level}`}>
                        <b>{i.title}</b><div className="small">{i.message}</div><div className="muted small">{fmtTime(i.created_at)}</div>
                      </div>
                    )) : <div className="notif muted">Belum ada notifikasi.</div>}
                    <NotifPermission />
                  </div>
                )}
              </div>
              <OfflineBar userId={me.id} />
              <span className="hb-role" title={`${me.nama} · ${me.group_nama}`}><ShieldCheck size={15} aria-hidden="true" /><span>{me.group_nama}</span></span>
              <button className="btn hb hb-out" onClick={logout} title="Keluar"><LogOut size={18} aria-hidden="true" /> <span className="hide-sm">Keluar</span></button>
            </div>
          </div>
          <PpdsBanner ppds={me.ppds} />
          <WhatsNew />
          {children}
        </main>
      </div>
    </MeCtx.Provider>
  );
}

/* Izin notifikasi perangkat (Android/iOS PWA/desktop) dari menu lonceng */
function NotifPermission() {
  const [p, setP] = useState(null);
  useEffect(() => { setP(canNotify() ? Notification.permission : 'unsupported'); }, []);
  if (!p || p === 'granted') return null;
  return (
    <div className="notif-perm small">
      {p === 'default' && <button className="btn sm" onClick={async e => { e.stopPropagation(); const r = await Notification.requestPermission().catch(() => 'denied'); setP(r); if (r === 'granted') notify('Notifikasi RME aktif', 'Anda akan diberi tahu saat ada pembaruan & notifikasi sistem.', { tag: 'rme-test' }); }}>Aktifkan notifikasi di perangkat ini</button>}
      {p === 'denied' && <span className="muted">Notifikasi perangkat diblokir. Izinkan melalui pengaturan situs/aplikasi di browser.</span>}
      {p === 'unsupported' && <span className="muted">Untuk notifikasi di iPhone/iPad, pasang aplikasi lewat Bagikan › Tambahkan ke Layar Utama (iOS 16.4+).</span>}
    </div>
  );
}
