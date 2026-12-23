// La Daily entre varios a la vez: usa el guardado real (saveDoc.ts) contra una base simulada.
// Correr: node --experimental-strip-types --import ./scripts/ts-ext.mjs scripts/test-daily-guardar.mts
import assert from 'node:assert/strict';

type Json = Record<string, unknown>;
let row: { data: Json; updated_at: string } | null = null;
let offline = false;
let clock = 0;
const stamp = () => `2026-12-23T17:00:00.${String(++clock).padStart(6, '0')}+00:00`;
let writes = 0;
let clashes = 0;
/** Lo que hace otro (un agente, otra persona) justo entre la lectura y la escritura. */
let inBetween: (() => void) | null = null;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = init?.method ?? 'GET';
  await new Promise((r) => setTimeout(r, Math.random() * 3));
  if (offline) throw new TypeError('sin internet');
  assert.equal(url.pathname, '/rest/v1/table_views');
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (method === 'GET') {
    assert.equal(url.searchParams.get('table_key'), 'eq.daily');
    const got = structuredClone(row);
    inBetween?.();
    inBetween = null;
    return reply(got ? [got] : []);
  }
  const body = JSON.parse(String(init!.body)) as { data: Json };
  if (method === 'POST') {
    if (row) return reply({ code: '23505', message: 'duplicada' }, 409);
    row = { data: body.data, updated_at: stamp() };
    return reply([{ table_key: 'daily' }], 201);
  }
  assert.equal(method, 'PATCH');
  if (url.searchParams.get('updated_at') !== `eq.${row?.updated_at}`) return clashes++, reply([]);
  writes++;
  row = { data: body.data, updated_at: stamp() };
  return reply([{ table_key: 'daily' }]);
}) as typeof fetch;

const { saveDoc } = await import('../components/daily/saveDoc.ts');
const { forgetUnsaved } = await import('../utils/sinPisar.ts');
type Task = { id: string; title?: string; status?: string; description?: string; by?: string | null };
type Daily = { tasks: Task[]; people?: string[] };
const save = (b: Daily | Json, a: Daily | Json) => saveDoc('labs', 'daily', b as Json, a as Json) as Promise<unknown> as Promise<Daily>;
const now = () => row!.data as unknown as Daily;
const agent = (fn: (d: Daily) => void) => { const d = structuredClone(now()); fn(d); row = { data: d as unknown as Json, updated_at: stamp() }; };
const edit = (d: Daily, id: string, p: Partial<Task>): Daily => ({ ...d, tasks: d.tasks.map((t) => (t.id === id ? { ...t, ...p } : t)) });

// Cuenta nueva: se crea completa.
const start: Daily = { tasks: [{ id: 'a', title: 'A', status: 'sin_empezar', description: '' }, { id: 'b', title: 'B', status: 'sin_empezar', description: '' }, { id: 'c', title: 'C' }], people: ['Emanuel'] };
await save({}, start);
assert.deepEqual(now(), start);

// Página abierta desde hace rato: mientras tanto un agente terminó «a», agregó «d» y archivó «c».
agent((d) => { d.tasks[0].status = 'en_revision'; d.tasks[0].description = 'Hecha'; d.tasks[0].by = 'Claude'; d.tasks = d.tasks.filter((t) => t.id !== 'c'); d.tasks.push({ id: 'd', title: 'D' }); });
const seen = await save(start, edit(start, 'b', { status: 'en_curso' }));
assert.deepEqual(now().tasks, [{ id: 'a', title: 'A', status: 'en_revision', description: 'Hecha', by: 'Claude' }, { id: 'b', title: 'B', status: 'en_curso', description: '' }, { id: 'd', title: 'D' }]);
assert.deepEqual(seen, now()); // la pantalla recibe también lo del agente
// La misma tarea, campos distintos: quedan los dos.
const s1 = structuredClone(now());
agent((d) => { d.tasks[1].description = 'Nota del agente'; });
await save(s1, edit(s1, 'b', { title: 'B2' }));
assert.deepEqual(now().tasks[1], { id: 'b', title: 'B2', status: 'en_curso', description: 'Nota del agente' });
// Un agente guarda justo entre la lectura y la escritura: se lee de nuevo y quedan los dos.
const s2 = structuredClone(now());
inBetween = () => agent((d) => { d.tasks.push({ id: 'e', title: 'E' }); });
await save(s2, edit(s2, 'a', { status: 'listo', by: null }));
assert.equal(clashes, 1);
assert.deepEqual([now().tasks.length, now().tasks[0].status, now().tasks[3].id], [4, 'listo', 'e']);
// Borrar una tarea la borra, aunque otro haya cambiado otra.
const s3 = structuredClone(now());
agent((d) => { d.tasks[0].description = 'x'; });
await save(s3, { ...s3, tasks: s3.tasks.filter((t) => t.id !== 'e') });
assert.deepEqual(now().tasks.map((t) => t.id), ['a', 'b', 'd']);
// Cambios seguidos en la misma pantalla, sin esperar: manda el último.
const s4 = structuredClone(now());
const x1 = edit(s4, 'd', { title: 'D1' });
const x2 = edit(x1, 'd', { title: 'D2' });
await Promise.all([save(s4, x1), save(x1, x2)]);
assert.equal(now().tasks[2].title, 'D2');
// Sin internet: falla y avisa; al volver se reintenta con el mismo documento y no pisa lo del agente.
const s5 = structuredClone(now());
const y1 = edit(s5, 'a', { title: 'Sin señal' });
offline = true;
await assert.rejects(save(s5, y1));
offline = false;
agent((d) => { d.tasks[1].status = 'listo'; });
await save(y1, y1);
assert.deepEqual([now().tasks[0].title, now().tasks[1].status], ['Sin señal', 'listo']);
// Se cortó y la persona volvió a entrar (leyó de nuevo): lo pendiente ya no se arrastra.
const s6 = structuredClone(now());
offline = true;
await assert.rejects(save(s6, edit(s6, 'a', { title: 'Perdido' })));
offline = false;
agent((d) => { d.tasks[1].status = 'esperando'; });
forgetUnsaved('labs:daily');
const s7 = structuredClone(now());
agent((d) => { d.tasks[1].status = 'en_curso'; });
await save(s7, edit(s7, 'd', { title: 'D3' }));
assert.deepEqual(now().tasks.map((t) => t.title ?? t.status), ['Sin señal', 'B2', 'D3']);
assert.equal(now().tasks[1].status, 'en_curso');
// Cuatro pantallas y un agente a la vez, al azar: no se pierde ninguna tarea nueva.
const s8 = structuredClone(now());
await Promise.all(Array.from({ length: 12 }, async (_, i) => {
  await new Promise((r) => setTimeout(r, Math.random() * 60));
  if (i % 3 === 0) agent((d) => { d.tasks.push({ id: `n${i}` }); });
  else await save(s8, { ...s8, tasks: [...s8.tasks, { id: `n${i}` }] });
}));
assert.equal(now().tasks.filter((t) => t.id.startsWith('n')).length, 12);
console.log(`✅ Daily entre varios: ${writes} guardados, ${clashes} choques resueltos`);
process.exit(0);
