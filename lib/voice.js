'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/* Voice-to-text (Web Speech API, Bahasa Indonesia). Tanpa dependensi & tanpa server tambahan:
   Chrome/Edge/Android memproses suara lewat layanan pengenalan bawaan browser (perlu internet). Safari iOS 14.5+ didukung sebagian.
   Catatan: header Permissions-Policy harus mengizinkan microphone=(self) (next.config.mjs). */
export const voiceSupported = () => typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);

const ERR = {
  'not-allowed': 'Izin mikrofon ditolak. Izinkan mikrofon untuk situs ini (ikon gembok di bilah alamat), lalu coba lagi.',
  'service-not-allowed': 'Layanan pengenalan suara diblokir browser. Gunakan Chrome/Edge terbaru.',
  'audio-capture': 'Mikrofon tidak ditemukan atau sedang dipakai aplikasi lain.',
  network: 'Pengenalan suara butuh koneksi internet. Periksa jaringan lalu coba lagi.',
  'language-not-supported': 'Bahasa Indonesia belum didukung pengenalan suara di browser ini.',
};

/* onText(teksFinal) dipanggil per kalimat; interim = teks sementara saat bicara.
   Android/Chrome sering berhenti setelah jeda — dikte dilanjutkan otomatis selama tombol masih aktif. */
export function useVoice(onText, onError) {
  const [on, setOn] = useState(false);
  const [interim, setInterim] = useState('');
  const rec = useRef(null);
  const want = useRef(false);
  const cb = useRef(onText); cb.current = onText;
  const eb = useRef(onError); eb.current = onError;
  const stop = useCallback(() => { want.current = false; try { rec.current?.stop(); } catch { /* sudah berhenti */ } setOn(false); setInterim(''); }, []);
  const start = useCallback(() => {
    const R = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!R) { eb.current?.('Dikte suara belum didukung browser ini. Gunakan Chrome atau Edge (desktop/Android).'); return false; }
    if (!window.isSecureContext) { eb.current?.('Dikte suara hanya dapat dipakai pada koneksi aman (HTTPS).'); return false; }
    const r = new R();
    r.lang = 'id-ID'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
    r.onresult = e => {
      let tmp = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) { const v = t.trim(); if (v) cb.current(v.charAt(0).toUpperCase() + v.slice(1)); } else tmp += t;
      }
      setInterim(tmp.trim());
    };
    r.onerror = e => {
      if (e.error === 'no-speech' || e.error === 'aborted') return; // jeda/hening: lanjut otomatis lewat onend
      want.current = false; setOn(false); setInterim('');
      eb.current?.(ERR[e.error] || `Dikte suara berhenti (${e.error}).`);
    };
    r.onend = () => {
      setInterim('');
      if (want.current && rec.current === r) { try { r.start(); return; } catch { /* gagal lanjut */ } }
      setOn(false);
    };
    try { r.start(); rec.current = r; want.current = true; setOn(true); return true; }
    catch (e) { eb.current?.(`Mikrofon tidak dapat dimulai (${e.message || e}).`); return false; }
  }, []);
  useEffect(() => () => { want.current = false; try { rec.current?.stop(); } catch { /* abaikan */ } }, []);
  return { on, interim, start, stop, toggle: () => (on ? stop() : start()) };
}
