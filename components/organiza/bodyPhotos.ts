/**
 * 📸 Qué pasa con las fotos del perfil físico al guardar (sin red, para poder probarlo).
 * Regla: una foto solo se borra si se sabe que el registro guardado ya no la usa.
 */
type Photos = Partial<Record<string, string>>;
/** Por vista: la ruta nueva, `null` = la quitaste, `'fallo'` = la nueva no subió (se queda la anterior). */
export type PhotoChange = { path: string } | null | 'fallo';

export function mergePhotos(prev: Photos, changes: Record<string, PhotoChange>): { photos: Photos; replaced: string[]; added: string[]; failed: number } {
  const photos: Photos = { ...prev };
  const replaced: string[] = [];
  const added: string[] = [];
  let failed = 0;
  for (const [view, c] of Object.entries(changes)) {
    if (c === 'fallo') {
      failed++;
      continue;
    }
    if (photos[view]) replaced.push(photos[view]!);
    delete photos[view];
    if (c) {
      photos[view] = c.path;
      added.push(c.path);
    }
  }
  return { photos, replaced, added, failed };
}

/** De esas rutas, las que el registro guardado no usa. Si no se pudo leer el registro, ninguna. */
export const unusedPhotos = (paths: string[], saved: { photos?: Photos | null } | null | undefined): string[] => {
  if (!saved) return [];
  const used = new Set(Object.values(saved.photos ?? {}));
  return paths.filter((p) => !used.has(p));
};
