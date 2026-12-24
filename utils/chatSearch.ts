/** Buscar dentro de una conversación (la lupa del chat): sin importar tildes ni mayúsculas. */
import type { CommunityMessage } from '@/types/community';

/** El panel del grupo le pide a la conversación que abra su lupa (detail = id de la conversación). */
export const CHAT_SEARCH_EVENT = 'mw:chat-search';

/** Texto simplificado + a qué posición del original corresponde cada letra (para pintar la palabra exacta). */
function fold(text: string): { plain: string; at: number[] } {
  let plain = '';
  const at: number[] = [];
  let i = 0;
  for (const ch of text) {
    const f = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (let k = 0; k < f.length; k++) at.push(i);
    plain += f;
    i += ch.length;
  }
  at.push(text.length);
  return { plain, at };
}

/** Ids de los mensajes que tienen la palabra (en el texto o en el nombre del archivo), del más antiguo al más nuevo. */
export function searchMessages(messages: Pick<CommunityMessage, 'id' | 'text' | 'attachment'>[], query: string): string[] {
  const q = fold(query.trim()).plain;
  if (!q) return [];
  return messages.filter((m) => fold(m.text ?? '').plain.includes(q) || fold(m.attachment?.name ?? '').plain.includes(q)).map((m) => m.id);
}

/** El texto partido en trozos; `hit` marca los que coinciden. */
export function splitHits(text: string, query: string): { text: string; hit: boolean }[] {
  const q = fold(query.trim()).plain;
  if (!q) return [{ text, hit: false }];
  const { plain, at } = fold(text);
  const out: { text: string; hit: boolean }[] = [];
  let done = 0;
  for (let i = plain.indexOf(q); i >= 0; i = plain.indexOf(q, i + q.length)) {
    const start = at[i];
    // Hasta donde empieza la letra siguiente: así una tilde suelta queda dentro de lo pintado.
    const end = at[i + q.length];
    if (start > done) out.push({ text: text.slice(done, start), hit: false });
    if (end > start) out.push({ text: text.slice(start, end), hit: true });
    done = Math.max(done, end);
  }
  if (done < text.length) out.push({ text: text.slice(done), hit: false });
  return out;
}
