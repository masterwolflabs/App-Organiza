// El «antes y después» sigue a su evento. Correr: TZ=America/Santiago node scripts/run-ts.cjs scripts/test-antes-y-despues.mts
import assert from 'node:assert/strict';
import { memoryDb } from '../components/organiza/db.tsx';
import { DEFAULT_PREP, followEvent, prepBlocks, savePrep } from '../components/calendar/eventPrep.ts';

type Plan = { day: string; space: string; extras: { id: string; time: string }[] };
const at = (d: string) => new Date(d);
const ev = { id: 'e1', title: 'Cena', starts_at: at('2027-01-10T21:00').toISOString(), ends_at: at('2027-01-10T22:00').toISOString() };
const prep = { ...DEFAULT_PREP, ducha: 10, arreglarse: 30, trayecto: 20 };
const make = async () => {
  const db = memoryDb({ organiza_day_plans: [{ space: 'persona', day: '2027-01-10', schedule_id: null, moves: {}, extras: [{ id: 'x:mio', time: '08:00' }] }] });
  await savePrep(db, 'persona', 'e1', prepBlocks('e1', 'Cena', at(ev.starts_at), at(ev.ends_at), prep), []);
  const see = async () => Object.fromEntries((await db.select<Plan>('organiza_day_plans')).map((p) => [p.day, p.extras.map((x) => `${x.id} ${x.time}`)]));
  return { db, see };
};
const mine = 'x:mio 08:00';
const blocks = (a: string, b: string, c: string, d: string) => [`e1:ducha ${a}`, `e1:arreglarse ${b}`, `e1:ida ${c}`, `e1:vuelta ${d}`];

let t = await make();
assert.deepEqual(await t.see(), { '2027-01-10': [mine, ...blocks('19:50', '20:00', '20:30', '22:00')] });
await followEvent(t.db, 'persona', ev, { start: at('2027-01-12T13:00'), end: at('2027-01-12T14:30') });
assert.deepEqual(await t.see(), { '2027-01-10': [mine], '2027-01-12': blocks('11:50', '12:00', '12:30', '14:30') }, 'arrastrar: cambian de día y hora');

t = await make();
await followEvent(t.db, 'persona', ev, null);
assert.deepEqual(await t.see(), { '2027-01-10': [mine] }, 'borrar: se van, y lo tuyo queda');

t = await make();
await followEvent(t.db, 'persona', { ...ev, id: 'otro' }, null);
assert.equal((await t.see())['2027-01-10'].length, 5, 'un evento sin bloques no toca nada');
console.log('✓ antes y después');
