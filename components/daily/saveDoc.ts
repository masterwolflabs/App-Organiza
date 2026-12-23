import { supabase } from '@/lib/supabaseClient';
import { saveMerged } from '@/utils/sinPisar';

export type Doc = Record<string, unknown>;

/** Guarda `after` sobre lo último que haya y devuelve lo que quedó. */
export async function saveDoc(scope: string, key: string, before: Doc, after: Doc): Promise<Doc> {
  const table = () => supabase.from('table_views');
  let at: string | null = null;
  let left = after;
  await saveMerged<Doc>(
    `${scope}:${key}`,
    before,
    after,
    async () => {
      const { data, error } = await table().select('data, updated_at').eq('owner_scope', scope).eq('table_key', key).maybeSingle();
      if (error) throw new Error(error.message);
      at = data?.updated_at ?? null;
      return (data?.data as Doc | null) ?? {};
    },
    async (merged) => {
      left = at ? merged : after; // todavía no existe: se crea completa
      const row = { data: left, updated_at: new Date().toISOString() };
      const { data, error } = at
        ? await table().update(row).eq('owner_scope', scope).eq('table_key', key).eq('updated_at', at).select('table_key')
        : await table().insert({ ...row, owner_scope: scope, table_key: key }).select('table_key');
      if (error) throw new Error(error.message);
      return data.length > 0; // nada = alguien guardó justo en el medio
    },
  );
  return left;
}
