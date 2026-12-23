import { expand, type CalEvent } from '@/components/calendar/model';

/**
 * Recordatorios que tocan en un minuto. El servidor vive en hora universal: si repitiera los eventos con esa
 * hora, «cada lunes a las 22:00» saldría el domingo y, al cambiar la hora de Chile, todo sonaría una hora
 * corrido. Por eso cada evento se repite con la hora del reloj de su propia zona.
 */
export type Due = { ev: CalEvent; key: string; before: number };

/** La hora que muestra el reloj de esa zona, puesta en un Date sin zona. */
export function wallClock(at: Date, zone: string): Date {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return new Date(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'));
}

export function dueReminders(events: CalEvent[], minute: Date): Due[] {
  return events.flatMap((ev) => {
    const zone = ev.time_zone || 'America/Santiago';
    const local = { ...ev, starts_at: wallClock(new Date(ev.starts_at), zone).toISOString(), ends_at: wallClock(new Date(ev.ends_at), zone).toISOString() };
    return (ev.reminders ?? []).flatMap((before) => {
      const start = wallClock(new Date(minute.getTime() + before * 60_000), zone);
      return expand([local], start, new Date(start.getTime() + 60_000))
        .filter((o) => o.start.getTime() === start.getTime())
        .map((o) => ({ ev, key: o.key, before }));
    });
  });
}

const count = (n: number, one: string) => `En ${n} ${one}${n === 1 ? '' : 's'}`;
/** «En 10 minutos», «En 1 hora», «En 2 días». Si no es exacto (90 min), en minutos. */
export const beforeText = (min: number) =>
  min <= 0 ? 'Empieza ahora' : min % 1440 === 0 ? count(min / 1440, 'día') : min % 60 === 0 ? count(min / 60, 'hora') : count(min, 'minuto');
