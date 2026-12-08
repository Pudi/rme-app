'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BadgeCheck, ClipboardList, Eraser, FileSignature, Info, LayoutDashboard, LockKeyhole, ShieldCheck, Stethoscope, FileStack, ScanSearch, FileText } from 'lucide-react';
import { useCan } from '../Shell';

/* DCMS — elemen bersama: label status, ikon domain, hero, pad tanda tangan. Prefix CSS: dc- */
export const DOMAIN = {
  GENERAL: { label: 'Persetujuan Umum', short: 'General Consent', icon: ClipboardList, tone: 'gc', hint: 'Persetujuan pelayanan rutin per episode (bukan pengganti persetujuan tindakan).' },
  INFORM: { label: 'Pemberian Informasi', short: 'Information', icon: Info, tone: 'inf', hint: 'Bukti informasi telah disampaikan & dipahami — bukan persetujuan tindakan.' },
  PRIVACY: { label: 'Privasi & Data', short: 'Privacy', icon: LockKeyhole, tone: 'prv', hint: 'Pilihan pasien atas komunikasi, keluarga penerima info, dan pemakaian data sekunder.' },
  SPECIAL: { label: 'Persetujuan Tindakan', short: 'Special Consent', icon: Stethoscope, tone: 'sc', hint: 'Tindakan/prosedur berisiko: dijelaskan dokter, disaksikan, diverifikasi Consent Gate.' },
};
export const DECISION = {
  PENDING: ['Menunggu keputusan', 'mute'], ACCEPTED: ['Setuju', 'ok'], REJECTED: ['Menolak', 'bad'], PARTIAL: ['Sebagian', 'warn'], DEFERRED: ['Ditunda', 'warn'],
  WITHDRAWN: ['Ditarik', 'bad'], NOT_APPLICABLE: ['—', 'mute'], ACKNOWLEDGED: ['Dipahami', 'ok'], NEEDS_CLARIFICATION: ['Perlu penjelasan ulang', 'warn'],
  DECLINED_TO_ACKNOWLEDGE: ['Tidak bersedia mengonfirmasi', 'warn'], NOT_DELIVERED: ['Belum dijelaskan', 'mute'], DELIVERED: ['Sudah dijelaskan', 'info'],
};
export const LIFE = {
  DRAFT: ['Draft', 'mute'], ACTIVE: ['Aktif', 'ok'], WITHDRAWN: ['Ditarik', 'bad'], REVOKED: ['Dibatalkan otoritas', 'bad'], EXPIRED: ['Kedaluwarsa', 'warn'],
  SUPERSEDED: ['Digantikan', 'mute'], ARCHIVED: ['Diarsipkan', 'mute'],
};
export const VERIFY = { PENDING: ['Belum final', 'mute'], VALID: ['Valid', 'ok'], INVALID: ['Tidak valid', 'bad'], EXPIRED: ['Kedaluwarsa', 'warn'], SUPERSEDED: ['Digantikan', 'mute'] };
export const AUTH = { PIN: 'PIN pasien', OTP: 'OTP', STAFF_ASSISTED: 'Verifikasi petugas', BIOMETRIC: 'Biometrik', PSRE: 'TTE tersertifikasi (PSrE)' };
export const EVENT = {
  CREATED: 'Draft dibuat', STEP_SAVED: 'Isian disimpan', DECISION_CAPTURED: 'Keputusan dicatat', AUTH_SUCCESS: 'Autentikasi berhasil', AUTH_FAILED: 'Autentikasi gagal',
  AUTH_EXPIRED: 'Autentikasi kedaluwarsa', OTP_SENT: 'OTP dikirim', SIGNED: 'Ditandatangani', FINALIZED: 'Difinalisasi', WITHDRAWN: 'Ditarik pasien/wakil', REVOKED: 'Dibatalkan otoritas',
  DRAFT_VOIDED: 'Draft dibatalkan', EXPIRED: 'Kedaluwarsa', INTEGRITY_FAILED: 'Integritas GAGAL', DOCUMENT_ACCESSED: 'Dokumen diakses/dicetak', GATE_BLOCKED: 'Diblokir Consent Gate',
  GATE_WARNED: 'Peringatan Consent Gate', EMERGENCY_EXCEPTION: 'Pengecualian gawat darurat', EMERGENCY_REVIEWED: 'Pengecualian direview', TEMPLATE_SUBMIT: 'Template diajukan',
  TEMPLATE_APPROVE: 'Template disahkan', TEMPLATE_RETIRE: 'Template dipensiunkan', GATE_RULE_SAVED: 'Aturan gate diubah',
};
export const Pill = ({ map, v, children }) => { const [t, k] = map[v] || [v || '—', 'mute']; return <span className={`dc-pill ${k}`}>{children}{t}</span>; };
export const decisionOf = r => (r.domain === 'INFORM' ? r.delivery_status : r.decision_status);
export const fmt = t => (t ? new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
export const fmtD = t => (t ? new Date(t).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric' }) : '-');

const NAV = [['svc.consent.dashboard', '/persetujuan', 'Dashboard', LayoutDashboard], ['svc.consent.docs', '/persetujuan/dokumen', 'Dokumen & Surat', FileText], ['svc.consent.review', '/persetujuan/review', 'Review & Audit', ScanSearch],
  ['svc.consent.template', '/persetujuan/template', 'Template & Gate', FileStack]];
export function DcHero({ title, sub, active, right, children }) {
  const perms = NAV.map(([c]) => useCan(c).read); // eslint-disable-line react-hooks/rules-of-hooks
  return (
    <header className="dc-hero">
      <span className="dc-orb a" aria-hidden="true" /><span className="dc-orb b" aria-hidden="true" />
      <div className="dc-hero-top">
        <span className="dc-hero-ic" aria-hidden="true"><FileSignature size={22} /></span>
        <div className="dc-hero-t"><small>Dokumen & Persetujuan Pasien</small><h2>{title}</h2>{sub && <span className="dc-hero-sub">{sub}</span>}</div>
        {right && <div className="dc-hero-right">{right}</div>}
      </div>
      <nav className="dc-nav" aria-label="Menu persetujuan">
        {NAV.map(([c, href, label, I], i) => perms[i] && <Link key={c} href={href} className={active === c ? 'on' : ''} aria-current={active === c ? 'page' : undefined}><I size={15} aria-hidden="true" />{label}</Link>)}
      </nav>
      {children}
    </header>
  );
}
export const Empty = ({ icon: I = ShieldCheck, title, children }) => <div className="dc-empty"><span aria-hidden="true"><I size={26} /></span><b>{title}</b>{children && <p>{children}</p>}</div>;
export const Skel = ({ n = 3, h = 80 }) => <div className="dc-skel">{Array.from({ length: n }, (_, i) => <span key={i} style={{ height: h, '--i': i }} />)}</div>;
export const ValidMark = () => <BadgeCheck size={14} aria-hidden="true" />;

/* Pad tanda tangan (canvas, pointer events). Hasil PNG data URL; tinta selalu gelap di atas latar putih agar tercetak jelas. */
export function SignaturePad({ label, onChange, height = 180 }) {
  const ref = useRef(null); const drawing = useRef(false); const last = useRef(null); const strokes = useRef(0);
  const [empty, setEmpty] = useState(true);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const fit = () => { const r = c.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1; c.width = r.width * dpr; c.height = r.height * dpr;
      const x = c.getContext('2d'); x.scale(dpr, dpr); x.fillStyle = '#fff'; x.fillRect(0, 0, r.width, r.height); x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#0f172a'; setEmpty(true); strokes.current = 0; onChange?.(null); };
    fit();
    const ro = new ResizeObserver(() => { if (!strokes.current) fit(); }); ro.observe(c);
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pos = e => { const r = ref.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, e.pressure || .5]; };
  const down = e => { e.preventDefault(); ref.current.setPointerCapture(e.pointerId); drawing.current = true; last.current = pos(e); };
  const move = e => {
    if (!drawing.current) return; const [x, y, p] = pos(e); const [lx, ly] = last.current; const g = ref.current.getContext('2d');
    g.lineWidth = 1.6 + p * 2.2; g.beginPath(); g.moveTo(lx, ly); g.lineTo(x, y); g.stroke(); last.current = [x, y, p];
  };
  const up = () => { if (!drawing.current) return; drawing.current = false; strokes.current += 1; setEmpty(false); onChange?.(ref.current.toDataURL('image/png')); };
  const clear = () => { const c = ref.current; const r = c.getBoundingClientRect(); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, r.width, r.height); strokes.current = 0; setEmpty(true); onChange?.(null); };
  return (
    <div className={`dc-sig${empty ? ' empty' : ''}`}>
      <div className="dc-sig-h"><b>{label}</b><button type="button" className="btn sm" onClick={clear} disabled={empty}><Eraser size={14} /> Ulangi</button></div>
      <div className="dc-sig-box" style={{ height }}>
        <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up} aria-label={`Area tanda tangan ${label}`} role="img" />
        {empty && <span className="dc-sig-ph" aria-hidden="true">Tanda tangan di sini</span>}
        <i className="dc-sig-line" aria-hidden="true" />
      </div>
    </div>
  );
}
