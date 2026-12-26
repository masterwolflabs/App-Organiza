// Pasar el horario al Calendario: sin repetidos, sin quedar vacío con un corte y sin perder «solo este día».
// Correr: TZ=America/Santiago node scripts/run-ts.cjs scripts/test-horario-calendario.mts
import assert from 'node:assert/strict';
import { memoryDb, type Db, type Row } from '../components/organiza/db.tsx';
import { isDrifted, nextOccurrence, syncHorario } from '../components/organiza/horarioEventos.ts';

const where = { userId: 'u1', space: 'persona' };
const sch = (p = {}) => ({ id: 's', status: 'publicado', days: [0, 1, 2, 3, 4, 5, 6], ...p });
const item = (id: string, weekday: number, time = '09:00', p = {}) => ({ id, schedule_id: 's', weekday, time, minutes: 30, title: `Tarea ${id}`, icon: '🔥', description: '', label_id: null, ...p });
const data = (items: object[], p = {}) => ({ schedules: [sch(p)], items, labels: [{ id: 'l', color: '#f00' }] }) as unknown as Parameters<typeof syncHorario>[1];
const other = { id: 'otro', source: 'manual', space: 'persona', owner_id: 'u1', title: 'Dentista', source_ref: null, rrule: null };
/** Como la base real: pone el dueño y los días saltados. `cut` = falla desde esa escritura en adelante. */
function base(seed: Row[] = []) {
  const mem = memoryDb({ calendar_events: [{ ...other }, ...seed] });
  const state = { cut: Infinity, writes: 0 };
  const go = () => ++state.writes <= state.cut;
  const db: Db = {
    ...mem,
    insert: async <T,>(t: string, rows: Row | Row[]) => (go() ? mem.insert<T>(t, (Array.isArray(rows) ? rows : [rows]).map((r) => ({ owner_id: 'u1', exdates: [], ...r }))) : []),
    update: async (t, m, p) => go() && mem.update(t, m, p),
    remove: async (t, m) => go() && mem.remove(t, m),
  };
  const events = async () => (await mem.select<Row & { source_ref: string; id: string; title: string; exdates: string[]; starts_at: string; rrule: string | null }>('calendar_events')).filter((e) => e.source === 'horario');
  return { db, mem, state, events };
}
const refs = async (b: ReturnType<typeof base>) => (await b.events()).map((e) => e.source_ref).sort();
const week = data([item('a', 0), item('b', 1, '18:30', { label_id: 'l' }), item('c', 6, '23:30', { minutes: 480 })]);

// Primera vez: una por tarea. Repetirlo no escribe nada.
const b = base();
assert.equal(await syncHorario(b.db, week, where), true);
assert.deepEqual(await refs(b), ['a', 'b', 'c']);
b.state.writes = 0;
assert.equal(await syncHorario(b.db, week, where), true);
assert.equal(b.state.writes, 0);
assert.equal(await isDrifted(b.db, week, where), false);

// Lo de Emanuel: todo repetido. Se detecta, queda uno de cada uno y lo que no es del horario no se toca.
const twice = base((await b.events()).flatMap((e, n) => [{ ...e, id: `1${n}` }, { ...e, id: `2${n}`, exdates: n ? [] : ['2027-01-04'] }]));
assert.equal(await isDrifted(twice.db, week, where), true);
assert.equal(await syncHorario(twice.db, week, where), true);
assert.deepEqual(await refs(twice), ['a', 'b', 'c']);
assert.deepEqual((await twice.events()).find((e) => e.source_ref === 'a')!.exdates, ['2027-01-04']);
assert.equal((await twice.mem.select('calendar_events', { id: 'otro' })).length, 1);

// Vacío se repara; una sola que la persona borró del Calendario no vuelve al abrir.
assert.equal(await isDrifted(base().db, week, where), true);
assert.equal(await isDrifted(base((await b.events()).slice(1)).db, week, where), false);
assert.equal(await isDrifted(base().db, data([]), where), false);

// Con un corte en cualquier momento nunca queda vacío ni con más repetidos, y el siguiente intento lo termina.
const next = data([item('a', 0, '10:00'), item('b', 1, '18:30', { label_id: 'l' }), item('d', 3)]);
for (let cut = 0; cut < 4; cut++) {
  const c = base((await b.events()).map((e) => ({ ...e })));
  c.state.cut = cut;
  assert.equal(await syncHorario(c.db, next, where), cut >= 3, `corte ${cut}`);
  const now = await refs(c);
  assert.ok(now.includes('a') && now.includes('b') && new Set(now).size === now.length, `corte ${cut}: ${now}`);
  c.state.cut = Infinity;
  assert.equal(await syncHorario(c.db, next, where), true);
  assert.deepEqual(await refs(c), ['a', 'b', 'd']);
  assert.equal(new Date((await c.events()).find((e) => e.source_ref === 'a')!.starts_at).getHours(), 10);
}

// «Solo este día»: el día saltado y el evento movido siguen al cambiar el horario; se van si se borra la tarea.
const own = base((await b.events()).map((e) => ({ ...e, ...(e.source_ref === 'a' ? { exdates: ['2026-12-28'] } : {}) })));
const serie = (await own.events()).find((e) => e.source_ref === 'a')!;
await own.mem.insert('calendar_events', { ...serie, id: 'suelto', rrule: null, series_id: serie.id, exdates: [] });
assert.equal(await isDrifted(own.db, week, where), false);
await syncHorario(own.db, data([item('a', 0, '11:00', { title: 'Nueva' }), item('b', 1)]), where);
const after = await own.events();
const kept = after.find((e) => e.source_ref === 'a' && e.rrule)!;
assert.deepEqual([kept.id, kept.exdates, kept.title, after.some((e) => e.id === 'suelto')], [serie.id, ['2026-12-28'], '🔥 Nueva', true]);
await syncHorario(own.db, data([item('b', 1)]), where);
assert.deepEqual(await refs(own), ['b']);

// Una serie que partió hace semanas es la misma: no se corre a hoy (se perdería lo pasado en el Calendario).
const old = base((await b.events()).map((e) => ({ ...e, starts_at: new Date(+new Date(e.starts_at) - 21 * 864e5).toISOString(), ends_at: new Date(+new Date(String(e.ends_at)) - 21 * 864e5).toISOString() })));
await syncHorario(old.db, week, where);
assert.equal(old.state.writes, 0);

// Días que otro horario tomó, y quitar de publicado: esos eventos se van.
await syncHorario(b.db, data([item('a', 0), item('b', 1)], { days: [1] }), where);
assert.deepEqual(await refs(b), ['b']);
await syncHorario(b.db, data([item('a', 0)], { status: 'borrador' }), where);
assert.deepEqual(await refs(b), []);
assert.equal(nextOccurrence(4, '08:15', new Date(2026, 11, 25, 12)).getDate(), 25);
console.log('✓ horario → calendario');
