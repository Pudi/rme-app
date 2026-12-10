'use client';
import { useEffect, useState } from 'react';
import { CalendarDays, Clock3 } from 'lucide-react';

/* Hero Beranda (v0.77.0): sapaan sesuai waktu, jam WIB langsung, ilustrasi gedung RS beranimasi (SVG orisinal). */
const greet = h => (h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam');
export default function HomeHero({ name, role, exec }) {
  const [now, setNow] = useState(null);
  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  const h = now ? Number(now.toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' })) : 8;
  return (
    <section className="hx-hero">
      <div className="hx-hero-t">
        <small className="hx-eyebrow">{exec ? 'Clinical System / IHS — Executive Dashboard' : 'Clinical System / IHS — Beranda'}</small>
        <h1>RSUD R.T. Notopuro Sidoarjo</h1>
        <p className="hx-sub">Integrated Hospital Information System</p>
        <p className="hx-greet">{greet(h)}, <b>{name}</b>{role ? <span className="hx-role">{role}</span> : null}</p>
      </div>
      <svg className="hx-city" viewBox="0 0 360 150" aria-hidden="true" preserveAspectRatio="xMaxYMax meet">
        <defs>
          <linearGradient id="hxB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset="1" stopColor="#dbeafe" stopOpacity=".85" /></linearGradient>
          <linearGradient id="hxG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#93c5fd" /><stop offset="1" stopColor="#1d4ed8" /></linearGradient>
        </defs>
        <path className="hx-ecg" d="M0 120 H60 l8 -18 l8 30 l8 -40 l8 28 H150" fill="none" stroke="#bae6fd" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
        <g className="hx-bld">
          <rect x="150" y="38" width="120" height="104" rx="6" fill="url(#hxB)" />
          <rect x="150" y="38" width="120" height="14" rx="6" fill="url(#hxG)" />
          <rect x="270" y="70" width="70" height="72" rx="5" fill="url(#hxB)" opacity=".92" />
          <rect x="112" y="78" width="40" height="64" rx="4" fill="url(#hxB)" opacity=".85" />
          <g transform="translate(196 58)"><rect width="28" height="28" rx="6" fill="#ef4444" /><path d="M11 6h6v5h5v6h-5v5h-6v-5H6v-6h5z" fill="#fff" /></g>
          {Array.from({ length: 4 }).map((_, r) => Array.from({ length: 6 }).map((_, c) => <rect key={`${r}-${c}`} className="hx-win" style={{ animationDelay: `${((r * 6 + c) * 0.37) % 5}s` }} x={160 + c * 17.5} y={92 + r * 12} width="10" height="7" rx="1.5" />))}
          {Array.from({ length: 4 }).map((_, r) => Array.from({ length: 3 }).map((_, c) => <rect key={`b${r}-${c}`} className="hx-win" style={{ animationDelay: `${((r * 3 + c) * 0.53) % 5}s` }} x={279 + c * 19} y={80 + r * 14} width="11" height="7" rx="1.5" />))}
          <rect x="196" y="122" width="28" height="20" rx="2" fill="#1e40af" opacity=".75" />
        </g>
        <path d="M90 142 H360" stroke="#fff" strokeOpacity=".45" strokeWidth="2" />
      </svg>
      <div className="hx-clock" suppressHydrationWarning>
        <span><CalendarDays size={16} /> {now ? now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }) : ' '}</span>
        <b><Clock3 size={16} /> {now ? `${now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })} WIB` : ' '}</b>
      </div>
      <i className="hx-orb a" /><i className="hx-orb b" />
    </section>
  );
}
