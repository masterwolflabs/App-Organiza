'use client';

import React, { useEffect, useState } from 'react';
import { SAVE_FAILED } from '@/components/organiza/db';
import { Toast } from '@/components/ui/Toast';

/** Un guardado que falló nunca pasa callado: lo que ves en pantalla no quedó en tu cuenta. */
export const SaveAlert: React.FC = () => {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    const show = () => setMessage(navigator.onLine ? 'No se guardó tu último cambio. Recarga la página y hazlo de nuevo.' : 'Estás sin internet: tu último cambio no se guardó. Hazlo de nuevo cuando vuelva la conexión.');
    window.addEventListener(SAVE_FAILED, show);
    return () => window.removeEventListener(SAVE_FAILED, show);
  }, []);
  return message ? <Toast message={message} durationMs={8000} onClose={() => setMessage(null)} /> : null;
};
