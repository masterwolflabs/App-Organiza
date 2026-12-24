// Pruebas del calendario: lo que cruza la medianoche, días saltados y mover una serie de día.
// Correr: TZ=America/Santiago node --experimental-strip-types --import ./scripts/ts-ext.mjs scripts/test-calendario.mts
import { daySegments, expand, layoutDay, shiftDays, shiftRrule, type CalEvent } from '../components/calendar/model.ts';
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '✅' : '❌', name, ok ? '' : `→ got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); if (!ok) process.exitCode = 1; };
const ev = (start: Date, end: Date, extra = {}) => ({ id: 'e', status: 'confirmado', starts_at: start.toISOString(), ends_at: end.toISOString(), rrule: null, ...extra }) as unknown as CalEvent;
const d = (day: number, h = 0, m = 0) => new Date(2026, 11, day, h, m);
const hm = (x: Date) => `${x.getDate()} ${x.getHours()}:${x.getMinutes()}`;
const seg = (e: CalEvent, day: number) => layoutDay(daySegments(expand([e], d(day - 1), d(day + 2)), d(day))).map((s) => [hm(s.start), hm(s.end), hm(s.whole.start), hm(s.whole.end)]);

const sleep = ev(d(21, 23), d(22, 7), { rrule: 'FREQ=DAILY' });
eq('dormir: mañana y noche del mismo día', seg(sleep, 23), [['23 0:0', '23 7:0', '22 23:0', '23 7:0'], ['23 23:0', '24 0:0', '23 23:0', '24 7:0']]);
eq('termina justo a medianoche: no pasa al otro día', seg(ev(d(21, 22), d(22)), 22), []);
eq('evento normal queda igual', seg(ev(d(21, 9), d(21, 10)), 21), [['21 9:0', '21 10:0', '21 9:0', '21 10:0']]);
eq('se cruza con algo temprano: dos columnas', layoutDay(daySegments(expand([ev(d(21, 23), d(22, 7)), ev(d(22, 6), d(22, 8), { id: 'x' })], d(20), d(24)), d(22))).map((s) => [s.col, s.cols]), [[0, 2], [1, 2]]);
const mwf = ev(d(21, 9), d(21, 10), { rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR', exdates: ['2026-12-23'] });
eq('lun, mié y vie, saltando el miércoles 23', expand([mwf], d(21), d(28)).map((o) => o.start.getDate()), [21, 25]);
eq('martes → miércoles', shiftRrule('FREQ=WEEKLY;BYDAY=TU', 1), 'FREQ=WEEKLY;BYDAY=WE');
eq('lunes → domingo anterior', shiftRrule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5', -1), 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,TU;COUNT=5');
eq('cambiar solo la hora no toca la regla', shiftRrule('FREQ=WEEKLY;BYDAY=MO,WE', 0), 'FREQ=WEEKLY;BYDAY=MO,WE');
eq('diario y mensual quedan igual', [shiftRrule('FREQ=DAILY', 2), shiftRrule('FREQ=MONTHLY', 2), shiftRrule(null, 1)], ['FREQ=DAILY', 'FREQ=MONTHLY', null]);
eq('los días saltados se corren con la serie, también a fin de año', shiftDays(['2026-12-31'], 1), ['2027-01-01']);
