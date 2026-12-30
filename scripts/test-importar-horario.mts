// Importar un horario: cada cosa en su día y ningún horario vacío a medias.
// Correr: node scripts/run-ts.cjs scripts/test-importar-horario.mts
import assert from 'node:assert/strict';
import { memoryDb, type Db } from '../components/organiza/db.tsx';
import { insertSchedule } from '../components/organiza/nuevoHorario.ts';
import { columnOf, rowText, sheetNames } from '../utils/importFile.ts';

assert.deepEqual(['A1', 'C5', 'Z9', 'AA10', 'AZ1', null].map(columnOf), [0, 2, 25, 26, 51, -1]);
// Lunes vacío: lo del martes se queda en el martes.
assert.equal(rowText([{ ref: 'A2', text: '07:00' }, { ref: 'C2', text: 'Gimnasio' }]), '07:00\t\tGimnasio');
assert.equal(rowText([{ ref: 'A2', text: '07:00' }, { ref: 'B2', text: '' }, { ref: 'D2', text: 'Correr' }, { ref: 'H2', text: '' }]), '07:00\t\t\tCorrer');
assert.equal(rowText([{ ref: null, text: 'a' }, { ref: null, text: '' }, { ref: null, text: 'b' }]), 'a\t\tb'); // sin referencias, como antes
assert.deepEqual(sheetNames(['xl/worksheets/sheet10.xml', 'xl/worksheets/sheet2.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']), ['sheet1', 'sheet2', 'sheet10'].map((n) => `xl/worksheets/${n}.xml`));

const items = (id: string) => [{ schedule_id: id, title: 'Gimnasio' }];
const mem = memoryDb({ organiza_schedules: [{ id: 'otro', name: 'El de siempre' }] });
const cut: Db = { ...mem, insert: async <T,>(t: string, r: never) => (t === 'organiza_items' ? [] : mem.insert<T>(t, r)) };
assert.equal(await insertSchedule(cut, { name: 'Nuevo' }, items), null);
assert.deepEqual((await mem.select<{ id: string }>('organiza_schedules')).map((s) => s.id), ['otro']); // solo se quita el recién creado
assert.ok(await insertSchedule(mem, { name: 'Nuevo' }, items));
assert.equal((await mem.select('organiza_items')).length, 1);
assert.ok(await insertSchedule(cut, { name: 'En blanco' }, () => [])); // sin tareas no hay nada que falle
let fails = 2;
const out: Db = { ...cut, remove: async (t, m) => (fails-- > 0 ? false : mem.remove(t, m)) };
const count = async () => (await mem.select('organiza_schedules')).length;
const before = await count();
assert.equal(await insertSchedule(out, { name: 'Corte largo' }, items, [5, 5, 5]), null);
await new Promise((r) => setTimeout(r, 60));
assert.equal(await count(), before); // al volver internet, el vacío se quita
console.log('✓ importar horario');
