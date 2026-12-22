'use client';

import { useCallback, useEffect, useState } from 'react';
import { useDb } from '@/components/organiza/db';
import { iso } from '@/components/organiza/model';
import { logicalDay } from '@/components/organiza/nightDay';
import { useSpace } from '@/components/organiza/space';

/**
 * «Comenzar desde» en la cuenta (`organiza_prefs.day_start` y `night_end`, SQL 60): el servidor la necesita para
 * avisar bien de madrugada. Este dispositivo guarda copia para partir al tiro y por si la cuenta no responde.
 */
const START = 'organiza-day-start';
const NIGHT = 'organiza-night-end';
const EVENT = 'organiza:day-start';
export const DAY_START_DEFAULT = 'h:00:00';
const VALID = /^(h:\d{2}:\d{2}|a:h:.+)$/;

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* modo privado */
  }
  window.dispatchEvent(new Event(EVENT));
};

export const loadDayStart = () => read(START) || DAY_START_DEFAULT;
/** Hasta qué minuto dura la madrugada (0 = el día parte a las 00:00). */
export const loadNightEnd = () => Number(read(NIGHT)) || 0;
export const saveNightEnd = (n: number) => write(NIGHT, String(n));

/** El día que todavía no termina: lo que marcas a la 01:00 cuenta para la columna de la que vienes. */
export const dayNow = (now = new Date()) => logicalDay(now, loadNightEnd());
export const dayISO = () => iso(dayNow());

export function useDayStart() {
  const db = useDb();
  const { userId } = useSpace();
  const [dayStart, setState] = useState(loadDayStart);
  useEffect(() => {
    const sync = () => setState(loadDayStart());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const save = useCallback((p: { day_start?: string; night_end?: number }) => db.upsert('organiza_prefs', { owner_id: userId, ...p, updated_at: new Date().toISOString() }, 'owner_id'), [db, userId]);
  const setDayStart = useCallback((v: string) => {
    write(START, v);
    void save({ day_start: v });
  }, [save]);
  return { dayStart, setDayStart, save, userId, db };
}

/** Una sola vez en la app (vive en Reminders): junta la cuenta con este dispositivo. Devuelve la madrugada que conoce el servidor. */
export async function pullDayStart({ db, userId, save }: Pick<ReturnType<typeof useDayStart>, 'db' | 'userId' | 'save'>) {
  const [p] = await db.select<{ day_start?: string | null; night_end?: number }>('organiza_prefs', { owner_id: userId });
  if (p?.day_start && VALID.test(p.day_start)) {
    if (p.day_start !== loadDayStart()) write(START, p.day_start);
  } else if (p && 'day_start' in p && loadDayStart() !== DAY_START_DEFAULT) {
    // La cuenta aún no la tiene: sube la que ya elegiste en este dispositivo.
    await save({ day_start: loadDayStart() });
  }
  return p?.night_end;
}
