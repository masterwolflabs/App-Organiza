'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { APP } from '@/app.config';
import type { ActiveSession } from '@/types/auth';
import type { CommunityMessage, Conversation, SupportAttachment } from '@/types/community';
import { arrivedAfter, onReconnect, readAll } from '@/utils/readAll';
import { isThisApp, MASTER_SUPPORT_ACCOUNT, SUPPORT_PREFIX, SupportCategory, supportContext, SupportContext, SupportStatus, supportText, supportUnread, ticketCode } from '@/utils/support';

// Versión para las apps del useSupportTickets de Finanzas: mismas tablas, sin
// asistente de IA (responde el equipo) y solo los tickets creados en esta app.

interface TicketRow {
  id: string;
  number: number;
  subject: string;
  category: SupportCategory;
  status: SupportStatus;
  context: Partial<SupportContext> | null;
  created_at: string;
  updated_at: string;
}
interface MessageRow {
  id: string;
  ticket_id: string;
  sender_role: 'user' | 'support' | 'assistant';
  sender_id: string | null;
  text: string;
  attachment: SupportAttachment | null;
  access_request_id: string | null;
  created_at: string;
}

const MAX_FILE = 10 * 1024 * 1024;

async function uploadSupportFile(userId: string, file: Blob, name: string): Promise<SupportAttachment> {
  if (file.size > MAX_FILE) throw new Error('El archivo es muy pesado (máximo 10 MB).');
  const ext = (name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const path = `${userId}/support/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('documents').upload(path, file, { contentType: file.type || undefined });
  if (error) throw new Error('No se pudo subir el archivo. Intenta de nuevo.');
  return { path, name, mime: file.type || 'application/octet-stream', size: file.size };
}

const previewOf = (m: MessageRow, code: string) =>
  `${m.sender_role === 'user' ? 'Tú: ' : ''}${supportText(m, code) || (m.attachment ? (m.attachment.mime.startsWith('image/') ? '📷 Imagen' : m.attachment.mime.startsWith('audio/') ? '🎤 Audio' : `📎 ${m.attachment.name}`) : '')}`;

const seenKey = (userId: string) => `support-seen-${userId}`;
const readSeen = (userId: string): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(seenKey(userId)) || '{}');
  } catch {
    return {};
  }
};

/**
 * Los tickets de soporte de esta app, cada uno como una conversación más del
 * chat (id `support-<ticketId>`). Las respuestas del equipo llegan en vivo.
 */
export function useSupportTickets(session: ActiveSession) {
  const userId = session.userId;
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [messages, setMessages] = useState<Record<string, MessageRow[]>>({});
  // Hasta cuándo se vio cada ticket (en este dispositivo): de ahí sale el globo de «sin leer».
  const [seen, setSeen] = useState<Record<string, string>>({});
  useEffect(() => setSeen(readSeen(userId)), [userId]);

  const started = useRef(0);
  const applied = useRef(0);

  const load = useCallback(async () => {
    const n = ++started.current;
    const alive = () => n === started.current; // una carga más nueva (o salir) corta los reintentos de esta
    const [t, m] = await Promise.all([
      readAll<TicketRow>((from, to) => supabase.from('support_tickets').select('*').eq('user_id', userId).eq('context->>app', APP.slug).order('updated_at', { ascending: false }).order('id').range(from, to), alive),
      readAll<MessageRow>((from, to) => supabase.from('support_messages').select('*').eq('user_id', userId).order('created_at', { ascending: true }).order('id').range(from, to), alive),
    ]);
    if (n < applied.current) return;
    applied.current = n;
    if (t) setTickets(t);
    if (!m) return;
    const byTicket: Record<string, MessageRow[]> = {};
    m.forEach((row) => (byTicket[row.ticket_id] ||= []).push(row));
    const isNew = arrivedAfter(m);
    // Lo que llegó en vivo mientras se leía no se pierde.
    setMessages((prev) => {
      Object.values(prev).flat().forEach((row) => {
        if (isNew(row.id, row.created_at) && !byTicket[row.ticket_id]?.some((x) => x.id === row.id)) (byTicket[row.ticket_id] ||= []).push(row);
      });
      return byTicket;
    });
  }, [userId]);

  useEffect(() => {
    load();
    return () => {
      applied.current = ++started.current; // lo que venga en camino ya no se muestra
      setTickets([]); // otra cuenta: lo de la anterior no se queda a la vista
      setMessages({});
    };
  }, [load]);

  const append = useCallback(
    (row: MessageRow) =>
      setMessages((prev) => {
        const list = prev[row.ticket_id] ?? [];
        return list.some((x) => x.id === row.id) ? prev : { ...prev, [row.ticket_id]: [...list, row] };
      }),
    []
  );

  useEffect(() => {
    const channel = supabase
      .channel(`support-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_messages', filter: `user_id=eq.${userId}` }, (payload) => append(payload.new as MessageRow))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets', filter: `user_id=eq.${userId}` }, (payload) => {
        const row = payload.new as TicketRow;
        if (!row?.id || !isThisApp(row)) return;
        setTickets((prev) => [row, ...prev.filter((x) => x.id !== row.id)]);
      })
      .subscribe(onReconnect(load));
    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, load, append]);

  /** Crea el ticket y su primer mensaje; devuelve la conversación del chat y el código. */
  const createTicket = useCallback(
    async (p: { subject: string; category: SupportCategory; text: string; file?: File | null; feature?: string; error?: string }) => {
      const attachment = p.file ? await uploadSupportFile(userId, p.file, p.file.name) : null;
      const { data: ticket, error } = await supabase
        .from('support_tickets')
        // needs_human: no hay asistente, así que entra directo a la fila del equipo (y el de Finanzas no lo toma).
        .insert({ user_id: userId, subject: p.subject.trim().slice(0, 140), category: p.category, context: supportContext(p), needs_human: true })
        .select()
        .single();
      if (error || !ticket) throw new Error('No se pudo crear la solicitud. Intenta de nuevo.');
      const t = ticket as TicketRow;
      setTickets((prev) => [t, ...prev.filter((x) => x.id !== t.id)]);
      const write = () =>
        supabase.from('support_messages').insert({ ticket_id: t.id, user_id: userId, sender_role: 'user', sender_id: userId, text: p.text.trim(), attachment }).select().single();
      let { data: first } = await write();
      if (!first) ({ data: first } = await write());
      if (first) append(first as MessageRow);
      void load(); // trae también el saludo automático
      return { conversationId: `${SUPPORT_PREFIX}${t.id}`, code: ticketCode(t.number), messageSaved: !!first };
    },
    [userId, load, append]
  );

  const send = useCallback(
    async (ticketId: string, text: string, file?: Blob, fileName?: string) => {
      const attachment = file ? await uploadSupportFile(userId, file, fileName ?? 'archivo') : null;
      const { data } = await supabase
        .from('support_messages')
        .insert({ ticket_id: ticketId, user_id: userId, sender_role: 'user', sender_id: userId, text, attachment })
        .select()
        .single();
      if (data) append(data as MessageRow);
      return !!data;
    },
    [userId, append]
  );

  const resolveFileUrl = useCallback(async (path: string) => {
    const { data } = await supabase.storage.from('documents').createSignedUrl(path, 3600);
    return data?.signedUrl ?? null;
  }, []);

  /** La conversación está en pantalla: sus respuestas quedan leídas. */
  const markSeen = useCallback(
    (ticketId: string) => {
      const last = messages[ticketId]?.at(-1)?.created_at;
      if (!last) return;
      setSeen((prev) => {
        if (prev[ticketId] && Date.parse(prev[ticketId]) >= Date.parse(last)) return prev;
        const next = { ...readSeen(userId), [ticketId]: last };
        try {
          localStorage.setItem(seenKey(userId), JSON.stringify(next));
        } catch {
          /* modo privado: queda solo en memoria */
        }
        return next;
      });
    },
    [messages, userId]
  );

  const conversations: Conversation[] = useMemo(
    () =>
      tickets.map((t) => {
        const msgs = messages[t.id] ?? [];
        const last = msgs[msgs.length - 1];
        const code = ticketCode(t.number);
        return {
          id: `${SUPPORT_PREFIX}${t.id}`,
          kind: 'dm',
          name: MASTER_SUPPORT_ACCOUNT.displayName,
          color: 'bg-gradient-to-br from-sky-500 to-blue-700',
          lastMessagePreview: last ? previewOf(last, code) : t.subject,
          lastMessageAt: last?.created_at ?? t.updated_at,
          unreadCount: supportUnread(msgs, seen[t.id]),
          pinned: false,
          favorite: false,
          archived: false,
          support: { ticketId: t.id, code, subject: t.subject, category: t.category, status: t.status },
          messages: msgs.map(
            (m): CommunityMessage => ({
              id: m.id,
              senderId: m.sender_role === 'user' ? 'me' : MASTER_SUPPORT_ACCOUNT.key,
              senderName: m.sender_role === 'user' ? 'Tú' : MASTER_SUPPORT_ACCOUNT.displayName,
              text: supportText(m, code),
              createdAt: m.created_at,
              attachment: m.attachment ?? undefined,
              accessRequestId: m.access_request_id ?? undefined,
            })
          ),
        };
      }),
    [tickets, messages, seen]
  );

  return { conversations, createTicket, send, resolveFileUrl, markSeen };
}
