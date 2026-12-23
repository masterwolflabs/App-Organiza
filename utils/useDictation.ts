'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// Live dictation into a text field with the browser's own speech recognition
// (free, no server; Chrome/Edge/Safari — not Firefox). The text appears as you
// speak: `onText(base + what you said so far)`, so the user can keep typing
// before/after. Spanish (Chile).

type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

const getSR = (): (new () => Rec) | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
};

export function useDictation(onText: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const recRef = useRef<Rec | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  useEffect(() => {
    setSupported(getSR() !== null);
    return () => recRef.current?.stop();
  }, []);

  const stop = useCallback(() => {
    recRef.current?.stop();
  }, []);

  /** Starts dictating; `base` is the text already in the field (kept, the dictation is appended). */
  const start = useCallback((base: string) => {
    const SR = getSR();
    if (!SR) {
      setError('Tu navegador no permite dictar. Usa Chrome, Edge o Safari, o escribe el mensaje.');
      return;
    }
    setError('');
    const rec = new SR();
    rec.lang = 'es-CL';
    rec.continuous = true;
    rec.interimResults = true;
    const prefix = base && !/\s$/.test(base) ? `${base} ` : base;
    let finals = '';
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finals += r[0].transcript.trim() + ' ';
        else interim += r[0].transcript;
      }
      const spoken = (finals + interim).trim();
      // Capitalize the first letter of what was dictated.
      onTextRef.current(prefix + (spoken ? spoken.charAt(0).toUpperCase() + spoken.slice(1) : ''));
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setError('No se pudo acceder al micrófono. Revisa los permisos del navegador.');
      else if (e.error === 'no-speech') setError('No te escuché. Toca el micrófono e intenta de nuevo.');
      else if (e.error !== 'aborted') setError('Se cortó el dictado. Intenta de nuevo.');
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setError('No se pudo iniciar el micrófono.');
    }
  }, []);

  return { supported, listening, error, start, stop };
}
