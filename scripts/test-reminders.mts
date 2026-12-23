// Pruebas de los recordatorios que manda el servidor (hora de Chile, semana y cambio de hora).
// Correr: TZ=UTC node --experimental-strip-types --import ./scripts/ts-ext.mjs scripts/test-reminders.mts
import { beforeText, dueReminders } from '../components/calendar/reminders.ts';
import type { CalEvent } from '../components/calendar/model.ts';
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '✅' : '❌', name, ok ? '' : `→ got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); if (!ok) process.exitCode = 1; };
const ev = (starts: string, rrule: string | null, reminders: number[], extra = {}) => ({ id: 'e', status: 'confirmado', time_zone: 'America/Santiago', starts_at: starts, ends_at: new Date(+new Date(starts) + 3_600_000).toISOString(), rrule, reminders, ...extra }) as unknown as CalEvent;
const due = (e: CalEvent, at: string) => dueReminders([e], new Date(at)).length;

// Chile: verano UTC-3 (diciembre), invierno UTC-4 (julio).
const once = ev('2026-12-23T15:00:00Z', null, [10, 1440]);
eq('una vez: 10 min antes', due(once, '2026-12-23T14:50:00Z'), 1);
eq('una vez: 1 día antes', due(once, '2026-12-22T15:00:00Z'), 1);
eq('una vez: un minuto después, nada', due(once, '2026-12-23T14:51:00Z'), 0);

const noon = ev('2026-12-22T15:00:00Z', 'FREQ=DAILY', [10]);
eq('diario 12:00 en verano → 11:50', due(noon, '2026-12-30T14:50:00Z'), 1);
eq('diario 12:00 en invierno → 11:50', due(noon, '2027-07-01T15:50:00Z'), 1);
eq('diario en invierno: no una hora antes', due(noon, '2027-07-01T14:50:00Z'), 0);
eq('antes de que empiece la serie, nada', due(noon, '2026-12-20T14:50:00Z'), 0);

// Lunes 21-12-2026 a las 22:00 de Chile = martes 01:00 UTC.
const night = ev('2026-12-22T01:00:00Z', 'FREQ=WEEKLY;BYDAY=MO', [0, 30]);
eq('lunes 22:00 → suena el lunes', due(night, '2026-12-29T01:00:00Z'), 1);
eq('lunes 22:00 → no el domingo', due(night, '2026-12-28T01:00:00Z'), 0);
eq('lunes 21:30 → 30 min antes', due(night, '2026-12-29T00:30:00Z'), 1);
eq('día sacado de la serie', due(ev('2026-12-22T01:00:00Z', 'FREQ=WEEKLY;BYDAY=MO', [0], { exdates: ['2026-12-28'] }), '2026-12-29T01:00:00Z'), 0);
eq('cancelado', due(ev('2026-12-23T15:00:00Z', null, [10], { status: 'cancelado' }), '2026-12-23T14:50:00Z'), 0);
eq('misma clave en cada vuelta (no se repite)', dueReminders([noon], new Date('2026-12-30T14:50:00Z'))[0].key, dueReminders([noon], new Date('2026-12-30T14:50:00Z'))[0].key);

eq('textos', [0, 1, 10, 60, 90, 120, 1440, 2880].map(beforeText), ['Empieza ahora', 'En 1 minuto', 'En 10 minutos', 'En 1 hora', 'En 90 minutos', 'En 2 horas', 'En 1 día', 'En 2 días']);
