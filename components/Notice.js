'use client';
import { CircleAlert, CircleCheck, TriangleAlert, Info, X } from 'lucide-react';

const ICON = { error: CircleAlert, warning: TriangleAlert, success: CircleCheck, info: Info };

// Notifikasi bercode sesuai blueprint: judul, pesan, kode (mis. AUTH-001)
export default function Notice({ type = 'error', title, message, code, onClose, children }) {
  const Icon = ICON[type] || Info;
  return (
    <div className={`notice ${type}`} role={type === 'error' || type === 'warning' ? 'alert' : 'status'}>
      <Icon size={18} aria-hidden="true" />
      <div style={{ flex: 1, minWidth: 0 }}>
        {title && <strong>{title}</strong>}
        {message && <p>{message}</p>}
        {children}
        {code && <small>{code}</small>}
      </div>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Tutup notifikasi"
          style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: 2, opacity: .7 }}>
          <X size={16} />
        </button>
      )}
    </div>
  );
}
