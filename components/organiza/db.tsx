'use client';

import React, { createContext, useContext, useMemo } from 'react';
import { readPages } from '@/components/organiza/readPages';
import { supabase } from '@/lib/supabaseClient';

/** Acceso a datos de Organiza: Supabase en la app y memoria en las pruebas. */
export type Row = Record<string, unknown>;
export type Db = {
  select: <T>(table: string, match?: Row) => Promise<T[]>;
  insert: <T>(table: string, rows: Row | Row[]) => Promise<T[]>;
  update: (table: string, match: Row, patch: Row) => Promise<boolean>;
  upsert: (table: string, row: Row, onConflict: string) => Promise<boolean>;
  remove: (table: string, match: Row) => Promise<boolean>;
};

/** Se emite cuando algo no se pudo guardar (lo muestra `SaveAlert`). */
export const SAVE_FAILED = 'organiza:save-failed';
/** Una lectura no responde y se está reintentando / ya respondió. */
export const LOAD_FAILED = 'organiza:load-failed';
export const LOAD_OK = 'organiza:load-ok';
/** ¿Es un corte pasajero (red, servidor, sesión renovándose)? Una tabla que falta o un permiso no lo son. */
export const isCut = (status: number) => status === 0 || status === 401 || status === 408 || status === 429 || status >= 500;
// Estos registros tienen su propia cola: si no hay internet quedan en el equipo y suben después (no se pierden).
const QUEUED = new Set(['organiza_activities', 'organiza_readiness', 'organiza_workout_logs']);
/** Revisa un guardado: true si quedó; si no, avisa. */
export const saved = (table: string, error: { message: string } | null, queued = false) => {
  if (!error) return true;
  console.error(`No se guardó en ${table}:`, error.message);
  if (typeof window !== 'undefined' && !queued) window.dispatchEvent(new Event(SAVE_FAILED));
  return false;
};

export const supabaseDb: Db = {
  select: async <T,>(table: string, match: Row = {}) => {
    // «No pude leer» no es lo mismo que «no hay nada»: si se tomara como vacío, el próximo guardado pisaría lo bueno.
    // Por eso un corte se reintenta hasta que responda (lo que tiene cola propia sigue de largo).
    for (let n = 0; ; n++) {
      const { data, error, status } = await readPages(table, match);
      if (!error) {
        if (n > 0) window.dispatchEvent(new Event(LOAD_OK));
        return data as T[];
      }
      if (QUEUED.has(table) || typeof window === 'undefined' || !isCut(status)) return [];
      if (n === 0) window.dispatchEvent(new Event(LOAD_FAILED)); // supabase-js ya reintentó unos segundos
      await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** n, 15_000)));
    }
  },
  insert: async <T,>(table: string, rows: Row | Row[]) => {
    const { data, error } = await supabase.from(table).insert(rows).select();
    saved(table, error, QUEUED.has(table));
    return (data ?? []) as T[];
  },
  update: async (table, match, patch) => saved(table, (await supabase.from(table).update(patch).match(match)).error),
  upsert: async (table, row, onConflict) => saved(table, (await supabase.from(table).upsert(row, { onConflict })).error),
  remove: async (table, match) => saved(table, (await supabase.from(table).delete().match(match)).error),
};

export function memoryDb(seed: Record<string, Row[]> = {}): Db {
  const tables = new Map(Object.entries(seed));
  const list = (t: string) => tables.get(t) ?? (tables.set(t, []), tables.get(t)!);
  const hit = (r: Row, m: Row) => Object.entries(m).every(([k, v]) => r[k] === v);
  return {
    select: async <T,>(t: string, m: Row = {}) => list(t).filter((r) => hit(r, m)).map((r) => ({ ...r })) as T[],
    insert: async <T,>(t: string, rows: Row | Row[]) => {
      const made = (Array.isArray(rows) ? rows : [rows]).map((r) => ({ id: Math.random().toString(36).slice(2), ...r }));
      list(t).push(...made);
      return made as T[];
    },
    update: async (t, m, p) => (list(t).forEach((r) => hit(r, m) && Object.assign(r, p)), true),
    upsert: async (t, row, on) => {
      const keys = on.split(',');
      const found = list(t).find((r) => keys.every((k) => r[k] === row[k]));
      if (found) Object.assign(found, row);
      else list(t).push({ id: Math.random().toString(36).slice(2), ...row });
      return true;
    },
    remove: async (t, m) => (tables.set(t, list(t).filter((r) => !hit(r, m))), true),
  };
}

const Ctx = createContext<Db>(supabaseDb);
export const useDb = () => useContext(Ctx);
export const DbProvider: React.FC<{ db: Db; children: React.ReactNode }> = ({ db, children }) => {
  const value = useMemo(() => db, [db]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};
