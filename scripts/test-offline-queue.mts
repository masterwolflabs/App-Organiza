// Lo guardado sin internet: borrar, subir, cuentas separadas y ejemplos de fábrica con un corte.
// Correr: node --experimental-strip-types --import ./scripts/ts-ext.mjs scripts/test-offline-queue.mts
import assert from 'node:assert/strict';
import { adopt, drop, enqueue, flush, isWaiting, readQueue, seedOnce } from '../components/organiza/offlineQueue.ts';

const disk = new Map<string, string>();
globalThis.localStorage = { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) } as never;
type Row = Record<string, unknown>;
let online = true;
let base: Row[] = [];
let during: (() => void) | null = null;
let id = 0;
const insert = async (_t: string, row: Row) => {
  await new Promise((r) => setTimeout(r, 1));
  during?.();
  during = null;
  if (!online) return [];
  const made = { ...row, id: `real-${++id}` };
  base.push(made);
  return [made];
};
const remove = async (_t: string, m: Row) => ((base = base.filter((r) => r.id !== m.id)), true);
const titles = () => base.map((r) => r.title);
let ok = 0;
const test = async (name: string, fn: () => Promise<void>) => {
  disk.clear(); base = []; online = true; during = null;
  await fn();
  ok++;
  console.log('✅', name);
};

await test('lo borrado sin internet no vuelve a aparecer', async () => {
  const a = enqueue('k', 't', { title: 'a' });
  enqueue('k', 't', { title: 'b' });
  assert.ok(isWaiting(a) && drop('k', a));
  await flush('k', insert, remove);
  assert.deepEqual(titles(), ['b']);
  assert.equal(disk.has('k'), false);
});
await test('con un corte sigue en el equipo, con el mismo id', async () => {
  const a = enqueue('k', 't', { title: 'a' });
  online = false;
  assert.deepEqual((await flush('k', insert, remove)).map((x) => x.lid), [a]);
  online = true;
  assert.deepEqual(await flush('k', insert, remove), []);
  assert.deepEqual(titles(), ['a']);
});
await test('dos pantallas a la vez lo suben una sola vez', async () => {
  enqueue('k', 't', { title: 'a' });
  await Promise.all([flush('k', insert, remove), flush('k', insert, remove)]);
  assert.deepEqual(titles(), ['a']);
});
await test('lo que se guarda mientras sube no se pierde', async () => {
  enqueue('k', 't', { title: 'a' });
  during = () => void enqueue('k', 't', { title: 'b' });
  assert.deepEqual((await flush('k', insert, remove)).map((x) => x.row.title), ['b']);
});
await test('borrar justo mientras sube también lo quita de la base', async () => {
  const a = enqueue('k', 't', { title: 'a' });
  during = () => void drop('k', a);
  await flush('k', insert, remove);
  assert.deepEqual(titles(), []);
});
await test('lo pendiente con el formato anterior se conserva', async () => {
  disk.set('k', JSON.stringify([{ title: 'viejo' }]));
  const [q] = readQueue('k', 'logs');
  assert.deepEqual([q.table, q.row], ['logs', { title: 'viejo' }]);
  assert.equal(readQueue('k', 'logs')[0].lid, q.lid);
  disk.set('vieja', JSON.stringify([{ table: 'act', row: { title: 'bici' } }]));
  adopt('vieja', 'vieja:yo');
  assert.equal(disk.has('vieja'), false);
  assert.deepEqual(readQueue('vieja:yo').map((x) => [x.table, x.row.title]), [['act', 'bici']]);
});
await test('cada cuenta sube solo lo suyo', async () => {
  enqueue('k:yo', 't', { title: 'mío' });
  enqueue('k:otra', 't', { title: 'ajeno' });
  await flush('k:yo', insert, remove);
  assert.deepEqual(titles(), ['mío']);
  assert.equal(readQueue('k:otra').length, 1);
});
await test('ejemplos: con un corte se reintentan; borrados no vuelven', async () => {
  const add = async () => (online ? [{ title: 'ejemplo' }] : []);
  online = false;
  assert.deepEqual(await seedOnce('f', 'yo', [], add), []);
  assert.equal(disk.has('f'), false);
  online = true;
  const [x, y] = await Promise.all([seedOnce('f', 'yo', [], add), seedOnce('f', 'yo', [], add)]);
  assert.equal(x.length, 1);
  assert.equal(y.length, 1);
  assert.equal(disk.get('f'), '1');
  assert.deepEqual(await seedOnce('f', 'yo', [], add), []);
});
console.log(`${ok} pruebas bien`);
