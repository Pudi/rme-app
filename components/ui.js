'use client';
import { createPortal } from 'react-dom';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';

/* ---------- Toast ---------- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  // Notifikasi singkat: hitung mundur terlihat (bilah menipis), bisa ditutup manual, keluar dengan animasi
  const close = useCallback(id => {
    setItems(xs => xs.map(x => (x.id === id ? { ...x, out: true } : x)));
    setTimeout(() => setItems(xs => xs.filter(x => x.id !== id)), 220);
  }, []);
  const toast = useCallback((title, message = '', kind = 'ok', ms = 4500) => {
    const id = Math.random().toString(36).slice(2);
    const dur = Math.min(ms, 7000);
    setItems(xs => [...xs.slice(-3), { id, title, message, kind, dur }]);
    setTimeout(() => close(id), dur);
  }, [close]);
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div id="toasts" aria-live="assertive">
        {items.map(t => (
          <div key={t.id} className={`toast ${t.kind}${t.out ? ' out' : ''}`} role="alert" style={{ '--dur': `${t.dur}ms` }}>
            <button className="toast-x" onClick={() => close(t.id)} aria-label="Tutup">×</button>
            <b>{t.title}</b>{t.message}
            <i className="toast-bar" aria-hidden="true" />
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- InfoTip: ikon ⓘ, keterangan muncul saat diarahkan/diketuk (hilang timbul) ---------- */
export function InfoTip({ children, label = 'Informasi' }) {
  return (
    <span className="infotip" tabIndex={0} role="button" aria-label={label}>
      <span className="infotip-i" aria-hidden="true">i</span>
      <span className="infotip-pop" role="tooltip">{children}</span>
    </span>
  );
}

/* ---------- Modal ---------- */
export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const k = e => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  // portal ke <body>: dialog selalu di atas header lengket/kartu yang membentuk stacking context
  const node = (
    <div className="modal-bg" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className={`modal has-body${wide ? ' xl' : ''}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="modal-head"><h3>{title}</h3></div>
        <div className="modal-body">{children}</div>
        {/* tanpa footer → tombol Tutup bawaan agar setiap dialog bisa dibatalkan; footer={false} untuk menonaktifkan */}
        {footer !== false && <div className="modal-foot row end">{footer || <button className="btn" onClick={onClose}>Tutup</button>}</div>}
      </div>
    </div>
  );
  return typeof document === 'undefined' ? node : createPortal(node, document.body);
}

/* ---------- Badge ---------- */
export const Badge = ({ kind = '', children }) => <span className={`badge ${kind}`}>{children}</span>;

export function UserStatus({ u }) {
  if (!u.active) return <Badge kind="gray">Nonaktif</Badge>;
  if (u.locked) return <Badge kind="bad">Terkunci</Badge>;
  return <Badge kind="ok">Aktif</Badge>;
}
