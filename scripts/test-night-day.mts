// Pruebas de la madrugada (el día termina cuando te acuestas).
// Correr: node --experimental-strip-types --import ./scripts/ts-ext.mjs scripts/test-night-day.mts
import { columnOf, dueAt, logicalDay, nightEndOf, occurrencesOn, weeklyAt } from '../components/organiza/nightDay.ts';
import { iso, weekdayOf } from '../components/organiza/model.ts';
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '✅' : '❌', name, ok ? '' : `→ got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); if (!ok) process.exitCode = 1; };
type T = { title: string; weekday: number; time: string; alarm_before: number };
const it = (title: string, weekday: number, time: string, alarm_before = 0): T => ({ title, weekday, time, alarm_before });
// Lunes 21-12-2026 y martes 22.
const items = [it('Levantarse', 0, '09:00'), it('Devocional', 0, '01:00'), it('Levantarse', 1, '09:00'), it('Devocional', 1, '01:00', 10), it('Carrera', 1, '07:00'), it('Medianoche', 2, '00:05', 10)];
const on = (d: Date) => items.filter((i) => i.weekday === weekdayOf(d));
const at = (s: string) => new Date(`${s}:00`);
const due = (s: string, n: number) => dueAt(at(s), n, on).map((x) => `${x.item.title}·${x.day}`);

eq('Levantarse 09:00 → tope 06:00', nightEndOf('a:h:levantarse', items), 360);
eq('Comenzar a las 04:00', nightEndOf('h:04:00', items), 240);
eq('Medianoche = como el reloj', nightEndOf('h:00:00', items), 0);
eq('acción que no está', nightEndOf('a:h:ducha', items), null);

eq('martes 01:00 sigue siendo lunes', iso(logicalDay(at('2026-12-22T01:00'), 360)), '2026-12-21');
eq('martes 06:00 ya es martes', iso(logicalDay(at('2026-12-22T06:00'), 360)), '2026-12-22');
eq('1 de enero 01:00 sigue siendo 31', iso(logicalDay(at('2027-01-01T01:00'), 360)), '2026-12-31');

eq('Devocional del lunes suena el martes 01:00', due('2026-12-22T01:00', 360), ['Devocional·2026-12-21']);
eq('y no el lunes 01:00', due('2026-12-21T01:00', 360), []);
eq('sin madrugada, como antes: lunes 01:00', due('2026-12-21T01:00', 0), ['Devocional·2026-12-21']);
eq('el del martes avisa 10 min antes, el miércoles 00:50', due('2026-12-23T00:50', 360), ['Devocional·2026-12-22']);
eq('Carrera 07:00 suena su mismo día', due('2026-12-22T07:00', 360), ['Carrera·2026-12-22']);
eq('aviso que cruza la medianoche (00:05, 10 min antes)', due('2026-12-22T23:55', 0), ['Medianoche·2026-12-23']);
eq('cada fecha: madrugada de ayer + lo de hoy', occurrencesOn(at('2026-12-22T12:00'), 360, on).map((x) => x.item.title), ['Devocional', 'Levantarse', 'Carrera']);

eq('iPhone: lunes 01:00 → martes', weeklyAt(it('x', 0, '01:00'), 360), { weekday: 1, minute: 60 });
eq('iPhone: domingo 01:00 → lunes', weeklyAt(it('x', 6, '01:00'), 360), { weekday: 0, minute: 60 });
eq('iPhone: lunes 00:05 con 10 min antes, sin madrugada → domingo 23:55', weeklyAt(it('x', 0, '00:05', 10), 0), { weekday: 6, minute: 1435 });
eq('iPhone: lunes 00:05 con 10 min antes, con madrugada → lunes 23:55', weeklyAt(it('x', 0, '00:05', 10), 360), { weekday: 0, minute: 1435 });

eq('servidor: martes 01:00 es la columna lunes', columnOf({ weekday: 1, day: '2026-12-22', time: '01:00' }, 360), { weekday: 0, day: '2026-12-21' });
eq('servidor: lunes 1 de marzo 01:00 → domingo 28', columnOf({ weekday: 0, day: '2027-03-01', time: '01:00' }, 360), { weekday: 6, day: '2027-02-28' });
eq('servidor: sin madrugada no cambia', columnOf({ weekday: 1, day: '2026-12-22', time: '01:00' }, 0), { weekday: 1, day: '2026-12-22' });
