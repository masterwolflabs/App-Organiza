import type { Db } from '@/components/organiza/db';
import { BYDAY_OF, daysOf, weekdayOf, type Item, type Label, type Schedule } from '@/components/organiza/model';

/**
 * Los eventos semanales del Calendario que salen del horario publicado (`source = 'horario'`).
 * Antes se borraban todos y se creaban de nuevo: con un corte a la mitad quedaban repetidos o ninguno, y lo que
 * se había movido o quitado «solo este día» se perdía. Ahora se compara y se toca solo lo que cambió.
 */
export type HorarioEvent = {
  id: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string;
  time_zone: string;
  rrule: string | null;
  color: string | null;
  kind: string;
  source_ref: string | null;
  exdates?: string[] | null;
};
type Wanted = Omit<HorarioEvent, 'id' | 'exdates' | 'source_ref'> & { source_ref: string };
type Data = { schedules: Schedule[]; items: Item[]; labels: Label[] };
type Where = { userId: string; space: string };

/** La próxima fecha de ese día de la semana a esa hora (hoy cuenta). */
export function nextOccurrence(weekday: number, time: string, from = new Date()) {
  const [h, m] = time.split(':').map(Number);
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate(), h || 0, m || 0);
  d.setDate(d.getDate() + ((weekday - weekdayOf(d) + 7) % 7));
  return d;
}

const liveItems = ({ schedules, items }: Pick<Data, 'schedules' | 'items'>) =>
  schedules.filter((s) => s.status === 'publicado').flatMap((s) => items.filter((i) => i.schedule_id === s.id && daysOf(s).includes(i.weekday)));

const wantedOf = (data: Data, space: string): Wanted[] =>
  liveItems(data).map((i) => {
    const start = nextOccurrence(i.weekday, i.time);
    return {
      kind: space === 'empresa' ? 'trabajo' : 'personal',
      title: `${i.icon ? `${i.icon} ` : ''}${i.title}`,
      description: i.description || null,
      starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + i.minutes * 60000).toISOString(),
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      rrule: `FREQ=WEEKLY;BYDAY=${BYDAY_OF[i.weekday]}`,
      color: data.labels.find((l) => l.id === i.label_id)?.color ?? null,
      source_ref: i.id,
    };
  });

/** Día, hora y duración: la serie que partió hace tres semanas es la misma que partiría hoy. */
const slot = (e: Pick<HorarioEvent, 'starts_at' | 'ends_at'>) => {
  const [a, b] = [new Date(e.starts_at), new Date(e.ends_at)];
  return [weekdayOf(a), a.getHours(), a.getMinutes(), b.getTime() - a.getTime()].join();
};
const SAME = ['kind', 'title', 'description', 'time_zone', 'rrule', 'color'] as const;

/** Qué falta para que el Calendario quede igual al horario. */
export function planSync(have: HorarioEvent[], wanted: Wanted[]) {
  const series = new Map<string, HorarioEvent[]>();
  const refs = new Set(wanted.map((w) => w.source_ref));
  const remove: string[] = [];
  for (const e of have) {
    if (!e.source_ref || !refs.has(e.source_ref)) remove.push(e.id);
    // Sin repetición = lo que se movió «solo este día»: se queda mientras su tarea exista.
    else if (e.rrule) series.set(e.source_ref, [...(series.get(e.source_ref) ?? []), e]);
  }
  const insert: Wanted[] = [];
  const update: { id: string; patch: Partial<HorarioEvent> }[] = [];
  for (const w of wanted) {
    const [keep, ...extra] = [...(series.get(w.source_ref) ?? [])].sort((a, b) => a.id.localeCompare(b.id));
    if (!keep) {
      insert.push(w);
      continue;
    }
    remove.push(...extra.map((e) => e.id));
    const patch: Partial<HorarioEvent> = Object.fromEntries(SAME.filter((k) => (keep[k] ?? null) !== w[k]).map((k) => [k, w[k]]));
    if (slot(keep) !== slot(w)) Object.assign(patch, { starts_at: w.starts_at, ends_at: w.ends_at });
    // Los días saltados de una copia repetida pasan a la que queda.
    const skipped = [...new Set([keep, ...extra].flatMap((e) => e.exdates ?? []))];
    if (skipped.length > (keep.exdates ?? []).length) patch.exdates = skipped;
    if (Object.keys(patch).length) update.push({ id: keep.id, patch });
  }
  return { insert, update, remove };
}

const read = (db: Db, { userId, space }: Where) => db.select<HorarioEvent>('calendar_events', { source: 'horario', space, owner_id: userId });

/**
 * ¿El Calendario quedó mal pasado? Repetido, con tareas que ya no están, o vacío. Si falta solo alguna no se repone
 * al abrir: puede ser que la persona la borró del Calendario.
 */
export async function isDrifted(db: Db, data: Data, where: Where) {
  const wanted = wantedOf(data, where.space);
  const { insert, remove } = planSync(await read(db, where), wanted);
  return remove.length > 0 || (wanted.length > 0 && insert.length === wanted.length);
}

/** De a pocos a la vez: ni uno por uno (lento) ni cien juntos. */
async function each<T>(list: T[], job: (x: T) => Promise<boolean>) {
  let ok = true;
  for (let n = 0; n < list.length && ok; n += 10) ok = (await Promise.all(list.slice(n, n + 10).map(job))).every(Boolean);
  return ok;
}

/** Deja el Calendario igual al horario. `false` si algo no se guardó: se puede repetir sin duplicar nada. */
export async function syncHorario(db: Db, data: Data, where: Where): Promise<boolean> {
  const { insert, update, remove } = planSync(await read(db, where), wantedOf(data, where.space));
  if (!(await each(update, (u) => db.update('calendar_events', { id: u.id }, u.patch)))) return false;
  if (insert.length) {
    const made = await db.insert('calendar_events', insert.map((w) => ({ ...w, owner_scope: where.userId, app: 'organiza', all_day: false, source: 'horario', space: where.space })));
    if (!made.length) return false;
  }
  return each(remove, (id) => db.remove('calendar_events', { id }));
}
