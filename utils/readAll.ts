import { useSyncExternalStore } from 'react';

/** Lo máximo que Supabase entrega por lectura. */
const PAGE = 1000;

// Cuántas lecturas están esperando que vuelva la conexión: la lista de chats lo dice en vez de verse vacía.
let waiting = 0;
const listeners = new Set<() => void>();
const setWaiting = (delta: number) => {
  waiting += delta;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useWaitingConnection = () => useSyncExternalStore(subscribe, () => waiting > 0, () => false);

interface Reply {
  data: unknown;
  error: unknown;
  status: number;
}

/**
 * Lee TODAS las filas de una consulta, de a 1.000, y con un corte reintenta hasta que responda: un corte no es
 * «no hay nada». `query` debe tener un orden fijo (termina en `id`). Devuelve null si ya no hace falta
 * (`alive` da false) o si reintentar no sirve (sin permiso, la tabla no existe): ahí no hay que vaciar nada.
 */
export async function readAll<T>(query: (from: number, to: number) => PromiseLike<Reply>, alive: () => boolean, wait = 1000): Promise<T[] | null> {
  const rows: T[] = [];
  let cut = false;
  try {
    for (let tries = 0; ; ) {
      const { data, error, status } = await query(rows.length, rows.length + PAGE - 1);
      if (!error) {
        const page = (data ?? []) as T[];
        rows.push(...page);
        if (page.length < PAGE) return rows;
        continue;
      }
      const passing = status === 0 || status === 401 || status === 408 || status === 429 || status >= 500;
      if (!passing || !alive()) return null;
      if (!cut) {
        cut = true;
        setWaiting(1);
      }
      await new Promise((r) => setTimeout(r, Math.min(wait * 2 ** tries++, wait * 15)));
      if (!alive()) return null;
    }
  } finally {
    if (cut) setWaiting(-1);
  }
}

/**
 * Mientras se leía pudo llegar algo en vivo. Dice si un mensaje que está en pantalla es de esos (más nuevo que
 * el último leído y no venía en la lectura); uno más viejo que no vino es porque se borró.
 */
export function arrivedAfter(loaded: { id: string; created_at: string }[]): (id: string, createdAt: string) => boolean {
  const ids = new Set(loaded.map((m) => m.id));
  const last = loaded.length ? new Date(loaded[loaded.length - 1].created_at).getTime() : 0;
  return (id, createdAt) => !ids.has(id) && new Date(createdAt).getTime() >= last;
}

/**
 * Para `channel.subscribe(...)`: lo que llegó mientras el canal en vivo estaba caído no se repite solo,
 * así que al reconectarse se vuelve a leer.
 */
export function onReconnect(reload: () => void) {
  let dropped = false;
  return (status: string) => {
    if (status !== 'SUBSCRIBED') dropped = true;
    else if (dropped) {
      dropped = false;
      reload();
    }
  };
}
