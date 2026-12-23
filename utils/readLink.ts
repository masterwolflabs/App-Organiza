/** Leer lo que hay detrás de un link público (mismo archivo en todas las apps: si cambia uno, copiar a los otros). */

interface Reply {
  data: unknown;
  error: unknown;
  status: number;
}

/** Lo que ve quien abrió el link mientras no hay conexión. */
export const LINK_CUT = 'Sin conexión. Sigo intentando…';

/**
 * Un corte no es «este link no existe»: insiste hasta que responda, y avisa con `onCut` que está en eso.
 * Devuelve null solo si de verdad no hay nada detrás del link, y undefined si ya no hace falta (`alive` da false).
 */
export async function readLink<T>(query: () => PromiseLike<Reply>, alive: () => boolean = () => true, onCut?: () => void, wait = 1000): Promise<T | null | undefined> {
  for (let tries = 0; ; tries++) {
    const { data, error, status } = await query();
    if (!alive()) return undefined;
    if (!error) return (data ?? null) as T | null;
    const passing = status === 0 || status === 401 || status === 408 || status === 429 || status >= 500;
    if (!passing) return null;
    onCut?.();
    await new Promise((r) => setTimeout(r, Math.min(wait * 2 ** tries, wait * 8)));
    if (!alive()) return undefined;
  }
}
