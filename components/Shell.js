'use client';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useToast, Badge } from './ui';
import { api, fmtTime } from '@/lib/client';

const MeCtx = createContext(null);
export const useMe = () => useContext(MeCtx);

const NAV = [
  { href: '/dashboard', label: 'Beranda' },
  { href: '/users', label: 'Master User', sec: 'Master', perm: 'master_user' },
  { href: '/groups', label: 'Golongan User', sec: 'Master', perm: 'master_user' },
  { href: '/log', label: 'Log Login', sec: 'Master', perm: 'master_user' },
  { href: '/security', label: 'Keamanan Saya', sec: 'Akun' },
];

export default function Shell({ me, children }) {
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [notifs, setNotifs] = useState({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const lastMax = useRef(0);

  // User yang masih memakai password awal diarahkan ke halaman Keamanan Saya
  useEffect(() => {
    if (me.must_change && pathname !== '/security') {
      router.replace('/security');
      toast('Ganti password', 'Anda masih memakai password awal. Segera ganti di Keamanan Saya.', 'warn', 10000);
    }
  }, [me.must_change, pathname, router, toast]);

  // Polling notifikasi; notifikasi baru juga ditampilkan sebagai toast & notifikasi browser
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const r = await api('/api/notifications');
        if (!alive) return;
        setNotifs(r);
        const fresh = r.items.filter(i => !i.is_read && i.id > lastMax.current);
        if (lastMax.current) {
          fresh.reverse().forEach(i => {
            toast(i.title, i.message, i.level === 'danger' ? 'danger' : 'warn', 10000);
            if ('Notification' in window && Notification.permission === 'granted') new Notification(i.title, { body: i.message });
          });
        }
        lastMax.current = Math.max(lastMax.current, ...r.items.map(i => i.id), 1);
      } catch (e) {
        if (e.status === 401) router.replace('/login');
      }
    };
    poll();
    const t = setInterval(poll, 8000);
    return () => { alive = false; clearInterval(t); };
  }, [router, toast]);

  useEffect(() => {
    if (!open) return;
    const close = e => { if (!e.target.closest('.bell')) setOpen(false); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [open]);

  async function toggleBell() {
    const next = !open;
    setOpen(next);
    if (next && notifs.unread) {
      await api('/api/notifications/read', 'POST');
      setTimeout(() => setNotifs(n => ({ ...n, unread: 0 })), 600);
    }
  }
  async function logout() {
    await api('/api/auth/logout', 'POST');
    router.replace('/login');
    router.refresh();
  }

  const items = NAV.filter(n => !n.perm || me.permissions.includes(n.perm));
  let sec = null;

  return (
    <MeCtx.Provider value={me}>
      <div className="app">
        <aside className="side">
          <div className="logo"><i>RM</i><b>RME</b></div>
          <nav>
            {items.map(n => {
              const header = n.sec && n.sec !== sec ? (sec = n.sec) : null;
              return (
                <div key={n.href}>
                  {header && <div className="sec">{header}</div>}
                  <Link href={n.href} className={pathname === n.href ? 'on' : ''}>{n.label}</Link>
                </div>
              );
            })}
          </nav>
        </aside>
        <main className="main">
          <div className="top">
            <div><b>{me.nama}</b> <Badge>{me.group_nama}</Badge></div>
            <div className="row">
              <div className="bell">
                <button className="btn" onClick={toggleBell} aria-label={`Notifikasi, ${notifs.unread} belum dibaca`}>
                  🔔{notifs.unread > 0 && <span className="n">{notifs.unread}</span>}
                </button>
                {open && (
                  <div className="card dropdown">
                    {notifs.items.length ? notifs.items.map(i => (
                      <div key={i.id} className={`notif ${i.is_read ? '' : 'unread'} ${i.level}`}>
                        <b>{i.title}</b><div className="small">{i.message}</div><div className="muted small">{fmtTime(i.created_at)}</div>
                      </div>
                    )) : <div className="notif muted">Belum ada notifikasi.</div>}
                  </div>
                )}
              </div>
              <button className="btn" onClick={logout}>Keluar</button>
            </div>
          </div>
          {children}
        </main>
      </div>
    </MeCtx.Provider>
  );
}
