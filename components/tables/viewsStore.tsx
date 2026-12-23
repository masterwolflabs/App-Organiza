'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { APP } from '@/app.config';
import { BodyPortal } from '@/components/ui/BodyPortal';
import { saveFields } from '@/utils/saveFields';
import { mergeChanges } from '@/utils/sinPisar';

/**
 * Where the Notion-like views of the Empresa tables live (Emanuel,
 * 2026-10-15): one row per (app, owner_scope, table) in `app_table_views` (data =
 * {title, views, active}), so the same views show on every computer. Writes
 * are debounced; a copy stays in localStorage so the page works before the
 * migration runs (or offline) and loads instantly.
 */

type Store = { scope: string; ready: boolean; get: (key: string) => unknown; set: (key: string, value: unknown) => void };
const Ctx = createContext<Store | null>(null);

const lsKey = (scope: string, key: string) => `mw-views:${APP.slug}:${scope}:${key}`;

/**
 * Columns added to a table (`<table>::campos`, customFields.tsx): several people fill them at once, so each save
 * carries only what this screen changed. The other keys are still saved whole.
 */
const isShared = (key: string) => key.endsWith('::campos');
type Saved = { data: Record<string, unknown> };

/** The table isn't there yet (migration not run): stay local, quietly. Any other error is told to the user. */
const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';

export const TableViewsProvider: React.FC<{ scope: string; children: React.ReactNode }> = ({ scope, children }) => {
  const [rows, setRows] = useState<Record<string, unknown>>({});
  // Latest values, also between renders: two writes in a row (a relation and its mirror,
  // removing a column and its summaries) must each see the other's result.
  const latest = useRef(rows);
  latest.current = rows;
  const [ready, setReady] = useState(false);
  const dbOk = useRef(true);
  const [warning, setWarning] = useState<string | null>(null);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // Shared keys: how each one was before the edits that are still waiting to be saved.
  const before = useRef<Record<string, Saved['data']>>({});
  const scopeNow = useRef(scope);
  scopeNow.current = scope;

  useEffect(() => {
    let alive = true;
    setReady(false);
    (async () => {
      const { data, error } = await supabase.from('app_table_views').select('table_key, data').eq('app', APP.slug).eq('owner_scope', scope);
      if (!alive) return;
      // Without what's saved we don't write (it could replace it with less).
      dbOk.current = !error;
      setWarning(error && !missingTable(error.code) ? 'No se pudo cargar lo guardado: lo que cambies ahora no quedará. Recarga la página.' : null);
      const next: Record<string, unknown> = {};
      for (const r of (data ?? []) as { table_key: string; data: unknown }[]) next[r.table_key] = r.data;
      latest.current = next;
      setRows(next);
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [scope]);

  const get = useCallback(
    (key: string) => {
      if (key in latest.current) return latest.current[key];
      try {
        const v = localStorage.getItem(lsKey(scope, key));
        return v ? JSON.parse(v) : undefined;
      } catch {
        return undefined;
      }
    },
    [rows, scope], // eslint-disable-line react-hooks/exhaustive-deps -- `rows` re-creates `get` so readers re-render
  );

  const set = useCallback(
    (key: string, value: unknown) => {
      if (isShared(key) && dbOk.current && !(lsKey(scope, key) in before.current)) before.current[lsKey(scope, key)] = (latest.current[key] ?? {}) as Saved['data'];
      latest.current = { ...latest.current, [key]: value };
      setRows((r) => ({ ...r, [key]: value }));
      try {
        localStorage.setItem(lsKey(scope, key), JSON.stringify(value));
      } catch {
        /* ignore */
      }
      if (!dbOk.current) return;
      clearTimeout(timers.current[key]);
      timers.current[key] = setTimeout(async () => {
        const saveWhole = () =>
          supabase
            .from('app_table_views')
            .upsert({ app: APP.slug, owner_scope: scope, table_key: key, data: value, updated_at: new Date().toISOString() }, { onConflict: 'app,owner_scope,table_key' });
        const saveShared = async () => {
          const own = lsKey(scope, key);
          const from = before.current[own] ?? {};
          delete before.current[own];
          const mine = value as Saved['data'];
          try {
            const match = { app: APP.slug, owner_scope: scope, table_key: key };
            let saved = await saveFields<Saved>('app_table_views', match, { data: from }, { data: mine });
            if (!saved) {
              const { error } = await supabase.from('app_table_views').insert({ ...match, data: mine, updated_at: new Date().toISOString() });
              if (error?.code === '23505') saved = await saveFields<Saved>('app_table_views', match, { data: from }, { data: mine }); // someone else just created it
              else if (error) {
                before.current[own] = from;
                return { error };
              }
            }
            // Also shows what someone else filled meanwhile, without losing what was edited here since.
            if (saved && scopeNow.current === scope) {
              const next = mergeChanges(saved.data, mine, (latest.current[key] ?? {}) as Saved['data']);
              latest.current = { ...latest.current, [key]: next };
              setRows((r) => ({ ...r, [key]: next }));
            }
            return { error: null };
          } catch {
            return { error: { code: undefined } };
          }
        };
        const { error } = await (isShared(key) ? saveShared() : saveWhole());
        if (error) {
          if (missingTable(error.code)) dbOk.current = false;
          else setWarning('No se guardó tu último cambio. Revisa tu internet y hazlo de nuevo.');
        } else if (dbOk.current) setWarning(null);
      }, 600);
    },
    [scope],
  );

  const value = useMemo(() => ({ scope, ready, get, set }), [scope, ready, get, set]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {warning && (
        <BodyPortal lockScroll={false}>
          <div role="alert" className="theme-fixed fixed left-1/2 bottom-24 z-[200] flex w-[min(92vw,26rem)] -translate-x-1/2 items-start gap-3 rounded-xl border border-rose-500/40 bg-[#1a0d12] px-4 py-3 text-sm text-rose-100 shadow-2xl">
            <span className="flex-1">{warning}</span>
            <button type="button" onClick={() => setWarning(null)} className="text-rose-300 hover:text-white" aria-label="Cerrar aviso">✕</button>
          </div>
        </BodyPortal>
      )}
    </Ctx.Provider>
  );
};

export const useTableViewsStore = () => useContext(Ctx);
