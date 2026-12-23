'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { SAVE_FAILED } from '@/components/organiza/db';
import { type Doc, saveDoc } from '@/components/daily/saveDoc';
import { forgetUnsaved } from '@/utils/sinPisar';

/**
 * La Daily se guarda en `table_views`, la misma fila que usaba la Mente Maestra
 * y que escribe scripts/daily.sh, en la cuenta de quien la abre. La escriben varios a la vez (otra pestaña,
 * Moisés, los agentes): se guarda solo lo que cambió esta pantalla, sobre lo último guardado.
 */
type Store = { ready: boolean; get: (key: string) => unknown; set: (key: string, value: unknown) => void; reload: (key: string) => void };
const Ctx = createContext<Store | null>(null);
export const useDocStore = () => useContext(Ctx);

export const DocStoreProvider: React.FC<{ scope: string; keys: string[]; children: React.ReactNode }> = ({ scope, keys, children }) => {
  const [docs, setDocs] = useState<Record<string, unknown>>({});
  const [ready, setReady] = useState(false);
  const latest = useRef(docs);
  latest.current = docs;
  /** Guardados en camino, por clave. */
  const pending = useRef(new Map<string, number>());
  /** Claves con un cambio que no se pudo guardar todavía. */
  const unsaved = useRef(new Set<string>());
  const list = keys.join('|');

  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    setReady(false);
    // Si la lectura falla no se marca «lista»: con la Daily vacía, el siguiente cambio pisaría la guardada.
    const load = () => {
      supabase.from('table_views').select('table_key, data').eq('owner_scope', scope).in('table_key', list.split('|')).then(({ data, error }) => {
        if (!alive) return;
        if (error) {
          retry = setTimeout(load, 3000);
          return;
        }
        const next: Record<string, unknown> = {};
        for (const r of (data ?? []) as { table_key: string; data: unknown }[]) next[r.table_key] = r.data;
        for (const key of list.split('|')) forgetUnsaved(`${scope}:${key}`);
        unsaved.current.clear();
        latest.current = next;
        setDocs(next);
        setReady(true);
      });
    };
    load();
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [scope, list]);

  // Cerrar la página con un cambio en camino lo perdería: el navegador pregunta antes.
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => {
      if (unsaved.current.size || [...pending.current.values()].some((n) => n > 0)) e.preventDefault();
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, []);

  const get = useCallback((key: string) => latest.current[key] ?? null, []);
  const show = useCallback((key: string, doc: unknown) => {
    if (JSON.stringify(doc) === JSON.stringify(latest.current[key])) return; // nada cambió: no se repinta
    latest.current = { ...latest.current, [key]: doc };
    setDocs(latest.current);
  }, []);
  const push = useCallback((key: string, before: Doc, after: Doc, warn: boolean) => {
    const busy = (n: number) => pending.current.set(key, (pending.current.get(key) ?? 0) + n);
    busy(1);
    saveDoc(scope, key, before, after).then(
      (left) => {
        busy(-1);
        unsaved.current.delete(key);
        if (!pending.current.get(key)) show(key, left); // con lo que otros cambiaron mientras tanto
      },
      () => {
        busy(-1);
        unsaved.current.add(key);
        if (warn) window.dispatchEvent(new Event(SAVE_FAILED));
      },
    );
  }, [scope, show]);
  const set = useCallback((key: string, value: unknown) => {
    const before = (latest.current[key] ?? {}) as Doc;
    latest.current = { ...latest.current, [key]: value };
    setDocs(latest.current);
    push(key, before, value as Doc, true);
  }, [push]);
  const reload = useCallback((key: string) => {
    if (pending.current.get(key)) return;
    // Quedó algo sin guardar (se cortó internet): se intenta de nuevo, en vez de traer lo guardado y perderlo.
    if (unsaved.current.has(key)) {
      const doc = latest.current[key] as Doc;
      push(key, doc, doc, false);
      return;
    }
    supabase.from('table_views').select('data').eq('owner_scope', scope).eq('table_key', key).maybeSingle().then(({ data }) => {
      if (!data || pending.current.get(key) || unsaved.current.has(key)) return;
      show(key, data.data);
    });
  }, [scope, push, show]);

  // `docs` cambia la identidad del valor para que quienes leen se vuelvan a pintar.
  const value = useMemo(() => ({ ready, get, set, reload }), [ready, get, set, reload, docs]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};
