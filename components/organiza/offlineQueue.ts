/**
 * Lo que se guardó sin internet (entrenos, actividad, «¿cómo llegas?»): queda en el equipo, separado POR CUENTA,
 * y se sube solo al volver. Cada registro tiene su `lid`, el mismo id con que se ve en pantalla, para poder borrarlo.
 * Sin React ni Supabase, para probarlo: scripts/test-offline-queue.mts
 */
export type Row = Record<string, unknown>;
export type Waiting = { lid: string; table: string; row: Row };
type Insert = (table: string, row: Row) => Promise<Row[]>;
type Remove = (table: string, match: Row) => Promise<boolean>;

const PREFIX = 'pendiente-';
let n = 0;
const newLid = () => `${PREFIX}${Date.now()}-${++n}-${Math.random().toString(36).slice(2, 7)}`;
export const isWaiting = (id: string) => id.startsWith(PREFIX);

const write = (key: string, q: Waiting[]) => {
  try {
    if (q.length) localStorage.setItem(key, JSON.stringify(q));
    else localStorage.removeItem(key);
  } catch {}
};

/** Lee la cola. Lo guardado con el formato anterior (sin `lid`) se convierte y se deja escrito. */
export function readQueue(key: string, table = ''): Waiting[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '[]') as Row[];
    if (raw.every((x) => typeof x.lid === 'string')) return raw as Waiting[];
    const q = raw.map((x) => (typeof x.lid === 'string' ? x : x.row && x.table ? { lid: newLid(), table: x.table, row: x.row } : { lid: newLid(), table, row: x }) as Waiting);
    write(key, q);
    return q;
  } catch {
    return [];
  }
}

export function enqueue(key: string, table: string, row: Row): string {
  const lid = newLid();
  write(key, [...readQueue(key, table), { lid, table, row }]);
  return lid;
}

/** Saca un registro de la cola. Devuelve si estaba. */
export function drop(key: string, lid: string): boolean {
  const q = readQueue(key);
  const rest = q.filter((x) => x.lid !== lid);
  if (rest.length === q.length) return false;
  write(key, rest);
  return true;
}

/** La cola vieja no decía de qué cuenta era: pasa una sola vez a la cuenta que está usando el equipo (como hasta ahora). */
export function adopt(oldKey: string, key: string) {
  const old = readQueue(oldKey);
  if (!old.length) return;
  write(key, [...readQueue(key), ...old]);
  write(oldKey, []);
}

// Dos pantallas abiertas a la vez comparten la misma subida: si no, cada una subiría lo mismo.
const running = new Map<string, Promise<Waiting[]>>();

/** Sube lo pendiente y devuelve lo que todavía no se pudo. */
export function flush(key: string, insert: Insert, remove: Remove, table = ''): Promise<Waiting[]> {
  const now = running.get(key);
  if (now) return now;
  const job = (async () => {
    for (const p of readQueue(key, table)) {
      if (!readQueue(key).some((x) => x.lid === p.lid)) continue; // lo borraron mientras tanto
      const [made] = await insert(p.table, p.row).catch(() => [] as Row[]);
      // Se saca de a uno: lo que se guarde sin internet mientras esto corre no se pierde.
      if (made && !drop(key, p.lid)) await remove(p.table, { id: made.id }).catch(() => false);
    }
    return readQueue(key);
  })().finally(() => running.delete(key));
  running.set(key, job);
  return job;
}

/* ── Ejemplos de fábrica (rutinas, recetas) ───────────────────────────────────────── */

const seeding = new Map<string, Promise<Row[]>>();

/**
 * Carga los ejemplos la primera vez (si después los borras, no vuelven). `flag` = marca en el equipo.
 * Solo queda marcado si de verdad se guardaron; con un corte se intenta de nuevo la próxima vez.
 */
export async function seedOnce<T>(flag: string, who: string, rows: T[], insert: () => Promise<T[]>): Promise<T[]> {
  const mark = () => {
    try {
      localStorage.setItem(flag, '1');
    } catch {}
  };
  if (rows.length) return mark(), rows;
  try {
    if (localStorage.getItem(flag)) return rows;
  } catch {}
  const k = `${who}:${flag}`;
  if (!seeding.has(k)) seeding.set(k, insert().catch(() => []) as Promise<Row[]>);
  const made = (await seeding.get(k)!) as T[];
  if (made.length) mark();
  else seeding.delete(k);
  return [...made];
}
