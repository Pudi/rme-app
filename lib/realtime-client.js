'use client';
import { useEffect, useRef } from 'react';

/* Klien real-time (SSE). Satu EventSource bersama untuk seluruh aplikasi.
   Sinyal hanya berisi { topic, ref } — komponen memuat ulang datanya sendiri lewat API (hak akses tetap diperiksa server).
   Tab tersembunyi > 30 dtk → koneksi ditutup (hemat baterai & server); saat terlihat lagi tersambung ulang + sinyal 'resync'. */
const EVT = 'rme:rt';
const HIDE_MS = 30000;
const st = { es: null, on: false, refs: 0, hideT: null, stopped: false, bound: false };

const emit = (topic, ref) => { try { window.dispatchEvent(new CustomEvent(EVT, { detail: { topic, ref } })); } catch {} };

function connect() {
  if (st.es || st.stopped || typeof EventSource === 'undefined' || document.hidden) return;
  const es = new EventSource('/api/rt/stream');
  st.es = es;
  es.addEventListener('ready', () => { const was = st.on; st.on = true; if (!was) emit('resync', null); });
  es.addEventListener('rt', e => { try { const d = JSON.parse(e.data); emit(d.topic, d.ref); } catch {} });
  es.onerror = () => {
    // 401 (sesi berakhir) → EventSource berhenti (readyState CLOSED); selain itu tersambung ulang otomatis
    st.on = false;
    if (es.readyState === 2) { st.es = null; setTimeout(() => { if (!st.es && st.refs) connect(); }, 15000); }
  };
}
function disconnect() { if (st.es) { st.es.close(); st.es = null; } st.on = false; }

function bind() {
  if (st.bound) return; st.bound = true;
  document.addEventListener('visibilitychange', () => {
    clearTimeout(st.hideT);
    if (document.hidden) st.hideT = setTimeout(disconnect, HIDE_MS);
    else if (st.refs) { if (!st.es) connect(); }
  });
  // Push diterima saat aplikasi terbuka → segarkan notifikasi & chat
  navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.type === 'RT_PUSH') { emit('notif', null); emit('chat', null); } });
}

/* Dipasang sekali oleh Shell. */
export function startRealtime() {
  if (typeof window === 'undefined') return () => {};
  st.stopped = false; st.refs++; bind(); connect();
  return () => { st.refs = Math.max(0, st.refs - 1); if (!st.refs) disconnect(); };
}
export function stopRealtime() { st.stopped = true; disconnect(); }
/* true bila stream tersambung — polling cadangan boleh diperlambat */
export const realtimeOn = () => st.on;

/* Dengarkan sinyal. topics: array topik ('notif','chat','worklist','queue','ehr','orders','pharmacy','bed').
   opts.ref: hanya sinyal untuk ref ini (mis. id kunjungan) atau tanpa ref. opts.wait: jeda (ms) penggabungan sinyal beruntun.
   'resync' (sambung ulang setelah putus) selalu diteruskan agar data yang terlewat dimuat ulang. */
export function useRealtime(topics, cb, opts = {}) {
  const cbRef = useRef(cb); cbRef.current = cb;
  const key = (topics || []).join(','), ref = opts.ref ? String(opts.ref) : '', wait = opts.wait ?? 400;
  useEffect(() => {
    const set = new Set(key.split(','));
    let t = null;
    const h = e => {
      const { topic, ref: r } = e.detail || {};
      if (topic !== 'resync') { if (!set.has(topic)) return; if (ref && r && String(r) !== ref) return; }
      clearTimeout(t); t = setTimeout(() => { try { cbRef.current(topic, r); } catch {} }, wait);
    };
    window.addEventListener(EVT, h);
    return () => { clearTimeout(t); window.removeEventListener(EVT, h); };
  }, [key, ref, wait]);
}

/* Pembungkus polling cadangan: jalan tiap interval bila SSE putus; bila tersambung cukup tiap slowMs (default 60 dtk). */
export function fallbackPoll(fn, slowMs = 60000) {
  let last = Date.now();
  return () => { if (typeof document !== 'undefined' && document.hidden) return; if (realtimeOn() && Date.now() - last < slowMs) return; last = Date.now(); fn(); };
}
