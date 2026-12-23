import type { Db } from '@/components/organiza/db';
import type { Check } from '@/components/organiza/model';
import { forgetUnsaved, inOrder, saveMerged } from '@/utils/sinPisar';

type Mark = Pick<Check, 'title' | 'done' | 'value'>;
const keyOf = (ref: string, day: string) => `organiza_checks:${ref}:${day}`;
const markOf = ({ title, done, value }: Mark): Mark => ({ title, done, value: value ?? {} });

/**
 * Guarda de una marca solo lo que cambió: los pasos que marcaste en la tarea y los del focus se suman.
 * Devuelve cómo quedó, o null si no se pudo guardar (el aviso ya salió, y lo pendiente va con el próximo guardado).
 */
export async function saveCheck(db: Db, space: string, old: Check | undefined, next: Check): Promise<Check | null> {
  const { ref, day } = next;
  const before: Mark = old ? markOf(old) : { title: next.title, done: false, value: {} };
  let left: Check | null = null;
  try {
    await saveMerged<Mark>(
      keyOf(ref, day),
      before,
      markOf(next),
      async () => {
        const [row] = await db.select<Check>('organiza_checks', { ref, day });
        return row ? markOf(row) : before;
      },
      async (merged) => {
        const row = { ref, day, ...merged };
        if (!(await db.upsert('organiza_checks', { ...row, space }, 'owner_id,ref,day'))) throw new Error('no se guardó');
        left = row;
      },
    );
  } catch {
    return null;
  }
  return left;
}

/** Quita la marca, después de lo que se esté guardando de ella. */
export const removeCheck = (db: Db, ref: string, day: string) =>
  inOrder(keyOf(ref, day), async () => {
    forgetUnsaved(keyOf(ref, day));
    return db.remove('organiza_checks', { ref, day });
  });
