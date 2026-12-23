'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { ActiveSession } from '@/types/auth';
import { CommunityMessage } from '@/types/community';
import { readAll } from '@/utils/readAll';
import { inOrder } from '@/utils/sinPisar';

// Per-user chat preferences (schema.sql "2026-10-04, chat completo"):
// favorite conversations (any kind, keyed by conversation id) and starred
// messages, stored with a snapshot so "Destacados" renders without loading
// the whole conversation.
export interface StarredMessage {
  id: string;
  conversation_key: string;
  message_id: string;
  preview: string;
  sender_name: string;
  message_at: string | null;
  created_at: string;
}

export function starPreview(m: CommunityMessage) {
  if (m.attachment) return `📎 ${m.attachment.name}`;
  if (m.audioPath) return '🎤 Mensaje de voz';
  if (m.noteId) return '📝 Nota';
  return m.text.slice(0, 280);
}

export function useChatPrefs(session: ActiveSession | null) {
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [starred, setStarred] = useState<StarredMessage[]>([]);
  // What the database confirmed: a mark that couldn't be saved goes back to this.
  const savedFavorites = useRef<Set<string>>(new Set());
  const me = session?.userId ?? null;

  useEffect(() => {
    if (!me) return;
    let alive = true;
    readAll<{ conversation_key: string }>(
      (from, to) => supabase.from('chat_favorites').select('conversation_key').order('conversation_key').range(from, to),
      () => alive
    ).then((rows) => {
      if (!rows || !alive) return;
      savedFavorites.current = new Set(rows.map((x) => x.conversation_key));
      setFavorites(new Set(savedFavorites.current));
    });
    readAll<StarredMessage>(
      (from, to) => supabase.from('chat_starred').select('*').order('created_at', { ascending: false }).order('id').range(from, to),
      () => alive
    ).then((rows) => {
      if (rows && alive) setStarred(rows);
    });
    return () => {
      alive = false;
    };
  }, [me]);

  const toggleFavorite = useCallback(
    async (key: string) => {
      if (!me) return;
      const show = (on: boolean) =>
        setFavorites((prev) => {
          const next = new Set(prev);
          if (on) next.add(key);
          else next.delete(key);
          return next;
        });
      const on = !favorites.has(key);
      show(on);
      await inOrder(`favorite:${key}`, async () => {
        const { error } = on
          ? await supabase.from('chat_favorites').insert({ user_id: me, conversation_key: key })
          : await supabase.from('chat_favorites').delete().eq('conversation_key', key);
        if (error && error.code !== '23505') show(savedFavorites.current.has(key)); // 23505: it was already a favorite
        else if (on) savedFavorites.current.add(key);
        else savedFavorites.current.delete(key);
      });
    },
    [favorites, me]
  );

  const toggleStar = useCallback(
    async (conversationKey: string, m: CommunityMessage) => {
      if (!me) return;
      const show = (star: StarredMessage) =>
        setStarred((prev) => [star, ...prev.filter((x) => x.message_id !== m.id)].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
      const existing = starred.find((x) => x.message_id === m.id);
      if (existing) {
        setStarred((prev) => prev.filter((x) => x.message_id !== m.id));
        const { error } = await supabase.from('chat_starred').delete().eq('message_id', m.id);
        if (error) show(existing);
        return;
      }
      const row = {
        user_id: me,
        conversation_key: conversationKey,
        message_id: m.id,
        preview: starPreview(m),
        sender_name: m.senderId === 'me' ? 'Tú' : m.senderName,
        message_at: m.createdAt,
      };
      const { data, error } = await supabase.from('chat_starred').insert(row).select().single();
      if (error && error.code !== '23505') return; // not saved: not shown as starred
      show((data as StarredMessage) ?? { ...row, id: m.id, created_at: new Date().toISOString() });
    },
    [starred, me]
  );

  return { favorites, starred, toggleFavorite, toggleStar };
}
