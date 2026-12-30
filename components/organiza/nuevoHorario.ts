import type { Db, Row } from '@/components/organiza/db';
import type { Schedule } from '@/components/organiza/model';

/**
 * Crea un horario con sus tareas. Si las tareas no se guardan (un corte), quita ese horario recién creado
 * y devuelve null: nunca queda uno vacío como si estuviera bien.
 */
export async function insertSchedule(db: Db, schedule: Row, itemsFor: (id: string) => Row[] | Promise<Row[]>, waits = [3_000, 15_000, 60_000]): Promise<Schedule | null> {
  const [sch] = await db.insert<Schedule>('organiza_schedules', schedule);
  if (!sch) return null;
  const items = await itemsFor(sch.id);
  if (!items.length || (await db.insert('organiza_items', items)).length) return sch;
  if (!(await db.remove('organiza_schedules', { id: sch.id }))) void removeLater(db, sch.id, waits);
  return null;
}
/** Si el corte tampoco dejó quitarlo, se insiste mientras vuelve internet. */
async function removeLater(db: Db, id: string, waits: number[]) {
  for (const ms of waits) {
    await new Promise((r) => setTimeout(r, ms));
    if (await db.remove('organiza_schedules', { id })) return;
  }
}
