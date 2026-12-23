import { supabase } from '@/lib/supabaseClient';

type Row = Record<string, unknown>;
/** Lo máximo que la base entrega por lectura: lo que sobra no llega ni avisa. */
const PAGE = 1000;
/** Con qué se ordenan las tablas que no tienen `id` (sin orden fijo, una página podría repetir o saltarse filas). */
const ORDER: Record<string, string[]> = { organiza_days: ['space', 'day'], organiza_nutrition: ['space'], organiza_prefs: ['owner_id'], organiza_feeds: ['owner_id'] };
/** Lee todas las filas. Casi siempre basta una lectura; si llega llena, se lee de a 1.000 hasta el final. */
export async function readPages(table: string, match: Row) {
  const first = await supabase.from(table).select('*').match(match);
  if (first.error || first.data.length < PAGE) return first;
  const rows: Row[] = [];
  for (;;) {
    let query = supabase.from(table).select('*').match(match);
    for (const column of ORDER[table] ?? ['id']) query = query.order(column);
    const page = await query.range(rows.length, rows.length + PAGE - 1);
    if (page.error) return page;
    rows.push(...page.data);
    if (page.data.length < PAGE) return { ...page, data: rows };
  }
}
