'use client';

import { iconText } from '@/components/organiza/IconPicker';
import React, { useEffect, useRef, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { BodyPortal } from '@/components/ui/BodyPortal';
import { type Item, type Schedule } from '@/components/organiza/model';
import { clockMin, dueAt, nightEndOf, weeklyAt } from '@/components/organiza/nightDay';
import { loadNightEnd, pullDayStart, saveNightEnd, useDayStart } from '@/components/organiza/useDayStart';
import { useHorario } from '@/components/organiza/useHorario';
import { getSound, playLoop, playOnce } from '@/components/organiza/sounds';
import { countUse, loadSoundLibrary } from '@/components/organiza/soundLibrary';
import { useSpace } from '@/components/organiza/space';
import { loadCustomSounds } from '@/components/organiza/customSounds';
import { notify } from '@/components/organiza/notify';
import { playSound, useAvisos } from '@/components/organiza/useAvisos';

type NativeNotifications = {
  requestPermissions: () => Promise<{ display: string }>;
  getPending: () => Promise<{ notifications: { id: number }[] }>;
  cancel: (o: { notifications: { id: number }[] }) => Promise<void>;
  schedule: (o: { notifications: unknown[] }) => Promise<void>;
};

/** En la app del iPhone los avisos quedan programados en el teléfono: suenan sin internet y con la app cerrada. iOS guarda hasta 64. */
async function scheduleNative(items: Item[], alarms: Schedule['alarms'], nightEnd: number) {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { LocalNotifications?: NativeNotifications } } }).Capacitor;
  const ln = cap?.Plugins?.LocalNotifications;
  if (!cap?.isNativePlatform?.() || !ln) return;
  if ((await ln.requestPermissions()).display !== 'granted') return;
  const pending = await ln.getPending();
  if (pending.notifications.length) await ln.cancel({ notifications: pending.notifications });
  const list = items.filter((i) => alarms === 'todas' || (alarms === 'elegidas' && i.alarm !== 'no')).slice(0, 64);
  await ln.schedule({
    notifications: list.map((i, n) => {
      const at = weeklyAt(i, nightEnd);
      return { id: n + 1, title: `${iconText(i.icon)} ${i.title}`.trim(), body: i.alarm_before ? `En ${i.alarm_before} minutos` : `Son las ${i.time}`, schedule: { on: { weekday: ((at.weekday + 1) % 7) + 1, hour: Math.floor(at.minute / 60), minute: at.minute % 60 } }, sound: 'default' };
    }),
  });
}

/** Con la app abierta, avisa a la hora: solo tareas del horario publicado. El resto lo cubre el aviso al teléfono. */
export const Reminders: React.FC = () => {
  const { ready, published, publishedItems, activeItems, itemsOn } = useHorario();
  // «Comenzar desde» dice hasta cuándo dura la madrugada: se junta con la cuenta y se recalcula si cambia el horario.
  const { dayStart, save, db, userId: me } = useDayStart();
  const [pulled, setPulled] = useState(false);
  const onServer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!me) return;
    let alive = true;
    pullDayStart({ db, userId: me, save }).then((n) => { onServer.current = n ?? 0; }).catch(() => {}).finally(() => alive && setPulled(true));
    return () => {
      alive = false;
    };
  }, [db, me, save]);
  // Si este horario no tiene esa acción (ej. el de Empresa no tiene Levantarse), vale la madrugada ya guardada.
  const nightEnd = nightEndOf(dayStart, publishedItems.length ? publishedItems : activeItems) ?? loadNightEnd();
  useEffect(() => {
    if (!ready || !pulled) return;
    if (loadNightEnd() !== nightEnd) saveNightEnd(nightEnd);
    if (onServer.current === nightEnd) return;
    onServer.current = nightEnd;
    void save({ night_end: nightEnd });
  }, [ready, pulled, nightEnd, save]);
  const [ringing, setRinging] = useState<Item | null>(null);
  const seen = useRef(new Set<string>());
  const { notices, prefs, reload } = useAvisos();
  const heard = useRef<string | null>(null);
  // Lo nuevo del centro de notificaciones suena y se muestra, según las preferencias.
  useEffect(() => {
    const t = setInterval(reload, 60_000);
    return () => clearInterval(t);
  }, [reload]);
  useEffect(() => {
    const last = notices.find((n) => !n.read_at);
    if (!last) return;
    if (heard.current === null) {
      heard.current = last.id; // lo que ya estaba antes de abrir no suena
      return;
    }
    if (heard.current === last.id) return;
    heard.current = last.id;
    if (prefs.sounds) playSound(prefs.sound);
    if (prefs.notifications && 'Notification' in window && Notification.permission === 'granted') new Notification(last.title, { body: last.body });
  }, [notices, prefs]);

  // Los sonidos propios se bajan al abrir Organiza: así la alarma tuya suena al tiro cuando llega su hora.
  useEffect(() => {
    void loadCustomSounds();
  }, []);
  const { userId } = useSpace();
  useEffect(() => {
    void loadSoundLibrary(userId);
  }, [userId]);

  useEffect(() => {
    if (published) scheduleNative(publishedItems, 'elegidas', nightEnd).catch(() => {});
  }, [published, publishedItems, nightEnd]);

  useEffect(() => {
    if (!published) return;
    const tick = () => {
      const now = new Date();
      const min = clockMin(now);
      // Hoy manda el plan del día: lo movido suena a su nueva hora y lo cancelado no suena.
      // La madrugada suena con la columna del día que todavía no termina.
      for (const { item: i } of dueAt(now, nightEnd, itemsOn)) {
        const kind = i.alarm;
        if (kind === 'no') continue;
        const key = `${i.id}:${now.toDateString()}:${min}`;
        if (seen.current.has(key)) continue;
        seen.current.add(key);
        const body = i.alarm_before ? `En ${i.alarm_before} minutos` : `Son las ${i.time}`;
        void notify(`${iconText(i.icon)} ${i.title}`.trim(), body, kind === 'alarma');
        if (kind === 'alarma') setRinging(i);
        else {
          playOnce('notificacion', i.sound);
          countUse(i.sound || getSound('notificacion'));
        }
      }
    };
    tick();
    const t = setInterval(tick, 20_000);
    return () => clearInterval(t);
  }, [published, publishedItems, itemsOn, nightEnd]);

  // La alarma suena en bucle hasta que la cierras (máximo 1 minuto).
  useEffect(() => {
    if (!ringing) return;
    countUse(ringing.sound || getSound('alarma'));
    return playLoop('alarma', ringing.sound);
  }, [ringing]);

  if (!ringing) return null;
  return (
    <BodyPortal>
      <div role="alertdialog" aria-label={ringing.title} className="fixed inset-x-4 top-4 z-[95] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-[#14161b] p-4 shadow-2xl ring-1 ring-amber-400/40">
        <BellRing className="h-5 w-5 shrink-0 text-amber-300" />
        <span className="min-w-0 flex-1"><b className="block truncate font-semibold text-white">{ringing.icon} {ringing.title}</b><span className="text-sm text-zinc-400">Son las {ringing.time}</span></span>
        <button type="button" onClick={() => setRinging(null)} aria-label="Cerrar alarma" className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
      </div>
    </BodyPortal>
  );
};
