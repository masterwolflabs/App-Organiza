/** Guardar sin pisar lo de otra persona (mismo archivo en Contenido, Project y Master Planner: si cambia uno, copiar a los otros). */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** Listas de fichas (referencias, ideas, ranking): cada una se reconoce por su id o su link. */
const keyOf = (v: unknown) => (isObj(v) ? ((v.id ?? v.url) as string | undefined) : undefined);
const isList = (v: unknown): v is Obj[] => Array.isArray(v) && v.every((x) => typeof keyOf(x) === 'string');

/** La lista de esta pantalla, más las fichas que otra persona agregó mientras tanto y menos las que quitó. */
function mergeList(fresh: Obj[], before: Obj[], after: Obj[]): Obj[] {
  const f = new Map(fresh.map((x) => [keyOf(x), x]));
  const b = new Map(before.map((x) => [keyOf(x), x]));
  const mine = new Set(after.map(keyOf));
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  return [
    ...after.filter((x) => f.has(keyOf(x)) || !same(b.get(keyOf(x)), x)).map((x) => {
      const [theirs, was] = [f.get(keyOf(x)), b.get(keyOf(x))];
      return theirs && was ? mergeChanges(theirs, was, x) : x; // la misma ficha cambiada por los dos: campo por campo
    }),
    ...fresh.filter((x) => !b.has(keyOf(x)) && !mine.has(keyOf(x))),
  ];
}

const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
/** Listas de textos (lo que ya está listo en una jornada): se suman las marcas de los dos y se quita lo que cada uno quitó. */
const mergeTexts = (fresh: string[], before: string[], after: string[]) => [
  ...after.filter((x) => fresh.includes(x) || !before.includes(x)),
  ...fresh.filter((x) => !before.includes(x) && !after.includes(x)),
];

/**
 * Lleva a `fresh` (lo último guardado) solo lo que esta pantalla cambió entre `before` y `after`. Así, si otra
 * persona guardó algo mientras tanto (quien graba y quien edita a la vez), no se pierde.
 */
export function mergeChanges<T extends object>(fresh: T, before: T, after: T): T {
  const f = fresh as Obj;
  const b = before as Obj;
  const a = after as Obj;
  const out: Obj = { ...f };
  for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (JSON.stringify(b[k]) === JSON.stringify(a[k])) continue;
    if (a[k] === undefined) delete out[k];
    else if (isObj(a[k])) out[k] = mergeChanges(isObj(f[k]) ? f[k] : {}, isObj(b[k]) ? b[k] : {}, a[k]);
    else if (isList(a[k]) && isList(f[k])) out[k] = mergeList(f[k], isList(b[k]) ? b[k] : [], a[k]);
    else if (isTexts(a[k]) && isTexts(f[k])) out[k] = mergeTexts(f[k], isTexts(b[k]) ? b[k] : [], a[k]);
    else out[k] = a[k];
  }
  return out as T;
}

const queues = new Map<string, Promise<unknown>>();
/** Los guardados de una misma fila van uno tras otro: cada uno lee lo que dejó el anterior. */
export function inOrder<T>(key: string, job: () => Promise<T>): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).catch(() => undefined).then(job);
  queues.set(key, next);
  const clean = () => {
    if (queues.get(key) === next) queues.delete(key);
  };
  next.then(clean, clean);
  return next;
}

const unsaved = new Map<string, object>();
/** La pantalla volvió a leer lo guardado: lo que había quedado pendiente ya no está en ella. */
export const forgetUnsaved = (key: string) => unsaved.delete(key);
/**
 * Lee lo último, le aplica lo que cambió esta pantalla y lo guarda. Si un guardado falla (sin señal en la
 * grabación), el siguiente de la misma fila lleva también lo que quedó pendiente. `write` puede devolver `false`
 * si alguien guardó justo entre la lectura y la escritura: se lee de nuevo.
 */
export function saveMerged<T extends object>(key: string, before: T, after: T, read: () => Promise<T>, write: (merged: T) => Promise<boolean | void>): Promise<void> {
  return inOrder(key, async () => {
    const base = (unsaved.get(key) as T | undefined) ?? before;
    try {
      for (let tries = 0; (await write(mergeChanges(await read(), base, after))) === false; tries++) if (tries === 5) throw new Error('ocupada');
      unsaved.delete(key);
    } catch (e) {
      unsaved.set(key, base);
      throw e;
    }
  });
}
