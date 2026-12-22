import webpush from 'web-push';
import { admin, isCron } from '@/lib/server/admin';
import { expand, type CalEvent } from '@/components/calendar/model';
import { columnOf, type LocalTime } from '@/components/organiza/nightDay';

/**
 * El reloj de los avisos: lo llama un cron cada minuto. Busca tareas de
 * horarios publicados que tocan ahora, en la zona horaria de cada persona, y
 * avisa a sus teléfonos. `organiza_push_sent` evita repetir.
 */
export const maxDuration = 60;
const KEYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function localNow(zone: string, shift: number): LocalTime {
  const at = new Date(Date.now() + shift * 60_000);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { weekday: KEYS.indexOf(get('weekday')), day: new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(at), time: `${get('hour').replace('24', '00')}:${get('minute')}` };
}

/** Recordatorios de eventos: crea la notificación una sola vez (`ref` única) y la manda a sus teléfonos. */
async function eventReminders(db: ReturnType<typeof admin>) {
  const { data } = await db.from('calendar_events').select('*').neq('reminders', '{}').neq('status', 'cancelado');
  if (!data?.length) return 0;
  const now = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  const events = data as (CalEvent & { reminders: number[] })[];
  const { data: invites } = await db.from('organiza_invites').select('event_id, user_id').eq('status', 'aceptada').in('event_id', events.map((e) => e.id));
  const { data: prefs } = await db.from('organiza_prefs').select('owner_id, reminders');
  const off = new Set((prefs ?? []).filter((p) => !p.reminders).map((p) => p.owner_id as string));
  let sent = 0;
  for (const o of expand(events, now, new Date(now.getTime() + 8 * 864e5))) {
    for (const min of (o.ev as CalEvent & { reminders: number[] }).reminders) {
      if (o.start.getTime() - min * 60_000 !== now.getTime()) continue;
      const people = [o.ev.owner_id, ...(invites ?? []).filter((i) => i.event_id === o.ev.id).map((i) => i.user_id as string)].filter((u) => !off.has(u));
      const body = min >= 1440 ? `En ${Math.round(min / 1440)} días` : min >= 60 ? `En ${Math.round(min / 60)} horas` : `En ${min} minutos`;
      for (const owner of people) {
        const { error } = await db.from('organiza_notifications').insert({ owner_id: owner, kind: 'recordatorio', title: o.ev.title, body, link: '#calendario', ref: `recordatorio:${o.key}:${min}` });
        if (error) continue;
        const { data: subs } = await db.from('organiza_push').select('*').eq('owner_id', owner);
        for (const sub of subs ?? []) {
          try {
            await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify({ title: o.ev.title, body, alarm: false }), { urgency: 'high' });
            sent++;
          } catch (err) {
            const code = (err as { statusCode?: number }).statusCode;
            if (code === 404 || code === 410) await db.from('organiza_push').delete().eq('id', sub.id);
          }
        }
      }
    }
  }
  return sent;
}

export async function POST(request: Request) {
  if (!isCron(request)) return Response.json({ error: 'No autorizado.' }, { status: 401 });
  const { NEXT_PUBLIC_VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv } = process.env;
  if (!pub || !priv) return Response.json({ error: 'Faltan las llaves VAPID.' }, { status: 503 });
  webpush.setVapidDetails('mailto:masterwolf.labs@gmail.com', pub, priv);

  const db = admin();
  const { data: schedules } = await db.from('organiza_schedules').select('id, owner_id, alarms, days').eq('status', 'publicado').neq('alarms', 'ninguna');
  if (!schedules?.length) return Response.json({ sent: 0 });
  const { data: items } = await db.from('organiza_items').select('*').in('schedule_id', schedules.map((s) => s.id));
  const { data: events } = await db.from('calendar_events').select('source_ref, time_zone').eq('source', 'horario').in('source_ref', (items ?? []).map((i) => i.id));
  const zoneOf = new Map((events ?? []).map((e) => [e.source_ref as string, e.time_zone as string]));
  // Lo que cambió solo ese día manda: otro horario, una hora movida o una actividad quitada.
  const { data: plans } = await db.from('organiza_day_plans').select('owner_id, day, schedule_id, moves').gte('day', new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10));
  const planOf = (owner: string, day: string) => (plans ?? []).find((p) => p.owner_id === owner && p.day === day);
  // Hasta cuándo dura la madrugada de cada persona (SQL 60). Sin la columna o sin elegir, el día parte a las 00:00.
  const { data: starts } = await db.from('organiza_prefs').select('owner_id, night_end').in('owner_id', [...new Set(schedules.map((s) => s.owner_id))]);
  const nightOf = new Map((starts ?? []).map((p) => [p.owner_id as string, Number(p.night_end) || 0]));
  let sent = 0;
  for (const s of schedules) {
    for (const i of (items ?? []).filter((x) => x.schedule_id === s.id && (s.days ?? [0, 1, 2, 3, 4, 5, 6]).includes(x.weekday))) {
      const kind = s.alarms === 'todas' && i.alarm === 'no' ? 'notificacion' : i.alarm;
      if (kind === 'no') continue;
      const zone = zoneOf.get(i.id) || 'America/Santiago';
      // La hora a la que empieza lo que se avisa, y la columna del horario a la que pertenece.
      const now = localNow(zone, i.alarm_before);
      const column = columnOf(now, nightOf.get(s.owner_id) ?? 0);
      if (column.weekday !== i.weekday) continue;
      const plan = planOf(s.owner_id, column.day);
      const move = plan?.moves?.[i.id] as { time?: string; off?: boolean } | undefined;
      if (now.time !== (move?.time ?? i.time) || move?.off || (plan?.schedule_id && plan.schedule_id !== s.id)) continue;
      const at = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
      const { error: repeated } = await db.from('organiza_push_sent').insert({ owner_id: s.owner_id, ref: i.id, at });
      if (repeated) continue;
      const { data: subs } = await db.from('organiza_push').select('*').eq('owner_id', s.owner_id);
      const payload = JSON.stringify({ title: `${i.icon} ${i.title}`.trim(), body: i.alarm_before ? `En ${i.alarm_before} minutos` : `Son las ${now.time}`, alarm: kind === 'alarma' });
      for (const sub of subs ?? []) {
        try {
          await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { urgency: 'high' });
          sent++;
        } catch (err) {
          const code = (err as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await db.from('organiza_push').delete().eq('id', sub.id);
        }
      }
    }
  }
  sent += await eventReminders(db);
  return Response.json({ sent });
}
