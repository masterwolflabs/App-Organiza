import { supabase } from '@/lib/supabaseClient';
import { saveMerged } from '@/utils/sinPisar';

type Fields = Record<string, unknown>;

/**
 * Saves on top of whatever is stored now ONLY what this screen changed between `before` and `after` (both: column →
 * value), so two people filling the same row keep both. Returns what was left saved, or null when the row doesn't
 * exist (any more). Throws when it couldn't be saved; the next save of that row carries what was left out.
 */
export async function saveFields<T extends Fields>(table: string, match: Record<string, string>, before: T, after: T): Promise<T | null> {
  const columns = Object.keys(after);
  let at: string | null = null;
  let left: T | null = null;
  await saveMerged<T>(
    `${table}:${Object.values(match).join(':')}:${columns.join()}`,
    before,
    after,
    async () => {
      const { data, error } = await supabase.from(table).select([...columns, 'updated_at'].join(', ')).match(match).maybeSingle();
      if (error) throw new Error(error.message);
      const row = data as unknown as (Fields & { updated_at: string }) | null;
      at = row?.updated_at ?? null;
      return Object.fromEntries(columns.map((c) => [c, row?.[c]])) as T;
    },
    async (merged) => {
      left = null;
      if (!at) return true;
      const { data, error } = await supabase
        .from(table)
        .update({ ...merged, updated_at: new Date().toISOString() })
        .match(match)
        .eq('updated_at', at)
        .select('updated_at');
      if (error) throw new Error(error.message);
      if (!data.length) return false; // someone saved right in between: read again
      left = merged;
      return true;
    },
  );
  return left;
}
