import { iso, refOf, toMinutes, type Item } from '@/components/organiza/model';

/**
 * El día termina cuando te acuestas (Emanuel, 2026-12-14). En Mi horario, el Devocional 01:00 de la columna
 * Lunes es el del lunes en la noche: en el reloj ya es martes. `nightEnd` es hasta qué minuto dura esa
 * madrugada y sale de «Comenzar desde». 0 = el día parte a las 00:00, como el reloj (así nada cambia).
 * Lo usan el servidor (avisos al teléfono) y la app; aquí no hay nada del navegador.
 */

/** Tope: algo a las 07:00 es de esa mañana aunque el día «parta» a las 09:00 (si no, sonaría un día tarde). */
export const NIGHT_MAX = 6 * 60;
const DAY = 1440;

/** `dayStart`: 'h:HH:MM' (una hora) o 'a:<acción>' (la vez más temprana que toca esa acción en la semana). null = esa acción no está aquí. */
export function nightEndOf(dayStart: string, items: Pick<Item, 'title' | 'time'>[]): number | null {
  if (!dayStart.startsWith('a:')) return Math.min(NIGHT_MAX, toMinutes(dayStart.slice(2) || '00:00'));
  const times = items.filter((i) => refOf(i.title) === dayStart.slice(2)).map((i) => toMinutes(i.time));
  return times.length ? Math.min(NIGHT_MAX, ...times) : null;
}

const shift = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, d.getHours(), d.getMinutes(), d.getSeconds());
export const clockMin = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** El día que todavía no termina: el martes a la 01:00 sigue siendo lunes. */
export const logicalDay = (now: Date, nightEnd: number) => (clockMin(now) < nightEnd ? shift(now, -1) : now);

/** Minuto dentro de su día: la madrugada va después de las 24:00 (01:00 → 1500). */
export const dayMin = (minute: number, nightEnd: number) => (minute < nightEnd ? minute + DAY : minute);

/** Lo que ocurre en esa fecha del reloj: lo del día, más la madrugada de la columna anterior. */
export function occurrencesOn<T extends Pick<Item, 'time'>>(date: Date, nightEnd: number, itemsOn: (d: Date) => T[]): { item: T; day: string }[] {
  const before = shift(date, -1);
  const own = itemsOn(date).filter((i) => toMinutes(i.time) >= nightEnd).map((item) => ({ item, day: iso(date) }));
  const night = nightEnd > 0 ? itemsOn(before).filter((i) => toMinutes(i.time) < nightEnd).map((item) => ({ item, day: iso(before) })) : [];
  return [...night, ...own];
}

/** Lo que debe avisar en este minuto (con su aviso antes, aunque cruce la medianoche). */
export function dueAt<T extends Pick<Item, 'time' | 'alarm_before'>>(now: Date, nightEnd: number, itemsOn: (d: Date) => T[]): { item: T; day: string }[] {
  const min = clockMin(now);
  return [0, 1].flatMap((d) => occurrencesOn(shift(now, d), nightEnd, itemsOn).filter(({ item }) => toMinutes(item.time) + d * DAY - item.alarm_before === min));
}

/** Día de la semana (0 = lunes) y minuto del reloj en que suena un aviso que se repite cada semana. */
export function weeklyAt(i: Pick<Item, 'weekday' | 'time' | 'alarm_before'>, nightEnd: number) {
  const total = dayMin(toMinutes(i.time), nightEnd) - i.alarm_before;
  return { weekday: (i.weekday + Math.floor(total / DAY) + 7) % 7, minute: ((total % DAY) + DAY) % DAY };
}

/** Para el servidor, que trabaja en la zona de cada persona: `target` es la hora local a la que empieza lo que se avisa. */
export type LocalTime = { weekday: number; day: string; time: string };
/** A qué columna y a qué fecha del horario pertenece esa hora local, si la acción es de la madrugada o no. */
export function columnOf(target: LocalTime, nightEnd: number): { weekday: number; day: string } {
  if (toMinutes(target.time) >= nightEnd) return { weekday: target.weekday, day: target.day };
  const [y, m, d] = target.day.split('-').map(Number);
  return { weekday: (target.weekday + 6) % 7, day: new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10) };
}
