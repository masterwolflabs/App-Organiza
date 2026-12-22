'use client';

import React, { useEffect, useState } from 'react';
import { LOAD_FAILED, LOAD_OK, SAVE_FAILED } from '@/components/organiza/db';
import { Toast } from '@/components/ui/Toast';

const LOADING = 'No puedo leer tus datos. Sigo intentando: aparecerán solos cuando vuelva la conexión.';

/** Un guardado que falló nunca pasa callado: lo que ves en pantalla no quedó en tu cuenta. */
export const SaveAlert: React.FC = () => {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    const show = () => setMessage(navigator.onLine ? 'No se guardó tu último cambio. Recarga la página y hazlo de nuevo.' : 'Estás sin internet: tu último cambio no se guardó. Hazlo de nuevo cuando vuelva la conexión.');
    const reading = () => setMessage(LOADING);
    const back = () => setMessage((m) => (m === LOADING ? null : m));
    window.addEventListener(SAVE_FAILED, show);
    window.addEventListener(LOAD_FAILED, reading);
    window.addEventListener(LOAD_OK, back);
    return () => {
      window.removeEventListener(SAVE_FAILED, show);
      window.removeEventListener(LOAD_FAILED, reading);
      window.removeEventListener(LOAD_OK, back);
    };
  }, []);
  return message ? <Toast message={message} durationMs={8000} onClose={() => setMessage(null)} /> : null;
};
