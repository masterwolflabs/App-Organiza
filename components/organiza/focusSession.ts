/**
 * 🌙 Un entreno a medias que quedó en este equipo: ¿se retoma, se pregunta o se parte de cero?
 * (sin React, para poder probarlo). Nunca se pisa sin preguntar un entreno con series hechas.
 */
type Saved = {
  routineId: string;
  day: string;
  startedAt: number;
  pausedMs: number;
  pausedAt: number | null;
  /** Último cambio anotado (los guardados antes del 23 dic 2026 no lo tienen). */
  touchedAt?: number;
  sets: Record<string, { done: boolean }[]>;
  rest: unknown;
};

/** Hasta cuánto después del último movimiento sigue siendo «el mismo entreno», aunque pase la medianoche. */
export const SAME_WORKOUT_MS = 6 * 3_600_000;

export function resumeKind(saved: Saved | null, routineId: string, today: string, now: number): 'retomar' | 'preguntar' | 'nuevo' {
  if (!saved || saved.routineId !== routineId) return 'nuevo';
  if (saved.day === today || now - (saved.touchedAt ?? saved.startedAt) < SAME_WORKOUT_MS) return 'retomar';
  return Object.values(saved.sets ?? {}).some((l) => l.some((x) => x.done)) ? 'preguntar' : 'nuevo';
}

/** Lo deja en pausa desde lo último que anotaste: así no suma las horas en que no estabas entrenando. */
export function park<T extends Saved>(saved: T, fallbackMinutes: number): T {
  const pausedAt = saved.pausedAt ?? saved.touchedAt ?? saved.startedAt + saved.pausedMs + fallbackMinutes * 60_000;
  return { ...saved, pausedAt, rest: null };
}
