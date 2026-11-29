'use client';

import React, { useEffect, useState } from 'react';
import { ChevronDown, Inbox } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { McAvatar } from '@/components/calendar/McAvatar';
import { STATUS_INFO, showDate, type DailyTask } from '@/utils/daily';

/**
 * 📥 Te asignaron (Emanuel, 2026-11-29): tasks in OTHER people's Daily where I'm a connected executor
 * (I accepted «¿eres tú?»). Read-only for now: they stay in their owner's Daily.
 */
type Row = { owner_scope: string; owner_name: string; owner_avatar: string | null; person_name: string; task: DailyTask };

export const AssignedToMe: React.FC = () => {
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    let live = true;
    const load = async () => {
      const { data } = await supabase.rpc('my_assigned_tasks');
      if (live) setRows(((data ?? []) as Row[]).filter((r) => r.task?.status !== 'listo'));
    };
    load();
    // New tasks show up on their own (Emanuel, 2026-11-29: an assigned task «no le salía»): on focus + every 15 s.
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 15000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      live = false;
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);
  if (!rows.length) return null;
  return (
    <section className="mb-5 rounded-2xl border border-white/[0.08] bg-white/[0.02]">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-4 py-3 text-left">
        <Inbox className="h-4 w-4 text-sky-300" />
        <span className="flex-1 text-sm font-semibold text-white">Te asignaron <span className="text-zinc-500">· {rows.length}</span></span>
        <ChevronDown className={`h-4 w-4 text-zinc-500 transition-transform ${open ? '' : '-rotate-90'}`} />
      </button>
      {open && (
        <ul className="divide-y divide-white/[0.05] border-t border-white/[0.06]">
          {rows.map((r) => {
            const st = STATUS_INFO[r.task.status] ?? STATUS_INFO.sin_empezar;
            return (
              <li key={`${r.owner_scope}:${r.task.id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span data-help={`De la Daily de ${r.owner_name}`} className="shrink-0">
                  <McAvatar name={r.owner_name} url={r.owner_avatar} size={22} />
                </span>
                <span className="min-w-0 flex-1 truncate text-white">{r.task.title}</span>
                {r.task.due && <span className="shrink-0 text-xs text-zinc-500">{showDate(r.task.due)}</span>}
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ring-1 ${st.cls}`}>{st.label}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
