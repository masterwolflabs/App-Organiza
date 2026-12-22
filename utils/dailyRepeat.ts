/**
 * 🔁 Tareas que se repiten en la Daily (Emanuel, 2026-12-22): una sola tarea, sin copias.
 * Al completarla queda en Completo; cuando llega su próxima fecha vuelve sola a «Sin empezar».
 * Se calcula al LEER (pantalla, conector, scripts/daily.py), no con un cron. Si pasan semanas sin
 * hacerla no se acumulan: la entrega avanza a la última que tocaba.
 * El mismo archivo vive en App-Organiza y App-Master-Cloud; scripts/daily.py (Finanzas) hace lo mismo.
 */
export type Repeat = 'dia' | 'semana' | 'quincena' | 'mes';
export const REPEAT_INFO: Record<Repeat, string> = { dia: 'Todos los días', semana: 'Cada semana', quincena: 'Cada 2 semanas', mes: 'Cada mes' };
export const isRepeat = (v: unknown): v is Repeat => typeof v === 'string' && Object.prototype.hasOwnProperty.call(REPEAT_INFO, v);

const DAY = 86400000;
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (n: number) => new Date(n).toISOString().slice(0, 10);
const valid = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(ms(s));

/** La fecha que toca `k` meses después, el día `day` (o el último del mes si no existe: 31 → 28). */
function monthAfter(due: string, k: number, day: number) {
  const [y, m] = due.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate();
  return iso(Date.UTC(y, m - 1 + k, Math.min(day, last)));
}
/** El día del mes que manda: un 31 que cayó en 28 sigue siendo un 31. */
function monthDay(due: string, saved?: number | null) {
  const d = Number(due.slice(8, 10));
  return saved && saved > d && monthAfter(due, 0, saved) === due ? saved : d;
}
/** Próxima fecha después de `due`. */
export function nextDue(due: string, repeat: Repeat, day?: number | null): string {
  if (repeat === 'mes') return monthAfter(due, 1, monthDay(due, day));
  return iso(ms(due) + (repeat === 'dia' ? 1 : repeat === 'semana' ? 7 : 14) * DAY);
}
/** La última fecha que ya tocaba hasta hoy (la misma `due` si todavía no llega otra). */
export function currentDue(due: string, repeat: Repeat, today: string, day?: number | null): string {
  if (due >= today) return due;
  if (repeat !== 'mes') {
    const step = (repeat === 'dia' ? 1 : repeat === 'semana' ? 7 : 14) * DAY;
    return iso(ms(due) + Math.floor((ms(today) - ms(due)) / step) * step);
  }
  const keep = monthDay(due, day);
  let k = (Number(today.slice(0, 4)) - Number(due.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(due.slice(5, 7));
  if (monthAfter(due, k, keep) > today) k--;
  return monthAfter(due, k, keep);
}

type Rep = { status?: string; due?: string | null; start?: string | null; repeat?: unknown; repeatDay?: number | null; archived?: boolean; byAt?: string | null };
const DONE = ['listo', 'en_revision', 'por_aprobar'];
/** Pone la tarea en la fecha que toca hoy; si estaba terminada de la vez anterior, la reabre. `dayOf`: el día local de una hora ISO. */
export function rollRepeat<T extends Rep>(t: T, today: string, dayOf: (at: string) => string): T {
  if (!isRepeat(t.repeat) || t.archived || !valid(t.due)) return t;
  const due = currentDue(t.due, t.repeat, today, t.repeatDay);
  if (due === t.due) return t;
  // Alguien la terminó desde otra cuenta ya en esta vuelta (ese camino no mueve la fecha): se respeta.
  const doneNow = !!t.byAt && dayOf(t.byAt) >= due;
  return {
    ...t,
    due,
    ...(valid(t.start) ? { start: iso(ms(t.start) + ms(due) - ms(t.due)) } : {}),
    ...(t.repeat === 'mes' ? { repeatDay: monthDay(t.due, t.repeatDay) } : {}),
    ...(DONE.includes(t.status ?? '') && !doneNow ? { status: 'sin_empezar' } : {}),
  };
}
