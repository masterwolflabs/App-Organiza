/**
 * Una sola copia de los datos para todas las pantallas (Daily vigia-planner-focus-no-se-entera, 2026-12-23).
 * Antes cada pantalla leía la suya: marcabas algo en Horario y el focus automático no se enteraba hasta recargar.
 */
export type Shared<T extends object> = {
  get: () => T & { ready: boolean };
  set: (change: (now: T) => Partial<T>) => void;
  subscribe: (listener: () => void) => () => void;
  /** Vuelve a leer. Nunca pisa un cambio que todavía se está guardando: lo espera y lee después. */
  load: () => Promise<void>;
  /** Avisa que hay un guardado en camino. */
  track: <R>(saving: Promise<R>) => Promise<R>;
};

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function createShared<T extends object>(initial: T, read: (now: () => T) => Promise<Partial<T>>): Shared<T> {
  let state = { ...initial, ready: false };
  let version = 0;
  const listeners = new Set<() => void>();
  const saving = new Set<Promise<unknown>>();
  let next: Promise<void> | null = null;
  let running: Promise<void> = Promise.resolve();

  const put = (p: Partial<T> & { ready?: boolean }) => {
    // Lo que quedó igual conserva su referencia: así una relectura sin novedades no redibuja nada.
    const news = Object.entries(p).filter(([k, v]) => !same((state as Record<string, unknown>)[k], v));
    if (!news.length) return;
    state = { ...state, ...Object.fromEntries(news) };
    listeners.forEach((l) => l());
  };

  const readNow = async () => {
    for (;;) {
      while (saving.size) await Promise.allSettled([...saving]);
      const at = version;
      const got = await read(() => state);
      // Algo cambió mientras se leía: lo leído ya es viejo.
      if (at === version && !saving.size) return put({ ...got, ready: true });
    }
  };

  return {
    get: () => state,
    set: (change) => {
      version++;
      put(change(state));
    },
    subscribe: (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    load: () => {
      // Quien pide leer antes de que parta la lectura se suma a ella; si ya partió, espera la siguiente.
      next ??= running.then(() => {
        next = null;
        return readNow();
      });
      running = next.catch(() => undefined);
      return next;
    },
    track: (p) => {
      version++;
      saving.add(p);
      const end = () => void saving.delete(p);
      p.then(end, end);
      return p;
    },
  };
}
