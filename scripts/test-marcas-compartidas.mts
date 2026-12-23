// El focus y las pantallas comparten marcas y horario, y el historial largo se lee completo.
// Correr: node --experimental-strip-types --import ./scripts/ts-ext.mjs scripts/test-marcas-compartidas.mts
import assert from 'node:assert/strict';

/* ── Base simulada: entrega máximo 1.000 filas, como la de verdad ── */
let table: Record<string, unknown>[] = [];
let reads = 0;
let failOn = 0;
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  reads++;
  if (reads === failOn) return new Response(JSON.stringify({ message: 'sin permiso', code: '42501' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
  const from = Number(url.searchParams.get('offset') ?? 0);
  const limit = Math.min(1000, Number(url.searchParams.get('limit') ?? 1000));
  const order = (url.searchParams.get('order') ?? '').split(',').filter(Boolean).map((o) => o.split('.')[0]);
  // Sin orden, la base puede devolver las filas como quiera.
  const rows = order.length ? [...table].sort((a, b) => order.map((k) => String(a[k]).localeCompare(String(b[k]))).find(Boolean) ?? 0) : [...table].sort(() => Math.random() - 0.5);
  return new Response(JSON.stringify(rows.slice(from, from + limit)), { headers: { 'Content-Type': 'application/json' } });
}) as typeof fetch;

const { readPages } = await import('../components/organiza/readPages.ts');
const { createShared } = await import('../components/organiza/shared.ts');
const { saveCheck, removeCheck } = await import('../components/organiza/checkSave.ts');
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));

for (const [n, want] of [[0, 1], [55, 1], [999, 1], [1000, 3], [2500, 4]] as const) {
  table = Array.from({ length: n }, (_, i) => ({ id: `id-${i}` }));
  reads = 0;
  const { data } = await readPages('organiza_checks', { space: 'persona' });
  assert.equal(new Set(data!.map((r) => r.id)).size, n);
  assert.equal(data!.length, n);
  assert.equal(reads, want, `${n} filas`);
}
table = Array.from({ length: 1500 }, (_, i) => ({ space: 'persona', day: `d${i}` })); // sin columna id
assert.equal(new Set((await readPages('organiza_days', {})).data!.map((r) => r.day)).size, 1500);
reads = 0;
failOn = 3;
assert.ok((await readPages('organiza_days', {})).error, 'una página que falla no entrega la mitad como si fuera todo');

/* ── Una copia para todas las pantallas ── */
{
  let db = ['a'];
  let count = 0;
  const s = createShared({ list: [] as string[] }, async () => {
    count++;
    const got = [...db];
    await wait(5);
    return { list: got };
  });
  let seen = 0;
  s.subscribe(() => seen++);
  assert.equal(s.get().ready, false);
  await Promise.all([s.load(), s.load(), s.load(), s.load(), s.load()]);
  assert.equal(count, 1, 'cinco pantallas que abren juntas leen una vez');
  assert.deepEqual(s.get(), { list: ['a'], ready: true });

  const before = s.get().list;
  seen = 0;
  await s.load();
  assert.equal(s.get().list, before);
  assert.equal(seen, 0, 'releer lo mismo no redibuja');

  // Una pantalla se abre mientras otra guarda: la lectura no trae de vuelta lo viejo.
  const reading = s.load();
  await wait(1);
  s.set((n) => ({ list: [...n.list, 'b'] }));
  void s.track(wait(15).then(() => void (db = ['a', 'b'])));
  assert.deepEqual(s.get().list, ['a', 'b']);
  await reading;
  assert.deepEqual(s.get().list, ['a', 'b']);

  // Leer después de guardar siempre trae lo guardado, aunque ya hubiera otra lectura en camino.
  const old = s.load();
  await wait(1);
  db = ['a', 'b', 'c'];
  await s.load();
  assert.deepEqual(s.get().list, ['a', 'b', 'c']);
  await old;

  // Un guardado que falla no deja la copia trabada.
  await s.track(Promise.reject(new Error('x'))).catch(() => {});
  await s.load();
  assert.equal(s.get().ready, true);
}

/* ── Las marcas se suman ── */
type Row = Record<string, unknown>;
let rows: Row[] = [];
let down = false;
const db = {
  select: async (_t: string, m: Row) => (await wait(1), structuredClone(rows.filter((r) => Object.entries(m).every(([k, v]) => r[k] === v)))),
  upsert: async (_t: string, row: Row) => {
    await wait(1);
    if (down) return false;
    rows = [...rows.filter((r) => !(r.ref === row.ref && r.day === row.day)), structuredClone(row)];
    return true;
  },
  remove: async (_t: string, m: Row) => ((rows = rows.filter((r) => !(r.ref === m.ref && r.day === m.day))), true),
} as never;
const base = { ref: 'levantarse', title: 'Levantarse', day: '2026-12-23' };
const check = (done: boolean, value: Row) => ({ ...base, done, value }) as never;

await saveCheck(db, 'persona', undefined, check(false, { started: true, habits: ['agua'] }));
assert.deepEqual(rows[0], { ...base, done: false, value: { started: true, habits: ['agua'] }, space: 'persona' });
// En el teléfono se marcó «cama» y quedó hecha; este focus todavía tiene la copia vieja y guarda la música.
rows[0] = { ...rows[0], done: true, value: { started: true, habits: ['agua', 'cama'] } };
let left = await saveCheck(db, 'persona', check(false, { started: true, habits: ['agua'] }), check(false, { started: true, habits: ['agua', 'ducha'], music: { v: 30 } }));
assert.equal(left!.done, true);
assert.deepEqual([...left!.value.habits!].sort(), ['agua', 'cama', 'ducha']);
assert.deepEqual(left!.value.music, { v: 30 });
// Desmarcar un paso, quitar el estado y pasar a «no hecha» sí quedan.
left = await saveCheck(db, 'persona', left!, check(false, { started: true, habits: ['agua', 'ducha'] }));
assert.deepEqual(rows[0].value, { started: true, habits: ['agua', 'ducha'] });
assert.equal(rows[0].done, false);
// Dos guardados seguidos, sin esperar.
const one = check(false, { started: true, habits: ['agua', 'ducha', 'x'] });
await Promise.all([saveCheck(db, 'persona', left!, one), saveCheck(db, 'persona', one, check(true, { started: true, habits: ['agua', 'ducha', 'x', 'y'] }))]);
assert.deepEqual([rows[0].done, (rows[0].value as { habits: string[] }).habits], [true, ['agua', 'ducha', 'x', 'y']]);
// Un guardado falla: el siguiente lleva también lo pendiente.
const now = check(true, rows[0].value as Row);
const pending = check(true, { ...(rows[0].value as Row), quality: 4 });
down = true;
assert.equal(await saveCheck(db, 'persona', now, pending), null);
down = false;
await saveCheck(db, 'persona', pending, check(true, { ...(rows[0].value as Row), quality: 4, good: 7 }));
assert.equal((rows[0].value as Row).quality, 4);
assert.equal((rows[0].value as Row).good, 7);
// Quitar la marca espera a lo que se esté guardando: no revive.
const saving = saveCheck(db, 'persona', undefined, check(true, {}));
await removeCheck(db, base.ref, base.day);
await saving;
assert.equal(rows.length, 0);
console.log('✅ marcas compartidas, guardado que suma y lectura completa');
