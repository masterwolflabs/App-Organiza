'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { APP } from '@/app.config';
import { saveFields } from '@/utils/saveFields';
import { mergeChanges } from '@/utils/sinPisar';
import type { CellValue, DbProperty, DbRow, UserDatabase } from '@/utils/databases';

/**
 * Data layer of the Notion-style databases. `DatabaseStore` is an interface
 * so the UI can be previewed with an in-memory store; the real one is
 * `supabaseDatabaseStore(ownerScope)`, over `app_databases` / `app_database_rows`
 * filtered by this app (App Master Cloud supabase/05-bases-de-datos-apps.sql). A single store is provided app-wide by
 * `DatabaseStoreProvider` (app/page.tsx), so a database embedded deep inside a
 * note's editor reaches the same store without prop threading.
 */
export interface DatabaseStore {
  list(): Promise<UserDatabase[]>;
  create(input: { title: string; icon: string | null; properties: DbProperty[]; rows: Record<string, CellValue>[] }): Promise<UserDatabase | null>;
  /** null = it doesn't exist; throws when it couldn't be read. */
  get(id: string, stopped?: () => boolean): Promise<{ db: UserDatabase; rows: DbRow[] } | null>;
  updateDb(id: string, patch: Partial<Pick<UserDatabase, 'title' | 'icon'>>): Promise<boolean>;
  addRow(databaseId: string, values: Record<string, CellValue>, position: number): Promise<DbRow | null>;
  /** Columns: saves only what changed between `before` and `after`. Returns what was left saved; throws when it couldn't. */
  saveProperties(id: string, before: DbProperty[], after: DbProperty[]): Promise<DbProperty[]>;
  /** Cells: same, for one row. */
  saveRow(id: string, before: Record<string, CellValue>, after: Record<string, CellValue>): Promise<Record<string, CellValue>>;
  deleteRow(id: string): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  /** owner_scope of these databases (their views are saved in table_views under it). */
  scope?: string;
}

type DbRecord = { id: string; title: string; icon: string | null; properties: DbProperty[]; updated_at: string };
const toDb = (r: DbRecord): UserDatabase => ({ id: r.id, title: r.title, icon: r.icon, properties: Array.isArray(r.properties) ? r.properties : [], updatedAt: r.updated_at });
type RowRecord = { id: string; values: Record<string, CellValue>; position: number };
const toRow = (r: RowRecord): DbRow => ({ id: r.id, values: r.values ?? {}, position: r.position });

const PAGE = 1000;
type Read<T> = { data: T | null; error: { message: string } | null; status: number };

/**
 * A cut is not "there is nothing": a read that fails in passing retries until it answers.
 * Anything else (missing table, no permission) throws. `stopped` ends it when the screen closes.
 */
async function readRetrying<T>(read: () => PromiseLike<Read<T>>, stopped?: () => boolean): Promise<T | null> {
  for (let tries = 0; ; ) {
    const { data, error, status } = await read();
    if (!error) return data;
    const passing = status === 0 || status === 401 || status === 408 || status === 429 || status >= 500;
    if (!passing || stopped?.()) throw new Error(error.message);
    await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** tries++, 15_000)));
    if (stopped?.()) throw new Error(error.message);
  }
}

/** Every page of a read: Supabase returns at most 1000 rows each time. */
async function readAllPages<T>(page: (from: number, to: number) => PromiseLike<Read<T[]>>, stopped?: () => boolean): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    const rows = (await readRetrying(() => page(all.length, all.length + PAGE - 1), stopped)) ?? [];
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}

export function supabaseDatabaseStore(ownerScope: string): DatabaseStore {
  const now = () => new Date().toISOString();
  return {
    scope: ownerScope,
    async list() {
      const data = await readRetrying<DbRecord[]>(() =>
        supabase
          .from('app_databases')
          .select('id, title, icon, properties, updated_at')
          .eq('app', APP.slug)
          .eq('owner_scope', ownerScope)
          .is('deleted_at', null)
          .order('updated_at', { ascending: false }),
      ).catch(() => null); // not a cut (missing table): creating one already explains it
      return (data ?? []).map(toDb);
    },
    async create({ title, icon, properties, rows }) {
      const { data, error } = await supabase
        .from('app_databases')
        .insert({ app: APP.slug, owner_scope: ownerScope, title, icon, properties, deleted_at: rows.length ? now() : null })
        .select('id, title, icon, properties, updated_at')
        .single();
      if (error || !data) return null;
      if (rows.length) {
        // Hidden until its rows are in: a cut halfway leaves nothing half-made in the list.
        const filled = await supabase.from('app_database_rows').insert(rows.map((values, i) => ({ database_id: data.id, app: APP.slug, owner_scope: ownerScope, values, position: i + 1 })));
        if (filled.error) return null;
        const shown = await supabase.from('app_databases').update({ deleted_at: null }).eq('id', data.id);
        if (shown.error) return null;
      }
      return toDb(data as DbRecord);
    },
    async get(id, stopped) {
      const [db, rows] = await Promise.all([
        readRetrying<DbRecord>(() => supabase.from('app_databases').select('id, title, icon, properties, updated_at').eq('id', id).is('deleted_at', null).maybeSingle(), stopped),
        readAllPages<RowRecord>((from, to) => supabase.from('app_database_rows').select('id, values, position').eq('database_id', id).order('position').order('id').range(from, to), stopped),
      ]);
      if (!db) return null;
      return { db: toDb(db), rows: rows.map(toRow) };
    },
    async updateDb(id, patch) {
      const { error } = await supabase.from('app_databases').update({ ...patch, updated_at: now() }).eq('id', id);
      return !error;
    },
    async addRow(databaseId, values, position) {
      // The row keeps the database's own app and scope (a note can embed one made elsewhere). Without them, nothing is saved.
      const { data: db } = await supabase.from('app_databases').select('app, owner_scope').eq('id', databaseId).maybeSingle();
      if (!db) return null;
      const { data, error } = await supabase
        .from('app_database_rows')
        .insert({ database_id: databaseId, app: db.app, owner_scope: db.owner_scope, values, position })
        .select('id, values, position')
        .single();
      if (error || !data) return null;
      await supabase.from('app_databases').update({ updated_at: now() }).eq('id', databaseId);
      return toRow(data as RowRecord);
    },
    async saveProperties(id, before, after) {
      return (await saveFields('app_databases', { id }, { properties: before }, { properties: after }))?.properties ?? after;
    },
    async saveRow(id, before, after) {
      return (await saveFields('app_database_rows', { id }, { values: before }, { values: after }))?.values ?? after;
    },
    async deleteRow(id) {
      const { error } = await supabase.from('app_database_rows').delete().eq('id', id);
      return !error;
    },
    async remove(id) {
      const { error } = await supabase.from('app_databases').update({ deleted_at: now() }).eq('id', id);
      return !error;
    },
  };
}

const Ctx = createContext<DatabaseStore | null>(null);
const OpenCtx = createContext<((id: string) => void) | undefined>(undefined);
export const DatabaseStoreProvider: React.FC<{ store: DatabaseStore; onOpenFull?: (id: string) => void; children: React.ReactNode }> = ({ store, onOpenFull, children }) => (
  <Ctx.Provider value={store}>
    <OpenCtx.Provider value={onOpenFull}>{children}</OpenCtx.Provider>
  </Ctx.Provider>
);
export const useDatabaseStore = () => useContext(Ctx);
/** Opens a database in the "Bases de datos" section (used by the note embed). */
export const useOpenDatabase = () => useContext(OpenCtx);

/** One database (definition + rows) with optimistic edits. */
export function useDatabaseDoc(id: string | null) {
  const store = useDatabaseStore();
  const [db, setDb] = useState<UserDatabase | null>(null);
  const [rows, setRows] = useState<DbRow[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [saveError, setSaveError] = useState(false);
  const dbRef = useRef<UserDatabase | null>(null);
  dbRef.current = db;

  useEffect(() => {
    if (!id || !store) {
      setStatus(store ? 'missing' : 'error');
      return;
    }
    let alive = true;
    setStatus('loading');
    store
      .get(id, () => !alive)
      .then((r) => {
        if (!alive) return;
        if (!r) return setStatus('missing');
        setDb(r.db);
        setRows(r.rows);
        setStatus('ready');
      })
      .catch(() => alive && setStatus('error'));
    return () => {
      alive = false;
    };
  }, [id, store]);

  const track = (p: Promise<boolean | unknown>) => p.then((ok) => setSaveError(ok === false || ok === null)).catch(() => setSaveError(true));

  const patchDb = useCallback(
    (patch: Partial<Pick<UserDatabase, 'title' | 'icon' | 'properties'>>) => {
      if (!store || !dbRef.current) return;
      const { id: dbId, properties: before } = dbRef.current;
      dbRef.current = { ...dbRef.current, ...patch };
      setDb((d) => (d ? { ...d, ...patch } : d));
      const { properties: after, ...rest } = patch;
      if (Object.keys(rest).length) track(store.updateDb(dbId, rest));
      if (after)
        track(
          store.saveProperties(dbId, before, after).then((saved) =>
            // Also shows what someone else changed meanwhile, without losing what was edited here since.
            setDb((d) => (d && d.id === dbId ? { ...d, ...mergeChanges({ properties: saved }, { properties: after }, { properties: d.properties }) } : d)),
          ),
        );
    },
    [store],
  );

  const rowsRef = useRef<DbRow[]>([]);
  rowsRef.current = rows;
  const setCell = useCallback(
    (rowId: string, propId: string, value: CellValue) => {
      if (!store) return;
      const row = rowsRef.current.find((r) => r.id === rowId);
      if (!row) return;
      const values = { ...row.values, [propId]: value };
      rowsRef.current = rowsRef.current.map((r) => (r.id === rowId ? { ...r, values } : r));
      setRows((rs) => rs.map((r) => (r.id === rowId ? { ...r, values: { ...r.values, [propId]: value } } : r)));
      track(
        store.saveRow(rowId, row.values, values).then((saved) =>
          // Also shows what someone else filled meanwhile, without losing what was edited here since.
          setRows((rs) => rs.map((r) => (r.id === rowId ? { ...r, values: mergeChanges(saved, values, r.values) } : r))),
        ),
      );
    },
    [store],
  );

  const addRow = useCallback(
    async (values: Record<string, CellValue> = {}) => {
      if (!store || !dbRef.current) return null;
      const position = (rows[rows.length - 1]?.position ?? 0) + 1;
      const row = await store.addRow(dbRef.current.id, values, position);
      if (row) setRows((rs) => [...rs, row]);
      else setSaveError(true);
      return row;
    },
    [store, rows],
  );

  const deleteRow = useCallback(
    (rowId: string) => {
      if (!store) return;
      setRows((rs) => rs.filter((r) => r.id !== rowId));
      track(store.deleteRow(rowId));
    },
    [store],
  );

  return { db, rows, status, saveError, patchDb, setCell, addRow, deleteRow };
}
