'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AlignLeft, Archive, ArchiveRestore, CheckSquare, X, Palette, ArrowUpRight, CalendarDays, CircleDot, LayoutGrid, Loader, Repeat as RepeatIcon, PanelLeft, Plus, Sigma, Trash2, User, Users } from 'lucide-react';
import { TASK_TEMPLATE, dailyPageHtml } from '@/utils/dailyPages';
import { supabase } from '@/lib/supabaseClient';
import { DataTable, type Col, type Filter, type ViewDef } from '@/components/tables/table';
import { Editable } from '@/components/tables/editable';
import { NameMenu, Section, SectionOrder } from '@/components/tables/section';
import { useConfirm } from '@/components/ui/confirm';
import { McAvatar } from '@/components/calendar/McAvatar';
import { EntityMenu, type Entity, type FoundAccount } from '@/components/calendar/EntityPicker';
import { DailyBoard } from '@/components/daily/DailyBoard';
import { BulkBar } from '@/components/daily/BulkBar';
import { ColorMenu } from '@/components/organiza/ColorMenu';
import { DailyManual } from '@/components/daily/DailyManual';
import { DocStoreProvider, useDocStore } from '@/components/daily/docStore';
import { useTableViewsStore } from '@/components/tables/viewsStore';
import { useNotesBridge } from '@/components/notes/NotesBridge';
import { LABS_EMAIL, useSpace } from '@/components/organiza/space';
import { REPEAT_INFO, isRepeat, nextDue, rollRepeat, type Repeat } from '@/utils/dailyRepeat';
import { HOW_KEY } from '@/utils/howWeWork';
import {
  CLIENT_APP,
  DEFAULT_APPS,
  ECOSYSTEM,
  DEFAULT_PEOPLE,
  isClaude,
  STATUS_INFO,
  asStatus,
  TAG_INFO,
  newId,
  priorityOf,
  moveToLane,
  showDate,
  starterDaily,
  todayISO,
  type DailyDoc,
  type DailyStatus,
  type DailyTag,
  type DailyTask,
} from '@/utils/daily';

/**
 * Daily: vino de la Mente Maestra de la nube, con el formato del Notion "Daily - Pendientes".
 * La cuenta de Master Wolf Labs ve la del equipo (table_views 'daily', la misma de scripts/daily.sh);
 * cualquier otra cuenta tiene una por base (Persona / Empresa), suya para cambiarla entera.
 */

/** "Moisés Montano" → "moises montano" (first two words, no accents) to match a profile. */
const nameKey = (n: string) =>
  n
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/\s+/)
    .slice(0, 2)
    .join(' ');

/** The local day (YYYY-MM-DD) of an ISO time. */
const dayOf = (at: string) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const roll = (t: DailyTask) => rollRepeat(t, todayISO(), dayOf);
const REPEAT_OPTIONS = [{ value: 'no', label: 'No se repite' }, ...(Object.keys(REPEAT_INFO) as Repeat[]).map((value) => ({ value, label: REPEAT_INFO[value] }))];
/** Repetir necesita una fecha de la cual partir: si no tiene entrega, parte hoy. */
const repeatPatch = (t: DailyTask, v: unknown): Partial<DailyTask> => (isRepeat(v) ? { repeat: v, repeatDay: null, due: t.due ?? todayISO() } : { repeat: null, repeatDay: null });
/** "Vuelve el 28 dic 2026" — when it opens again by itself. */
const repeatHelp = (t: DailyTask) => (isRepeat(t.repeat) ? `${REPEAT_INFO[t.repeat]}${t.due ? ` · la próxima es el ${showDate(nextDue(t.due, t.repeat, t.repeatDay))}` : ''}. Al completarla vuelve sola cuando le toca.` : '');

// The table's own id (its views / columns / relations) must NOT be the data key — they'd overwrite each other.
const TABLE = 'daily-tabla';
const VIEWS: ViewDef[] = [
  { name: 'Pendientes', filters: [{ col: 'estado', op: 'no_es', value: 'Listo' }] },
  { name: 'Galería', type: 'gallery', filters: [{ col: 'estado', op: 'no_es', value: 'Listo' }], card: { size: 'm', layout: 'list' } },
  { name: 'Cronograma', type: 'timeline' },
  { name: 'Todas' },
  { name: 'Hechas', filters: [{ col: 'estado', op: 'es', value: 'Listo' }] },
];
const HELP: Record<string, string> = {
  nombre: 'La tarea. Clic para cambiarle el nombre.',
  ejecutor: 'Quién la hace. Pueden ser varios.',
  prioridad: 'Cuánto falta para la entrega. ✨ más de un día · 😱 menos de un día · 🔴 atrasada.',
  estado: 'Sin empezar → En curso → En revisión → Por aprobar → Listo. ✅ Aprobada para Claude = Claude la hace sin preguntar · ⏳ Esperando = Claude espera algo de Emanuel o Moisés.',
  app: 'Dónde se hace: 🌐 todo el ecosistema, Finanzas, la nube, la Plantilla, Project o 👤 Cliente (trabajo para un cliente; elige cuál en la columna Cliente).',
  cliente: 'Para qué cliente es. Son los clientes de la nube: “+ Nuevo cliente” lo crea ahí mismo.',
  etiqueta: 'Qué va primero: 🔥 urgente e importante, ⭐ importante, ⚡ urgente o puede esperar.',
  empieza: 'Cuándo parte. Con la entrega arma la barra del cronograma.',
  entrega: 'Fecha de entrega (vence al final de ese día).',
  descripcion: 'Lo que hay que hacer, corto.',
};

const Pill: React.FC<{ cls: string; children: React.ReactNode }> = ({ cls, children }) => (
  <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${cls}`}>{children}</span>
);

/** Ejecutor: photo + bold name for each person; click opens THE people menu (EntityMenu — the same one
 * as Closers / Clientes: directory link, search, + Nuevo, photos, roles), several people allowed. */
type PeopleKind = { empty: string; newLabel: string; directory: { label: string; tab: string } };
const EJECUTOR: PeopleKind = { empty: 'Sin ejecutor', newLabel: 'Nuevo ejecutor', directory: { label: 'Ejecutores', tab: 'personal' } };
/** Cliente: la misma vista que Ejecutor, con los clientes de la nube (mc_clients). */
export const CLIENTE: PeopleKind = { empty: 'Sin cliente', newLabel: 'Nuevo cliente', directory: { label: 'Clientes', tab: 'clientes' } };
/** Real accounts in the people menu (Emanuel, 2026-11-29): search by exact email + add → the person connects when they accept. */
export type AccountSearch = { find: (email: string) => Promise<FoundAccount | null>; add: (acc: FoundAccount) => Promise<string | null> };
export const PeopleCell: React.FC<{ value: string[]; entities: Entity[]; photoOf: (name: string) => string | null; onChange: (v: string[]) => void; onCreate: (name: string) => Promise<string | null>; kind?: PeopleKind; accounts?: AccountSearch }> = ({ value, entities, photoOf, onChange, onCreate, kind = EJECUTOR, accounts }) => {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  return (
    <>
      <button type="button" onClick={(e) => setAnchor(e.currentTarget.getBoundingClientRect())} className="flex min-w-0 flex-col items-start gap-1 rounded-md text-left hover:bg-white/[0.04]">
        {value.length ? (
          value.map((p) => (
            <span key={p} className="inline-flex items-center gap-1.5">
              <McAvatar name={p} url={photoOf(p)} size={18} />
              <b className="truncate font-semibold text-white">{p}</b>
            </span>
          ))
        ) : (
          <span className="text-zinc-500">{kind.empty}</span>
        )}
      </button>
      {anchor && (
        <EntityMenu
          anchor={anchor}
          items={entities}
          value={null}
          values={value}
          noneLabel={kind.empty}
          newLabel={kind.newLabel}
          directory={kind.directory}
          onCreate={onCreate}
          onFindAccount={accounts?.find}
          onAddAccount={accounts?.add}
          onPick={(id) => onChange(id === null ? [] : value.includes(id) ? value.filter((x) => x !== id) : [...value, id])}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  );
};

/** What a task's page needs to show its properties. It lives apart: the note's window isn't under the Daily. */
type PageData = {
  tasks: DailyTask[];
  now: number;
  patch: (id: string, p: Partial<DailyTask>) => void;
  entities: Entity[];
  photoOf: (name: string) => string | null;
  createPerson: (name: string) => Promise<string | null>;
  accounts?: AccountSearch;
  clientEntities: Entity[];
  clientPhotoOf: (name: string) => string | null;
  createClient: (name: string) => Promise<string | null>;
  statusOptions: { value: string; label: string }[];
  tagOptions: { value: string; label: string }[];
  appOptions: { value: string; label: string }[];
  appLabel: string;
  actions: TaskActions;
};
const pageData = { data: null as PageData | null, subs: new Set<() => void>() };
const publishPage = (data: PageData | null) => {
  pageData.data = data;
  pageData.subs.forEach((f) => f());
};
const subscribePage = (f: () => void) => {
  pageData.subs.add(f);
  return () => {
    pageData.subs.delete(f);
  };
};
const PRIORITY_TONE = { ok: 'text-emerald-700', soon: 'text-amber-700', late: 'text-rose-700', done: 'text-zinc-900/50', none: 'text-zinc-900/40' };

/** Under the title of a task's note: its properties, like a Notion page (Emanuel, 2026-11-02). */
const TaskProperties: React.FC<{ id: string }> = ({ id }) => {
  const d = React.useSyncExternalStore(subscribePage, () => pageData.data, () => null);
  const t = d?.tasks.find((x) => `pendiente:${x.id}` === id);
  if (!d || !t) return null;
  const p = priorityOf(t, d.now);
  const empty = <span className="text-zinc-900/40">Vacío</span>;
  const rows: [string, React.ComponentType<{ className?: string }>, React.ReactNode][] = [
    ['Ejecutor', User, <PeopleCell key="e" value={t.executors} entities={d.entities} photoOf={d.photoOf} onChange={(v) => d.patch(t.id, { executors: v })} onCreate={d.createPerson} accounts={d.accounts} />],
    ['Empieza', CalendarDays, <Editable key="s" label="Empieza" value={t.start} kind="date" noConfirm onSave={async (v) => d.patch(t.id, { start: (v as string) || null })}>{showDate(t.start) || empty}</Editable>],
    ['Entrega', CalendarDays, <Editable key="d" label="Entrega" value={t.due} kind="date" noConfirm onSave={async (v) => d.patch(t.id, { due: (v as string) || null })}>{showDate(t.due) || empty}</Editable>],
    ['Se repite', RepeatIcon, <Editable key="r" label="Se repite" value={t.repeat ?? 'no'} kind="select" required options={REPEAT_OPTIONS} noConfirm onSave={async (v) => d.patch(t.id, repeatPatch(t, v))}>{isRepeat(t.repeat) ? <span data-help={repeatHelp(t)}>🔁 {REPEAT_INFO[t.repeat]}</span> : <span className="text-zinc-900/40">No · tocar para elegir</span>}</Editable>],
    ['Estado', Loader, <Editable key="st" label="Estado" value={t.status} kind="select" required options={d.statusOptions} noConfirm onSave={async (v) => d.patch(t.id, { status: (v as DailyStatus) || t.status })}><Pill cls={STATUS_INFO[asStatus(t.status)].cls}>{STATUS_INFO[asStatus(t.status)].label}</Pill></Editable>],
    ['Prioridad', Sigma, <div key="p" className={`font-semibold ${PRIORITY_TONE[p.tone]}`}>{p.text}</div>],
    ['Etiqueta', CircleDot, <Editable key="t" label="Etiqueta" value={t.tag} kind="select" required options={d.tagOptions} noConfirm onSave={async (v) => d.patch(t.id, { tag: (v as DailyTag) || t.tag })}><Pill cls={TAG_INFO[t.tag].cls}>{TAG_INFO[t.tag].label}</Pill></Editable>],
    ['Fast', Loader, <button key="f" type="button" aria-pressed={!!t.fast} onClick={() => d.patch(t.id, { fast: !t.fast })} className="font-semibold">{t.fast ? '🏃 Sí, 10 minutos o menos' : <span className="text-zinc-900/40">No · tocar para marcar</span>}</button>],
    ['Cliente', Users, <PeopleCell key="c" kind={CLIENTE} value={t.clients ?? []} entities={d.clientEntities} photoOf={d.clientPhotoOf} onChange={(v) => d.patch(t.id, { clients: v })} onCreate={d.createClient} />],
    [d.appLabel, LayoutGrid, <Editable key="a" label={d.appLabel} value={t.app} kind="select" required options={d.appOptions} noConfirm onSave={async (v) => d.patch(t.id, { app: String(v || t.app) })}>{t.app || empty}</Editable>],
    ['Descripción', AlignLeft, <Editable key="n" label="Descripción" value={t.description} noConfirm onSave={async (v) => d.patch(t.id, { description: String(v ?? '') })}>{t.description || empty}</Editable>],
  ];
  return (
    <div className="mt-4 space-y-1 border-b border-black/10 pb-4 text-sm text-zinc-900">
      {rows.map(([label, Icon, value]) => (
        <div key={label} className="grid grid-cols-[150px_1fr] items-start gap-3 rounded-md px-1 py-1 hover:bg-black/[0.04]">
          <span className="flex items-center gap-2 text-zinc-900/55"><Icon className="h-4 w-4 shrink-0" /> {label}</span>
          <div className="min-w-0 [&_b]:text-zinc-900 [&_span]:text-inherit">{value}</div>
        </div>
      ))}
    </div>
  );
};

/** Last thing on a task's page: Archivar and Borrar live here (and on right click), not in the row. */
const TaskFooter: React.FC<{ id: string; onClose: () => void }> = ({ id, onClose }) => {
  const d = React.useSyncExternalStore(subscribePage, () => pageData.data, () => null);
  const t = d?.tasks.find((x) => `pendiente:${x.id}` === id);
  if (!d || !t) return null;
  const btn = 'inline-flex items-center gap-1.5 rounded-lg border border-black/15 px-3 py-1.5 text-xs font-semibold text-zinc-900/70 hover:bg-black/10';
  return (
    <div className="flex gap-2">
      <button type="button" className={btn} onClick={() => { d.actions.onArchive(t); onClose(); }}>
        {t.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />} {t.archived ? 'Desarchivar' : 'Archivar'}
      </button>
      <button type="button" className={`${btn} hover:text-rose-700`} onClick={async () => { if (await d.actions.onDelete(t)) onClose(); }}>
        <Trash2 className="h-3.5 w-3.5" /> Borrar
      </button>
    </div>
  );
};

/** A task's page = its own gray note (Sistema de Notas), started from the explanation in utils/dailyPages. */
type TaskActions = { onArchive: (t: DailyTask) => void; onDelete: (t: DailyTask) => Promise<boolean> };
type DailyMode = { docKey: string; labs: boolean; compact?: boolean };

const useTaskPage = (t: DailyTask) => {
  const bridge = useNotesBridge();
  if (!bridge?.openLinkedNote) return null;
  const id = `pendiente:${t.id}`;
  const note = bridge.linkedNote?.('task', id) ?? null;
  const open = () => {
    const extra = t.oldNote ? `<h2>📝 Nota anterior</h2><p>${t.oldNote.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>` : '';
    bridge.openLinkedNote!('task', id, t.title, 'Daily', undefined, `Daily · ${t.title}`, { html: dailyPageHtml(t) + extra, color: 'graphite' });
  };
  return { note, open };
};

/** Notion's "ABRIR" next to the name: opens the task's page (window modes: lateral, centro, flotante, completa). */
const OpenButton: React.FC<{ t: DailyTask }> = ({ t }) => {
  const page = useTaskPage(t);
  if (!page) return null;
  return (
    <button
      type="button"
      onClick={page.open}
      data-help="Abre la página de la tarea: qué hay que hacer, paso a paso, y espacio para tus notas y archivos."
      className="absolute right-0 top-0 hidden items-center gap-1.5 rounded-lg border border-white/15 bg-[#1c1f26] px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-200 shadow hover:bg-[#262a33] focus:inline-flex group-hover/row:inline-flex"
    >
      <PanelLeft className="h-3.5 w-3.5" /> Abrir
    </button>
  );
};

/** A board card opens the task's page on click (same page as ABRIR). */
const CardOpen: React.FC<{ t: DailyTask; children: React.ReactNode }> = ({ t, children }) => {
  const page = useTaskPage(t);
  return (
    <button type="button" onClick={page?.open} className="block w-full cursor-[inherit]">
      {children}
    </button>
  );
};

/** Names with their photo, read-only (a shared task: only its owner changes who does it). */
const StaticPeople: React.FC<{ names: string[]; photoOf: (name: string) => string | null }> = ({ names, photoOf }) =>
  names.length ? (
    <span className="flex min-w-0 flex-col items-start gap-1">
      {names.map((n) => (
        <span key={n} className="inline-flex min-w-0 items-center gap-1.5">
          <McAvatar name={n} url={photoOf(n)} size={20} />
          <span className="truncate text-sm font-semibold text-white">{n}</span>
        </span>
      ))}
    </span>
  ) : (
    <span className="text-zinc-500">—</span>
  );

const Board: React.FC<DailyMode> = ({ docKey: KEY, labs, compact }) => {
  const store = useDocStore();
  const { name, space, userId } = useSpace();
  const views = useTableViewsStore();
  const confirm = useConfirm();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  const raw = store?.ready ? (store.get(KEY) as DailyDoc | null) : null;
  const saved = raw && Array.isArray(raw.tasks) ? raw : null;
  // Cuenta nueva: parte con la Daily por defecto, y desde ahí es toda suya.
  useEffect(() => {
    if (!store?.ready || saved || labs) return;
    store.set(KEY, starterDaily(name, space));
  }, [store, saved, labs, KEY, name, space]);
  // The "Depende de" relation (this table → itself) that draws the timeline's arrows.
  useEffect(() => {
    if (!views?.ready) return;
    const cf = (views.get(`${TABLE}::campos`) as { fields?: { id: string; type: string; relation?: { table: string } }[]; values?: Record<string, unknown> } | null) ?? {};
    if ((cf.fields ?? []).some((f) => f.type === 'relation' && f.relation?.table === TABLE)) return;
    views.set(`${TABLE}::campos`, { ...cf, fields: [...(cf.fields ?? []), { id: 'dep', name: 'Depende de', type: 'relation', relation: { table: TABLE, reverseId: null } }], values: cf.values ?? {} });
  }, [views]);

  // Estados desconocidos → «Sin empezar» al mostrar (no se reescribe nada hasta que alguien edite la tarea).
  const today = dayOf(new Date(now).toISOString());
  const doc: DailyDoc = useMemo(() => {
    const d = saved ?? { tasks: [] };
    const tasks = Array.isArray(d.tasks) ? d.tasks : [];
    const shown = tasks.map((t) => roll(asStatus(t.status) === t.status ? t : { ...t, status: asStatus(t.status) }));
    return tasks === d.tasks && shown.every((t, i) => t === tasks[i]) ? d : { ...d, tasks: shown };
    // `today`: a page left open overnight reopens what repeats.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, today]);
  const people = Array.from(new Set([...(labs ? DEFAULT_PEOPLE : [name].filter(Boolean)), ...(doc.people ?? [])]));
  const apps = Array.from(new Set([...(labs ? DEFAULT_APPS : []), ...(doc.apps ?? []), ...doc.tasks.map((t) => t.app).filter(Boolean)]));
  // Always build on the latest saved list (a page left open must not undo edits made meanwhile).
  const fresh = (): DailyDoc => {
    const d = store?.get(KEY) as DailyDoc | null;
    return d && Array.isArray(d.tasks) ? { ...d, tasks: d.tasks.map(roll) } : doc;
  };
  const save = (tasks: DailyTask[], extra: Partial<DailyDoc> = {}) => store?.set(KEY, { ...fresh(), ...extra, tasks });
  // A team edit takes the 🤖 off (it only marks what Claude changed last).
  const patch = (id: string, p: Partial<DailyTask>) => {
    const sh = shared.find((t) => t.id === id)?.shared;
    if (sh) return void (p.status && setSharedStatus(id, sh, p.status));
    save(fresh().tasks.map((t) => (t.id === id ? { ...t, ...p, by: null, byAt: null } : t)));
  };
  // 🔄 Tareas compartidas (Emanuel, 2026-11-29): the ones others assigned me show up in MY table, with their dates;
  // I can change their status (it lands in the owner's Daily); the rest only the owner edits.
  const [shared, setShared] = useState<DailyTask[]>([]);
  const loadShared = React.useCallback(async () => {
    const { data, error } = await supabase.rpc('my_assigned_tasks');
    if (error) return; // con un corte queda lo que ya se veía; vuelve a leer en 15 s
    type R = { owner_scope: string; owner_name: string; owner_avatar: string | null; task: DailyTask };
    setShared(
      ((data ?? []) as R[])
        .filter((r) => r.task?.id)
        .map((r) => ({ ...r, task: roll(r.task) }))
        .map((r) => ({
          ...r.task,
          executors: r.task.executors ?? [],
          status: r.task.status && STATUS_INFO[r.task.status] ? r.task.status : 'sin_empezar',
          tag: r.task.tag && TAG_INFO[r.task.tag] ? r.task.tag : 'importante',
          order: r.task.order ?? 0,
          description: r.task.description ?? '',
          id: `shared:${r.owner_scope}:${r.task.id}`,
          shared: { owner: r.owner_scope, ownerName: r.owner_name, ownerAvatar: r.owner_avatar, taskId: r.task.id },
        })),
    );
  }, []);
  useEffect(() => {
    loadShared();
    const pull = () => document.visibilityState === 'visible' && loadShared();
    const t = setInterval(pull, 15000);
    window.addEventListener('focus', pull);
    document.addEventListener('visibilitychange', pull);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', pull);
      document.removeEventListener('visibilitychange', pull);
    };
  }, [loadShared]);
  const setSharedStatus = async (id: string, sh: NonNullable<DailyTask['shared']>, status: DailyStatus) => {
    setShared((l) => l.map((t) => (t.id === id ? { ...t, status } : t)));
    const { data } = await supabase.rpc('set_assigned_task_status', { p_owner: sh.owner, p_task: sh.taskId, p_status: status });
    if (!data) loadShared();
  };
  // Claude writes the Daily from the terminal: bring its changes in when coming back to the tab and every 15 s.
  useEffect(() => {
    // Every account (2026-11-29): someone I invited may change a status from their own Daily.
    if (!store?.reload) return;
    const pull = () => document.visibilityState === 'visible' && store.reload!(KEY);
    const t = setInterval(pull, 15000);
    window.addEventListener('focus', pull);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', pull);
    };
  }, [store, labs, KEY]);
  // What's just been created goes above everything, even the urgent ones, until it's named and the page reloads.
  const [newIds, setNewIds] = useState<string[]>([]);
  const [writing, setWriting] = useState<string | null>(null);
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; t: DailyTask } | null>(null);
  // 🎨 Pintar una tarea (clic derecho → Pintar, o mantener 2 s en el celular).
  const [paint, setPaint] = useState<{ x: number; y: number; id: string } | null>(null);
  const hold = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Acciones múltiples (Emanuel, 2026-11-12): marcar varias tareas y cambiarlas / archivarlas / borrarlas juntas.
  const [sel, setSel] = useState<string[]>([]);
  const toggleSel = (id: string) => setSel((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const patchMany = (p: Partial<DailyTask> | ((t: DailyTask) => Partial<DailyTask>)) =>
    save(fresh().tasks.map((t) => (sel.includes(t.id) ? { ...t, ...(typeof p === 'function' ? p(t) : p), by: null, byAt: null } : t)));
  const isNew = React.useCallback((t: DailyTask) => newIds.includes(t.id) || t.title === 'Nueva tarea', [newIds]);
  // A new task takes the filters on screen, so it appears right there (like Notion).
  const filters = React.useRef<Filter[]>([]);
  // The table passes its own filters; the Tablero passes ITS filters (Emanuel, 2026-11-16).
  const fromFilters = (list: Filter[] = filters.current) => {
    const out: Partial<DailyTask> = {};
    const lower = (t: string) => t.trim().toLowerCase();
    const pick = <K extends string>(info: Record<K, { label: string }>, v: string) => (Object.keys(info) as K[]).find((k) => lower(info[k].label) === v || lower(info[k].label).includes(v));
    for (const f of list) {
      if (f.op === 'igual' && f.value && (f.col === 'entrega' || f.col === 'empieza')) out[f.col === 'entrega' ? 'due' : 'start'] = f.value;
      const v = lower(f.op === 'en' ? f.value.split('|')[0] : f.value);
      // "no es" / "no contiene": if the default would hide the new task, take the first value that passes.
      if (v && (f.op === 'no_es' || f.op === 'no_contiene')) {
        const ok = (label: string) => (f.op === 'no_es' ? lower(label) !== v : !lower(label).includes(v));
        if (f.col === 'etiqueta' && !ok(TAG_INFO[out.tag ?? 'importante'].label)) out.tag = (Object.keys(TAG_INFO) as DailyTag[]).find((k) => ok(TAG_INFO[k].label)) ?? out.tag;
        if (f.col === 'estado' && !ok(STATUS_INFO[asStatus(out.status)].label)) out.status = (Object.keys(STATUS_INFO) as DailyStatus[]).find((k) => ok(STATUS_INFO[k].label)) ?? out.status;
        continue;
      }
      if (!v || !['es', 'en', 'contiene'].includes(f.op)) continue;
      if (f.col === 'estado') out.status = pick(STATUS_INFO, v) ?? out.status;
      if (f.col === 'etiqueta') out.tag = pick(TAG_INFO, v) ?? out.tag;
      if (f.col === 'app') out.app = apps.find((a) => lower(a) === v || lower(a).includes(v)) ?? out.app;
      if (f.col === 'cliente') {
        const c = clientEntities.find((e) => lower(e.name).includes(v))?.name;
        if (c) out.clients = [c];
      }
      if (f.col === 'ejecutor') {
        const who = entities.find((e) => lower(e.name).includes(v))?.name;
        if (who) out.executors = [who];
      }
    }
    return out;
  };
  const add = (p: Partial<DailyTask> = {}, list?: Filter[]) => {
    const id = newId();
    setNewIds((l) => [...l, id]);
    save([...fresh().tasks, { id, title: 'Nueva tarea', executors: [], status: 'sin_empezar', app: labs ? ECOSYSTEM : (apps[0] ?? ''), tag: 'importante', start: todayISO(), due: null, description: '', order: Math.max(0, ...fresh().tasks.map((t) => t.order)) + 1, ...fromFilters(list), ...p }]);
    return id;
  };
  // Two confirmations: deleting is final (archiving is the soft option).
  const remove = async (t: DailyTask) => {
    if (!(await confirm({ title: `¿Borrar “${t.title}”?`, message: 'Se quita de la Daily para siempre. Si solo quieres sacarla de la vista, mejor archívala. Su página queda en Notas.', confirmLabel: 'Borrar', tone: 'danger' }))) return false;
    if (!(await confirm({ title: '¿Estás seguro?', message: 'No se puede deshacer.', confirmLabel: 'Sí, borrar', tone: 'danger' }))) return false;
    save(fresh().tasks.filter((x) => x.id !== t.id));
    return true;
  };
  const [showArchived, setShowArchived] = useState(false);
  // People = Recursos humanos of this account (mc_people: photo, roles) + Claude; photos also from profiles.
  const [staff, setStaff] = useState<{ name: string; avatar_url: string | null; roles: string[]; email: string | null; user_id: string | null }[]>([]);
  // ✓ Verificado = connected to a real account with name + phone + email (mw_verified_users).
  const [verified, setVerified] = useState<Set<string>>(new Set());
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const loadStaff = React.useCallback(async () => {
    const [pp, pr] = await Promise.all([
      supabase.from('mc_people').select('name, avatar_url, roles, email, user_id').eq('owner_scope', userId ?? '').is('archived_at', null).order('name'),
      supabase.from('profiles').select('"displayName", "avatarUrl"').not('avatarUrl', 'is', null),
    ]);
    if (pp.error) return; // con un corte quedan las personas que ya se veían
    const rows = ((pp.data ?? []) as { name: string; avatar_url: string | null; roles: string[] | null; email: string | null; user_id: string | null }[]).map((x) => ({ ...x, roles: x.roles ?? [] }));
    setStaff(rows);
    const uids = rows.map((x) => x.user_id).filter((x): x is string => !!x);
    if (uids.length) {
      const { data: v } = await supabase.rpc('mw_verified_users', { uids });
      setVerified(new Set(((v ?? []) as unknown[]).map((x) => (typeof x === 'string' ? x : String((x as Record<string, unknown>).mw_verified_users ?? '')))));
    } else setVerified(new Set());
    const m: Record<string, string> = {};
    for (const x of (pr.data ?? []) as { displayName: string | null; avatarUrl: string | null }[]) if (x.displayName && x.avatarUrl) m[nameKey(x.displayName)] ??= x.avatarUrl;
    if (!pr.error) setPhotos(m);
  }, [userId]);
  useEffect(() => {
    loadStaff();
  }, [loadStaff]);
  // Clientes = los de la nube que esta cuenta ve (mc_clients: los suyos y, en el equipo, los de Master Wolf 'mw'), con su foto.
  const [clientRows, setClientRows] = useState<{ name: string; avatar_url: string | null }[]>([]);
  const loadClients = React.useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase.from('mc_clients').select('name, avatar_url').is('archived_at', null).order('name');
    if (error) return;
    setClientRows((data ?? []) as { name: string; avatar_url: string | null }[]);
  }, [userId]);
  useEffect(() => {
    loadClients();
  }, [loadClients]);
  // Si la primera lectura cayó en un corte, personas y clientes se leen de nuevo al volver internet.
  useEffect(() => {
    const back = () => {
      loadStaff();
      loadClients();
    };
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [loadStaff, loadClients]);
  const cap = (r: string) => r.charAt(0).toUpperCase() + r.slice(1);
  const CHATGPT = 'ChatGPT Master Wolf'; // trabaja por el conector de la nube (docs/CONECTOR-IA.md allá)
  const entities: Entity[] = [
    ...staff.map((x) => ({ id: x.name, name: x.name, avatar_url: x.avatar_url ?? photos[nameKey(x.name)] ?? null, sub: x.roles.map(cap).join(' · ') || null, verified: !!x.user_id && verified.has(x.user_id) })),
    ...(labs ? [{ id: 'Claude', name: 'Claude', avatar_url: '/people/claude.svg', sub: 'Asistente IA' }, { id: CHATGPT, name: CHATGPT, avatar_url: '/people/chatgpt.svg', sub: 'Asistente IA · clientes' }] : []),
    ...people.filter((n) => n !== 'Claude' && n !== CHATGPT && !staff.some((x) => nameKey(x.name) === nameKey(n))).map((n) => ({ id: n, name: n, avatar_url: photos[nameKey(n)] ?? null, sub: null })),
  ];
  // "+ Nuevo ejecutor" = a new person in Recursos humanos (like "+ Nuevo closer").
  const createPerson = async (name: string) => {
    if (!userId) return null;
    const { error } = await supabase.from('mc_people').insert({ owner_scope: userId, name, roles: [] });
    // 23505 = ya existe (doble clic): es la misma persona, no un error.
    if (error && error.code !== '23505') return null;
    await loadStaff();
    return name;
  };
  // Everyone the Daily already names becomes a person in Recursos humanos (so you can add their email there and
  // they connect when they sign up). Once per missing name; Claude is not a person.
  const synced0 = React.useRef(false);
  useEffect(() => {
    if (!userId || !store?.ready || synced0.current) return;
    synced0.current = true;
    (async () => {
      const { data, error } = await supabase.from('mc_people').select('name').eq('owner_scope', userId);
      if (error) return void (synced0.current = false); // sin poder leer no se crea a nadie
      const have = new Set(((data ?? []) as { name: string }[]).map((x) => nameKey(x.name)));
      const used = Array.from(new Set([...people, ...doc.tasks.flatMap((t) => t.executors ?? [])])).filter((n) => n && nameKey(n) !== 'claude' && !have.has(nameKey(n)));
      if (!used.length) return;
      for (const name of used) await supabase.from('mc_people').insert({ owner_scope: userId, name, roles: [] });
      loadStaff();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, store?.ready]);
  // A real account by its exact email: if a person with that email or name exists, it gets the email; else a new person.
  const accounts: AccountSearch = {
    find: async (email) => {
      const { data, error } = await supabase.rpc('find_account_by_email', { p_email: email });
      if (error) throw new Error(error.message); // un corte no es «nadie tiene cuenta»
      const r = ((data ?? []) as { id: string; display_name: string; avatar_url: string | null }[])[0];
      return r ? { ...r, email } : null;
    },
    add: async (acc) => {
      if (!userId) return null;
      const same = staff.find((x) => (x.email ?? '').toLowerCase() === acc.email.toLowerCase()) ?? staff.find((x) => nameKey(x.name) === nameKey(acc.display_name));
      if (same) {
        if ((same.email ?? '').toLowerCase() !== acc.email.toLowerCase()) {
          const { error } = await supabase.from('mc_people').update({ email: acc.email }).eq('owner_scope', userId).eq('name', same.name);
          if (error) return null;
        }
        await loadStaff();
        return same.name;
      }
      const { error } = await supabase.from('mc_people').insert({ owner_scope: userId, name: acc.display_name, email: acc.email, avatar_url: acc.avatar_url, roles: [] });
      if (error) return null;
      await loadStaff();
      return acc.display_name;
    },
  };
  const clientEntities: Entity[] = [
    ...clientRows.map((x) => ({ id: x.name, name: x.name, avatar_url: x.avatar_url, sub: 'Cliente' })),
    ...Array.from(new Set(doc.tasks.flatMap((t) => t.clients ?? [])))
      .filter((n) => !clientRows.some((x) => nameKey(x.name) === nameKey(n)))
      .map((n) => ({ id: n, name: n, avatar_url: null, sub: null })),
  ];
  // "+ Nuevo cliente" = un cliente nuevo en la nube (mc_clients), el mismo que ven Finanzas y Project.
  const createClient = async (name: string) => {
    if (!userId) return null;
    const { error } = await supabase.from('mc_clients').insert({ id: crypto.randomUUID(), owner_scope: labs ? 'mw' : userId, name });
    if (error) return null;
    await loadClients();
    return name;
  };
  const clientPhotoOf = (name: string) => clientRows.find((x) => nameKey(x.name) === nameKey(name))?.avatar_url ?? null;
  const photoOf = (name: string) =>
    nameKey(name) === 'claude' ? '/people/claude.svg' : (staff.find((x) => nameKey(x.name) === nameKey(name))?.avatar_url ?? photos[nameKey(name)] ?? null);
  // One name: whichever side changed since the last match (what the link remembers) brings the other along.
  const bridge = useNotesBridge();
  const allNotes = bridge?.pickableNotes;
  const synced = React.useRef(new Map<string, string>());
  useEffect(() => {
    if (!bridge?.renameLinked || !store?.ready) return;
    for (const t of doc.tasks) {
      const linkId = `pendiente:${t.id}`;
      const note = bridge.linkedNote?.('task', linkId);
      const link = note?.links?.find((l) => l.id === linkId);
      if (!note || !link) continue;
      // Sin espacios de más, y cada cambio una sola vez: si no, una nota con un espacio al inicio se guarda sin parar.
      const title = note.title.trim();
      const label = (link.label ?? '').trim();
      const name = t.title.trim();
      const pick = title && title !== label ? title : name !== label ? name : null;
      if (!pick || synced.current.get(linkId) === pick) continue;
      synced.current.set(linkId, pick);
      if (pick !== name) patch(t.id, { title: pick });
      bridge.renameLinked(note.id, pick, linkId);
    }
  }, [allNotes, doc.tasks, store?.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const linkPanel = bridge?.linkPanel;
  useEffect(() => linkPanel?.('task', TaskProperties, TaskFooter, TASK_TEMPLATE), [!!linkPanel]); // eslint-disable-line react-hooks/exhaustive-deps

  const actions: TaskActions = { onArchive: (t) => patch(t.id, { archived: !fresh().tasks.find((x) => x.id === t.id)?.archived }), onDelete: remove };

  // 🏃 Solo las fast: para despachar varias seguidas.
  const [onlyFast, setOnlyFast] = useState(false);
  // Urgente e importante first, then what's due sooner; finished at the end.
  const rows = useMemo(
    () =>
      [...doc.tasks.filter((t) => !!t.archived === showArchived), ...(showArchived ? [] : shared)].filter((t) => !onlyFast || t.fast).sort((a, b) => {
        if (isNew(a) || isNew(b)) return Number(isNew(b)) - Number(isNew(a)) || b.order - a.order;
        const da = a.status === 'listo' ? 1 : 0;
        const db = b.status === 'listo' ? 1 : 0;
        return da - db || TAG_INFO[a.tag].rank - TAG_INFO[b.tag].rank || priorityOf(a, now).ms - priorityOf(b, now).ms || a.order - b.order;
      }),
    [doc.tasks, shared, now, showArchived, isNew, onlyFast]
  );
  const live = [...doc.tasks.filter((t) => !t.archived), ...shared];
  const counts = { abiertas: live.filter((t) => t.status !== 'listo').length, atrasadas: live.filter((t) => priorityOf(t, now).tone === 'late').length, hoy: live.filter((t) => priorityOf(t, now).tone === 'soon').length };

  const opt = <K extends string>(info: Record<K, { label: string }>) => (Object.keys(info) as K[]).map((k) => ({ value: k, label: info[k].label }));
  const statusOptions = opt(STATUS_INFO).filter((o) => labs || (o.value !== 'aprobada_claude' && o.value !== 'esperando'));
  useEffect(() => {
    publishPage({ tasks: doc.tasks, now, patch, entities, photoOf, createPerson, accounts, clientEntities, clientPhotoOf, createClient, statusOptions, tagOptions: opt(TAG_INFO), appOptions: apps.map((a) => ({ value: a, label: a })), appLabel: labs ? 'Aplicación' : 'Área', actions });
  });
  useEffect(() => () => publishPage(null), []);

  const columns: Col<DailyTask>[] = [
    {
      key: 'nombre',
      label: 'Nombre',
      noClamp: true,
      cell: (t) =>
        t.shared ? (
          <span className="flex items-start gap-2">
            <span data-help={`Tarea de la Daily de ${t.shared.ownerName}: aquí puedes cambiar su estado`} className="mt-0.5 shrink-0">
              <McAvatar name={t.shared.ownerName} url={t.shared.ownerAvatar} size={18} />
            </span>
            <span className="min-w-0">
              <b className={`line-clamp-2 font-semibold text-white ${t.status === 'listo' ? 'line-through opacity-60' : ''}`}>{t.title}</b>
              <span className="block text-[11px] text-zinc-500">De {t.shared.ownerName}</span>
            </span>
          </span>
        ) : (
        <span
          className="group/row relative flex items-start gap-1"
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setRowMenu({ x: e.clientX, y: e.clientY, t });
          }}
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse') return;
            const x = e.clientX, y = e.clientY;
            if (hold.current) clearTimeout(hold.current);
            hold.current = setTimeout(() => { navigator.vibrate?.(15); setPaint({ x, y, id: t.id }); }, 2000);
          }}
          onPointerUp={() => hold.current && clearTimeout(hold.current)}
          onPointerCancel={() => hold.current && clearTimeout(hold.current)}
          onPointerMove={() => hold.current && clearTimeout(hold.current)}
        >
          <input
            type="checkbox"
            checked={sel.includes(t.id)}
            onChange={() => toggleSel(t.id)}
            aria-label="Seleccionar tarea"
            data-sel={t.id}
            data-help="Marca varias para cambiarlas, archivarlas o borrarlas juntas"
            className={`mt-1 h-3.5 w-3.5 shrink-0 cursor-pointer accent-sky-500 ${sel.length || sel.includes(t.id) ? '' : 'opacity-0 group-hover/row:opacity-100 focus:opacity-100'}`}
          />
          <Editable label="Nombre" value={t.title} noConfirm required autoEdit={writing === t.id} placeholder="Nueva tarea" onEditEnd={() => setWriting(null)} onSave={async (v) => patch(t.id, { title: String(v ?? '').trim() || t.title })}>
            <b className={`line-clamp-2 font-semibold text-white ${t.status === 'listo' ? 'line-through opacity-60' : ''}`}>{t.title}</b>
          </Editable>
          {t.fast && <span className="shrink-0 text-xs" data-help="Tarea fast: máximo 10 minutos">🏃</span>}
          {isRepeat(t.repeat) && <span className="shrink-0 text-xs" data-help={repeatHelp(t)}>🔁</span>}
          {t.from === 'Duet' && (
            <span className="mt-0.5 shrink-0 rounded-full border border-violet-400/40 px-1.5 text-[10px] font-semibold text-violet-300" data-help="Esta tarea viene de Duet">Duet</span>
          )}
          {t.by && !isClaude(t.by) && (
            <span className="mt-0.5 shrink-0" data-help={`${t.by} le cambió el estado desde su cuenta${t.byAt ? ` · ${new Date(t.byAt).toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}`}>
              <McAvatar name={t.by} url={photoOf(t.by)} size={16} />
            </span>
          )}
          {isClaude(t.by ?? '') && (
            <span className="shrink-0 text-xs opacity-70" data-help={`Lo hizo Claude${t.byAt ? ` · ${new Date(t.byAt).toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}`}>
              🤖
            </span>
          )}
          <OpenButton t={t} />
        </span>
      ),
    },
    {
      key: 'ejecutor',
      label: 'Ejecutor',
      noClamp: true,
      cell: (t) => (t.shared ? <StaticPeople names={t.executors} photoOf={photoOf} /> : <PeopleCell value={t.executors} entities={entities} photoOf={photoOf} onChange={(v) => patch(t.id, { executors: v })} onCreate={createPerson} accounts={accounts} />),
    },
    {
      key: 'prioridad',
      label: 'Prioridad',
      cell: (t) => {
        const p = priorityOf(t, now);
        const tone = { ok: 'text-emerald-300', soon: 'text-amber-300', late: 'text-rose-300', done: 'text-zinc-400', none: 'text-zinc-500' }[p.tone];
        return <span className={`whitespace-nowrap text-sm font-semibold ${tone}`}>{p.text}</span>;
      },
    },
    {
      key: 'estado',
      label: 'Estado',
      cell: (t) => (
        <Editable label="Estado" value={t.status} kind="select" required options={statusOptions} noConfirm onSave={async (v) => patch(t.id, { status: (v as DailyStatus) || t.status })}>
          <Pill cls={STATUS_INFO[asStatus(t.status)].cls}>{STATUS_INFO[asStatus(t.status)].label}</Pill>
        </Editable>
      ),
    },
    {
      key: 'app',
      label: labs ? 'Aplicación' : 'Área',
      cell: (t) => (
        <Editable disabled={!!t.shared} label="Aplicación" value={t.app} kind="select" required options={apps.map((a) => ({ value: a, label: a }))} noConfirm onSave={async (v) => patch(t.id, { app: String(v || t.app) })}>
          <span className="whitespace-nowrap text-zinc-200">{t.app}</span>
        </Editable>
      ),
    },
    {
      key: 'cliente',
      label: 'Cliente',
      noClamp: true,
      cell: (t) => t.shared ? <StaticPeople names={t.clients ?? []} photoOf={clientPhotoOf} /> : <PeopleCell kind={CLIENTE} value={t.clients ?? []} entities={clientEntities} photoOf={clientPhotoOf} onChange={(v) => patch(t.id, { clients: v, ...(labs && v.length && t.app === ECOSYSTEM ? { app: CLIENT_APP } : {}) })} onCreate={createClient} />,
    },
    {
      key: 'etiqueta',
      label: 'Etiqueta',
      cell: (t) => (
        <Editable disabled={!!t.shared} label="Etiqueta" value={t.tag} kind="select" required options={opt(TAG_INFO)} noConfirm onSave={async (v) => patch(t.id, { tag: (v as DailyTag) || t.tag })}>
          <Pill cls={TAG_INFO[t.tag].cls}>{TAG_INFO[t.tag].label}</Pill>
        </Editable>
      ),
    },
    {
      key: 'empieza',
      label: 'Empieza',
      cell: (t) => (
        <Editable disabled={!!t.shared} label="Empieza" value={t.start} kind="date" noConfirm onSave={async (v) => patch(t.id, { start: (v as string) || null })}>
          <span className="whitespace-nowrap text-zinc-300">{showDate(t.start) || '—'}</span>
        </Editable>
      ),
    },
    {
      key: 'entrega',
      label: 'Entrega',
      cell: (t) => (
        <Editable disabled={!!t.shared} label="Entrega" value={t.due} kind="date" noConfirm onSave={async (v) => patch(t.id, { due: (v as string) || null })}>
          <span className="whitespace-nowrap text-zinc-300">{showDate(t.due) || '—'}</span>
        </Editable>
      ),
    },
    {
      key: 'descripcion',
      label: 'Descripción',
      noClamp: true,
      cell: (t) => (
        <Editable disabled={!!t.shared} label="Descripción" value={t.description} noConfirm onSave={async (v) => patch(t.id, { description: String(v ?? '') })}>
          <span className="line-clamp-2 text-xs text-zinc-400">{t.description || 'Agregar descripción'}</span>
        </Editable>
      ),
    },
  ];

  const board = !showArchived && !compact && labs && (
    <DailyBoard
      id={TABLE}
      tasks={rows}
      now={now}
      photoOf={photoOf}
      selected={sel}
      onToggle={toggleSel}
      onSelect={setSel}
      onPatch={patch}
      onAdd={(lane, list, extra) => {
        // Like Notion: the new card takes the board's filters, and the column you clicked decides who does it.
        const f = fromFilters(list);
        add({ ...f, ...(extra ?? moveToLane({ executors: f.executors ?? [], status: f.status }, lane)) }, list);
      }}
      renderOpen={(t, children) => <CardOpen t={t}>{children}</CardOpen>}
    />
  );
  // "Seleccionar todas" in the table = the rows on screen right now (its view's filters + search).
  const tableBox = React.useRef<HTMLDivElement>(null);
  const tableIds = () => Array.from(tableBox.current?.querySelectorAll<HTMLInputElement>('input[data-sel]') ?? []).map((i) => i.dataset.sel!).filter(Boolean);
  const table = <div ref={tableBox}><DataTable id={labs ? TABLE : `${TABLE}-${space}`} title="Daily - Pendientes" noTitle onFilters={(f) => (filters.current = f)} columns={columns} rows={rows} rowKey={(t) => t.id} rowStyle={(t) => (t.color || t.border ? { ...(t.color ? { backgroundImage: `linear-gradient(${t.color}40, ${t.color}40)` } : {}), ...(t.border ? { boxShadow: `inset 4px 0 0 ${t.border}` } : {}) } : undefined)} minWidth={1400} defaultViews={VIEWS} help={HELP} empty="No hay tareas. Toca “Nueva tarea”." /></div>;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <p className="text-sm text-zinc-400">
          {counts.abiertas} abiertas · <span className="text-rose-300">{counts.atrasadas} atrasadas</span> · <span className="text-amber-300">{counts.hoy} vencen en menos de un día</span>
        </p>
        {(showArchived || doc.tasks.some((t) => t.archived)) && (
          <button type="button" onClick={() => setShowArchived((v) => !v)} className="text-xs font-semibold text-zinc-400 underline-offset-4 hover:text-white hover:underline">
            {showArchived ? '← Volver a las tareas' : `Ver archivadas (${doc.tasks.filter((t) => t.archived).length})`}
          </button>
        )}
        {(onlyFast || live.some((t) => t.fast && t.status !== 'listo')) && (
          <button type="button" aria-pressed={onlyFast} onClick={() => setOnlyFast((v) => !v)} data-help="Solo las tareas de 10 minutos o menos" className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${onlyFast ? 'bg-lime-500/20 text-lime-200 ring-lime-400/40' : 'text-zinc-400 ring-white/10 hover:text-white'}`}>
            🏃 Fast ({live.filter((t) => t.fast && t.status !== 'listo').length})
          </button>
        )}
        {compact && <a href="#daily" className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-zinc-300 hover:text-white">Abrir completa <ArrowUpRight className="h-4 w-4" /></a>}
        <button type="button" onClick={() => setWriting(add(onlyFast ? { fast: true } : undefined))} className={`${compact ? '' : 'ml-auto'} inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-sm font-semibold text-[#fff] hover:bg-sky-500`}>
          <Plus className="h-4 w-4" /> Nueva tarea
        </button>
      </div>
      {/* In a Section, like every Empresa table: its Configuración gets Tamaño, Mover and Apariencia. */}
      {compact ? (
        <Section n={1} id="daily-hoy" title="Pendientes" defaultFold="half">{table}</Section>
      ) : (
        <SectionOrder storageKey="organiza-daily-orden" ids={board ? ['daily-tabla', 'daily-tablero'] : ['daily-tabla']} blocks={{ 'daily-tabla': <Section n={1} id="daily-tabla" title="Daily - Pendientes">{table}</Section>, 'daily-tablero': board && <Section n={2} id="daily-tablero" title="Tablero · ¿Quién la hace?">{board}</Section> }} />
      )}
      {rowMenu && (
        <NameMenu
          x={rowMenu.x}
          y={rowMenu.y}
          onClose={() => setRowMenu(null)}
          items={[
            { label: sel.includes(rowMenu.t.id) ? 'Quitar de la selección' : 'Seleccionar', icon: <CheckSquare className="h-3.5 w-3.5" />, onClick: () => toggleSel(rowMenu.t.id) },
            { label: 'Seleccionar todas', icon: <CheckSquare className="h-3.5 w-3.5" />, onClick: () => setSel(tableIds()) },
            ...(rowMenu.t.shared ? [] : [{ label: rowMenu.t.fast ? 'Quitar marca fast' : 'Marcar como fast (≤ 10 min)', icon: <span className="text-xs">🏃</span>, onClick: () => patch(rowMenu.t.id, { fast: !rowMenu.t.fast }) }]),
            ...(rowMenu.t.shared ? [] : [{ label: rowMenu.t.repeat ? 'Dejar de repetir' : 'Repetir cada semana', icon: <RepeatIcon className="h-3.5 w-3.5" />, onClick: () => patch(rowMenu.t.id, repeatPatch(rowMenu.t, rowMenu.t.repeat ? 'no' : 'semana')) }]),
            ...(sel.length ? [{ label: 'Quitar la selección', icon: <X className="h-3.5 w-3.5" />, onClick: () => setSel([]) }] : []),
            { label: 'Pintar', icon: <Palette className="h-3.5 w-3.5" />, onClick: () => setPaint({ x: rowMenu.x, y: rowMenu.y, id: rowMenu.t.id }) },
            { label: rowMenu.t.archived ? 'Desarchivar' : 'Archivar', icon: rowMenu.t.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />, onClick: () => actions.onArchive(rowMenu.t) },
            { label: 'Borrar', icon: <Trash2 className="h-3.5 w-3.5" />, danger: true, onClick: () => actions.onDelete(rowMenu.t) },
          ]}
        />
      )}
      {paint && (() => {
        const pt = doc.tasks.find((x) => x.id === paint.id);
        return pt ? <ColorMenu x={paint.x} y={paint.y} title={pt.title} bg={pt.color} border={pt.border} onChange={(p) => patch(pt.id, { ...(p.bg_color !== undefined ? { color: p.bg_color } : {}), ...(p.border_color !== undefined ? { border: p.border_color } : {}) })} onClose={() => setPaint(null)} /> : null;
      })()}
      {sel.length > 0 && (
        <BulkBar
          count={sel.length}
          archivedView={showArchived}
          statusOptions={statusOptions}
          tagOptions={opt(TAG_INFO)}
          appOptions={apps.map((a) => ({ value: a, label: a }))}
          appLabel={labs ? 'Aplicación' : 'Área'}
          entities={entities}
          onCreatePerson={createPerson}
          onClear={() => setSel([])}
          onPatch={(p) => patchMany(p)}
          onLane={labs ? (lane) => patchMany((t) => moveToLane(t, lane)) : undefined}
          onExecutor={(name, mode) => patchMany((t) => ({ executors: mode === 'reemplazar' ? [name] : t.executors.includes(name) ? t.executors : [...t.executors, name] }))}
          onArchive={() => {
            patchMany({ archived: !showArchived });
            setSel([]);
          }}
          onDelete={async () => {
            const n = sel.length;
            if (!(await confirm({ title: `¿Borrar ${n} tarea${n === 1 ? '' : 's'}?`, message: 'Se quitan de la Daily para siempre. Si solo quieres sacarlas de la vista, mejor archívalas. Sus páginas quedan en Notas.', confirmLabel: 'Borrar', tone: 'danger' }))) return;
            if (!(await confirm({ title: '¿Estás seguro?', message: 'No se puede deshacer.', confirmLabel: 'Sí, borrar', tone: 'danger' }))) return;
            save(fresh().tasks.filter((x) => !sel.includes(x.id)));
            setSel([]);
          }}
        />
      )}
      {!showArchived && !compact && labs && <DailyManual entities={entities} photoOf={photoOf} onCreatePerson={createPerson} />}
    </div>
  );
};

/** La Daily de la base activa; arriba de Hoy va en versión corta. */
export const DailyView: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const { space, userId, email } = useSpace();
  const labs = email === LABS_EMAIL;
  const docKey = labs ? 'daily' : `organiza-daily-${space}`;
  const keys = useMemo(() => (labs ? [docKey, HOW_KEY] : [docKey]), [labs, docKey]);
  if (!userId) return null;
  return (
    <DocStoreProvider scope={userId} keys={keys}>
      <Board docKey={docKey} labs={labs} compact={compact} />
    </DocStoreProvider>
  );
};
