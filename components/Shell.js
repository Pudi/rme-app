'use client';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, LogOut, Hospital, GraduationCap, LayoutDashboard, Users, Layers, ScrollText, LifeBuoy, ShieldCheck } from 'lucide-react';
import { useToast, Badge } from './ui';
import { api, fmtTime, fmtDate } from '@/lib/client';

const MeCtx = createContext(null);
export const useMe = () => useContext(MeCtx);

const NAV = [
  { href: '/dashboard', label: 'Beranda', icon: LayoutDashboard },
  { href: '/users', label: 'Master User', sec: 'Master', perm: 'master_user', icon: Users },
  { href: '/groups', label: 'Golongan User', sec: 'Master', perm: 'master_user', icon: Layers },
  { href: '/ppds', label: 'Akses PPDS', sec: 'Master', perm: 'akses_ppds', icon: GraduationCap },
  { href: '/recovery', label: 'Pemulihan Akun', sec: 'Keamanan', perm: 'master_user', icon: LifeBuoy },
  { href: '/log', label: 'Audit Login', sec: 'Keamanan', perm: 'master_user', icon: ScrollText },
  { href: '/security', label: 'Keamanan Saya', sec: 'Akun', icon: ShieldCheck },
];

// Banner identitas & konteks penugasan PPDS (blueprint PPDS: tampilan identitas dan role)
export function PpdsBanner({ ppds }) {
  if (!ppds) return null;
  const r = ppds.rotation;
  return (
    <div className="ppds-banner" role="note">
      <GraduationCap size={20} aria-hidden="true" />
      <div>
        <b>PPDS · {ppds.program}{ppds.tingkat ? ` (${ppds.tingkat})` : ''}</b> — {ppds.institusi}
        {r && <div className="meta">
          <span>Rotasi: <b>{r.unit}</b></span><span>Supervisor: <b>{r.supervisor}</b></span>
          <span>Berlaku s/d {fmtDate(r.end)}</span>
        </div>}
        <div className="meta">Dokumentasi Anda tercatat atas nama Anda sendiri dan berstatus draft hingga direview supervisor.</div>
      </div>
    </div>
  );
}

export default function Shell({ me, children }) {
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [notifs, setNotifs] = useState({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const lastMax = useRef(0);

  useEffect(() => {
    if (me.must_change && pathname !== '/security') {
      router.replace('/security');
      toast('Ganti password', 'Anda wajib mengganti password sebelum melanjutkan.', 'warn', 10000);
    }
  }, [me.must_change, pathname, router, toast]);

  // Polling notifikasi sebagai permintaan latar belakang (tidak memperpanjang sesi tidak aktif)
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const r = await api('/api/notifications', 'GET', undefined, { background: true });
        if (!alive) return;
        setNotifs(r);
        const fresh = r.items.filter(i => !i.is_read && i.id > lastMax.current);
        if (lastMax.current) {
          fresh.reverse().forEach(i => {
            toast(i.title, i.message, i.level === 'danger' ? 'danger' : i.level === 'info' ? 'ok' : 'warn', 10000);
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) new Notification(i.title, { body: i.message });
          });
        }
        lastMax.current = Math.max(lastMax.current, ...r.items.map(i => i.id), 1);
      } catch (e) {
        if (e.status === 401) router.replace('/login?reason=idle');
      }
    };
    poll();
    const t = setInterval(poll, 15000);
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
      await api('/api/notifications/read', 'POST', undefined, { background: true });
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
          <div className="logo"><i><Hospital size={20} aria-hidden="true" /></i><div><b>RME NOTOPURO</b><div className="muted small">RSUD R.T. Notopuro</div></div></div>
          <nav aria-label="Menu utama">
            {items.map(n => {
              const header = n.sec && n.sec !== sec ? (sec = n.sec) : null;
              const Icon = n.icon;
              return (
                <div key={n.href}>
                  {header && <div className="sec">{header}</div>}
                  <Link href={n.href} className={pathname === n.href ? 'on' : ''} aria-current={pathname === n.href ? 'page' : undefined}>
                    <Icon size={17} aria-hidden="true" /> {n.label}
                  </Link>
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
                <button className="btn icon" onClick={toggleBell} aria-label={`Notifikasi, ${notifs.unread} belum dibaca`}>
                  <Bell size={19} />{notifs.unread > 0 && <span className="n">{notifs.unread}</span>}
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
              <button className="btn" onClick={logout}><LogOut size={17} aria-hidden="true" /> <span className="hide-sm">Keluar</span></button>
            </div>
          </div>
          <PpdsBanner ppds={me.ppds} />
          {children}
        </main>
      </div>
    </MeCtx.Provider>
  );
}
