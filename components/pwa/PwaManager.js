'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, Download, RefreshCw, Share, SquarePlus, X } from 'lucide-react';
import { isStandalone, platform, canNotify, notify, ls } from '@/lib/pwa-client';
import { useToast } from '../ui';

const CHECK_MS = 5 * 60 * 1000;          // cek pembaruan tiap 5 menit (dan saat aplikasi kembali dibuka)
const INSTALL_SNOOZE = 14 * 86400000;   // ajakan pasang disembunyikan 14 hari bila ditutup
const K = { from: 'rme.updatedFrom', installHide: 'rme.installHide', notified: 'rme.updateNotified', notifAsk: 'rme.notifAskHide' };
const firstLines = s => String(s || '').split('\n').map(l => l.replace(/^[-*]\s*/, '').replace(/\*\*/g, '').trim()).filter(Boolean).slice(0, 3);

/* PWA: registrasi service worker, deteksi versi baru (banner + notifikasi perangkat), ajakan pasang (Android/iOS),
   dan pesan "telah diperbarui" pada muat pertama setelah update. Dipasang di root layout. */
export default function PwaManager({ version, build }) {
  const toast = useToast();
  const [update, setUpdate] = useState(null);      // { version, title, notes }
  const [applyingUi, setApplyingUi] = useState(false);
  const [left, setLeft] = useState(0);              // hitung mundur tutup otomatis kartu pembaruan
  const UPDATE_SECS = 12;
  useEffect(() => {
    if (!update || applyingUi) return;
    setLeft(UPDATE_SECS);
    const t = setInterval(() => setLeft(s => { if (s <= 1) { clearInterval(t); setUpdate(null); return 0; } return s - 1; }), 1000);
    return () => clearInterval(t);
  }, [update, applyingUi]);
  const [install, setInstall] = useState(null);    // 'android' | 'ios'
  const [notifAsk, setNotifAsk] = useState(false);
  const deferred = useRef(null);
  const reg = useRef(null);
  const reloading = useRef(false);
  const applying = useRef(false);

  const fetchInfo = useCallback(async () => {
    try { const r = await fetch('/api/version', { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; }
  }, []);
  const announce = useCallback(async (info) => {
    const i = info || await fetchInfo();
    const same = !i?.version || i.version === version; // deploy perbaikan tanpa naik versi
    const u = same ? { version: '', title: 'Perbaikan & penyempurnaan sistem', notes: ['Peningkatan stabilitas dan perbaikan kecil.'] }
      : { version: i.version, title: i.release?.title || '', notes: firstLines(i.release?.notes) };
    setUpdate(u);
    // Notifikasi perangkat sekali per build bila aplikasi sedang di latar belakang
    if (document.hidden && ls.get(K.notified) !== (i?.build || u.version)) {
      ls.set(K.notified, i?.build || u.version);
      notify(`Pembaruan RME${u.version ? ` v${u.version}` : ''} tersedia`, u.title || 'Buka aplikasi untuk memperbarui.', { tag: 'rme-update', reload: true });
    }
  }, [fetchInfo, version]);

  const check = useCallback(async () => {
    if (reg.current) { try { await reg.current.update(); } catch { /* offline */ } }
    // Cadangan untuk browser tanpa service worker (atau SW belum aktif): bandingkan build server
    const info = await fetchInfo();
    if (info && info.build && info.build !== build && !(reg.current?.waiting)) announce(info);
  }, [announce, build, fetchInfo]);

  // 1) Pesan setelah pembaruan diterapkan
  useEffect(() => {
    const from = ls.get(K.from);
    if (from && from !== version) toast(`Aplikasi diperbarui ke v${version}`, `Sebelumnya v${from}. Lihat Bantuan › Catatan Rilis.`, 'ok', 4000);
    if (from) ls.del(K.from);
  }, [version, toast]);

  // 2) Service worker + deteksi pembaruan
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let timer;
    // Muat ulang HANYA bila pengguna menekan "Perbarui sekarang" (bukan saat SW pertama kali mengambil alih halaman)
    const onCtrl = () => { if (!applying.current || reloading.current) return; reloading.current = true; window.location.reload(); };
    navigator.serviceWorker.addEventListener('controllerchange', onCtrl);
    const onMsg = e => { if (e.data?.type === 'APPLY_UPDATE') apply(); };
    navigator.serviceWorker.addEventListener('message', onMsg);
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).then(r => {
      reg.current = r;
      const watch = w => w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) announce(); });
      if (r.waiting && navigator.serviceWorker.controller) announce();
      watch(r.installing);
      r.addEventListener('updatefound', () => watch(r.installing));
    }).catch(() => {});
    timer = setInterval(check, CHECK_MS);
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    window.addEventListener('online', check);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onVis); window.removeEventListener('online', check);
      navigator.serviceWorker.removeEventListener('controllerchange', onCtrl); navigator.serviceWorker.removeEventListener('message', onMsg); };
  }, [announce, check]); // eslint-disable-line react-hooks/exhaustive-deps

  // 3) Ajakan pasang aplikasi
  useEffect(() => {
    if (isStandalone()) { if (canNotify() && Notification.permission === 'default' && !ls.get(K.notifAsk)) setNotifAsk(true); return; }
    if (Date.now() - Number(ls.get(K.installHide) || 0) < INSTALL_SNOOZE) return;
    const onPrompt = e => { e.preventDefault(); deferred.current = e; setInstall('android'); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    const onInstalled = () => { setInstall(null); toast('Aplikasi terpasang', 'RME Notopuro kini ada di layar utama perangkat Anda.', 'ok'); };
    window.addEventListener('appinstalled', onInstalled);
    const t = platform() === 'ios' ? setTimeout(() => setInstall('ios'), 6000) : null; // tunda agar info pembaruan terbaca dulu
    return () => { clearTimeout(t); window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, [toast]);

  function apply() {
    applying.current = true;
    ls.set(K.from, version);
    const w = reg.current?.waiting;
    setApplyingUi(true);
    if (w) { w.postMessage({ type: 'SKIP_WAITING' }); setTimeout(() => { if (!reloading.current) window.location.reload(); }, 1200); }
    else window.location.reload();
  }
  async function doInstall() {
    const e = deferred.current; if (!e) return;
    e.prompt(); const r = await e.userChoice.catch(() => null);
    deferred.current = null; setInstall(null);
    if (r?.outcome !== 'accepted') ls.set(K.installHide, String(Date.now()));
  }
  async function askNotif() {
    const p = await Notification.requestPermission().catch(() => 'denied');
    setNotifAsk(false); ls.set(K.notifAsk, '1');
    if (p === 'granted') { import('@/lib/push-client').then(m => m.ensurePush()).catch(() => {}); toast('Notifikasi aktif', 'Anda akan diberi tahu saat ada pembaruan & notifikasi sistem.', 'ok'); notify('Notifikasi RME aktif', 'Contoh notifikasi pembaruan sistem.', { tag: 'rme-test' }); }
  }

  return (
    <>
      {update && (
        <div className="pwa-update" role="alert" aria-live="assertive">
          <span className="pwa-update-ic"><RefreshCw size={20} /></span>
          <div className="pwa-update-t">
            <b>Pembaruan tersedia{update.version ? ` — v${update.version}` : ''}</b>
            {update.title && <span>{update.title}</span>}
            {update.notes.length > 0 && <ul>{update.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
            <small>Simpan pekerjaan yang sedang diisi sebelum memperbarui.</small>
          </div>
          <div className="pwa-update-a"><button className="btn primary" onClick={apply} disabled={applyingUi}>{applyingUi ? 'Memperbarui…' : 'Perbarui sekarang'}</button>
            {!applyingUi && <button className="btn" onClick={() => setUpdate(null)}>Nanti <span className="pwa-count">{left}s</span></button>}</div>
          {!applyingUi && <i className="pwa-timer" aria-hidden="true" style={{ animationDuration: `${UPDATE_SECS}s` }} key={update.version || 'u'} />}
        </div>)}
      {!update && install && (
        <div className="pwa-install" role="dialog" aria-label="Pasang aplikasi">
          <img src="/icons/icon-192.png" alt="" width={44} height={44} />
          <div className="pwa-install-t"><b>Pasang RME Notopuro</b>
            {install === 'android' ? <span>Buka lebih cepat dari layar utama, tampilan layar penuh, dan notifikasi pembaruan.</span>
              : <span>Di Safari: ketuk <Share size={14} aria-label="Bagikan" /> <b>Bagikan</b>, lalu <SquarePlus size={14} aria-hidden="true" /> <b>Tambahkan ke Layar Utama</b>.</span>}</div>
          {install === 'android' && <button className="btn primary sm" onClick={doInstall}><Download size={14} /> Pasang</button>}
          <button className="icon-btn" aria-label="Tutup" onClick={() => { setInstall(null); ls.set(K.installHide, String(Date.now())); }}><X size={16} /></button>
        </div>)}
      {!update && !install && notifAsk && (
        <div className="pwa-install" role="dialog" aria-label="Aktifkan notifikasi">
          <span className="pwa-update-ic"><BellRing size={20} /></span>
          <div className="pwa-install-t"><b>Aktifkan notifikasi?</b><span>Dapatkan pemberitahuan saat aplikasi diperbarui dan saat ada notifikasi sistem.</span></div>
          <button className="btn primary sm" onClick={askNotif}>Aktifkan</button>
          <button className="icon-btn" aria-label="Tutup" onClick={() => { setNotifAsk(false); ls.set(K.notifAsk, '1'); }}><X size={16} /></button>
        </div>)}
    </>
  );
}
