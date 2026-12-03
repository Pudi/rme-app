'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/* Voice-to-text (Web Speech API, Bahasa Indonesia). Tanpa dependensi & tanpa server tambahan:
   Chrome/Edge/Android memproses suara lewat layanan pengenalan bawaan browser. Safari iOS 14.5+ didukung sebagian. */
export const voiceSupported = () => typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);

export function useVoice(onText) {
  const [on, setOn] = useState(false);
  const rec = useRef(null);
  const cb = useRef(onText); cb.current = onText;
  const stop = useCallback(() => { try { rec.current?.stop(); } catch {} setOn(false); }, []);
  const start = useCallback(() => {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!R) return false;
    const r = new R();
    r.lang = 'id-ID'; r.continuous = true; r.interimResults = false;
    r.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) cb.current(e.results[i][0].transcript.trim()); };
    r.onend = () => setOn(false);
    r.onerror = () => setOn(false);
    try { r.start(); rec.current = r; setOn(true); return true; } catch { return false; }
  }, []);
  useEffect(() => () => { try { rec.current?.stop(); } catch {} }, []);
  return { on, start, stop, toggle: () => (on ? stop() : start()) };
}
