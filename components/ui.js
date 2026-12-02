'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';

/* ---------- Toast ---------- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const toast = useCallback((title, message = '', kind = 'ok', ms = 6000) => {
    const id = Math.random().toString(36).slice(2);
    setItems(xs => [...xs, { id, title, message, kind }]);
    setTimeout(() => setItems(xs => xs.filter(x => x.id !== id)), ms);
  }, []);
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div id="toasts" aria-live="assertive">
        {items.map(t => (
          <div key={t.id} className={`toast ${t.kind}`} role="alert">
            <b>{t.title}</b>{t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- Modal ---------- */
export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const k = e => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className={`modal has-body${wide ? ' xl' : ''}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="modal-head"><h3>{title}</h3></div>
        <div className="modal-body">{children}</div>
        {/* tanpa footer → tombol Tutup bawaan agar setiap dialog bisa dibatalkan; footer={false} untuk menonaktifkan */}
        {footer !== false && <div className="modal-foot row end">{footer || <button className="btn" onClick={onClose}>Tutup</button>}</div>}
      </div>
    </div>
  );
}

/* ---------- Badge ---------- */
export const Badge = ({ kind = '', children }) => <span className={`badge ${kind}`}>{children}</span>;

export function UserStatus({ u }) {
  if (!u.active) return <Badge kind="gray">Nonaktif</Badge>;
  if (u.locked) return <Badge kind="bad">Terkunci</Badge>;
  return <Badge kind="ok">Aktif</Badge>;
}
