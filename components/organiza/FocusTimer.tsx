'use client';

import { ItemIcon } from '@/components/organiza/IconPicker';
import React, { useEffect, useState } from 'react';
import { Check, FastForward, Pause, Play, Rewind, TriangleAlert, X } from 'lucide-react';
import { desktop } from '@/lib/desktop';
import { SleepLog } from '@/components/organiza/SleepLog';
import { BodyPortal } from '@/components/ui/BodyPortal';
import { YouTubeList, parseYouTube } from '@/components/organiza/YouTubeList';
import { coverCss, honesty, refOf, stepPlan, type Item, type Video } from '@/components/organiza/model';
import { dayISO } from '@/components/organiza/useDayStart';
import { useConfirm } from '@/components/ui/confirm';
import type { useChecks } from '@/components/organiza/useHorario';

/** 0:42 · 12:05 · 6:59:42 (con horas cuando pasa de 60 min, Emanuel 2026-11-10: nada de «419:42»). */
const mmss = (s: number) => {
  const a = Math.abs(s);
  const h = Math.floor(a / 3600);
  const m = Math.floor((a % 3600) / 60);
  const ss = String(a % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

/**
 * El focus abierto ahora (sea cual sea quien lo abrió). AutoFocus lo mira para cambiarlo a la hora de la
 * siguiente acción y le avisa con el evento `organiza:focus-switch` (detail = id de la nueva acción).
 */
export let openFocus: Item | null = null;
/** Cuándo se abrió el focus que está abierto (el horario solo lo cambia por una acción que EMPIECE después). */
export let openFocusAt = 0;
export const FOCUS_SWITCH = 'organiza:focus-switch';

/**
 * Modo focus (Emanuel, 2026-11-03): la acción a pantalla completa con su tiempo. Si tiene Paso a paso,
 * los pasos aparecen de a uno con el tiempo repartido entre ellos; la barra muestra lo que pasó y lo
 * que queda, y si te atrasas sale «¡Apúrate!». Si tiene Lista de YouTube, suena sola.
 */
export const FocusTimer: React.FC<{ item: Item; checks: ReturnType<typeof useChecks>; onDone: () => void; onClose: () => void }> = ({ item, checks, onDone, onClose }) => {
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(true);
  // Adelantar / retroceder (para probar): el reloj salta y la música lo sigue.
  const [seek, setSeek] = useState<{ t: number; n: number }>();
  const jump = (d: number) => {
    const t = Math.max(0, elapsed + d);
    setElapsed(t);
    setSeek((x) => ({ t, n: (x?.n ?? 0) + 1 }));
  };
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  const today = dayISO();
  const check = checks.checks.find((c) => c.ref === refOf(item.title) && c.day === today);
  const stepsModule = item.modules.find((m) => m.type === 'habitos');
  const steps = stepsModule?.habits ?? [];
  // Cada paso con su tiempo (Emanuel, 2026-11-16); los sin tiempo se reparten lo que queda.
  const { secs, total } = stepPlan(steps, stepsModule?.stepMinutes, item.minutes * 60);
  const ends = secs.reduce<number[]>((a, x) => [...a, (a[a.length - 1] ?? 0) + x], []);
  const done = check?.value.habits ?? [];
  const music = item.modules.find((m) => m.type === 'youtube');
  const videos = item.modules.filter((m) => m.type === 'youtube').flatMap((m) => m.videos ?? []);
  // ⏭️ «Seguir donde quedé» (Emanuel, 2026-11-16): esos videos suenan hoy lo que dura su desde–hasta, desde
  // donde quedaste la última vez (el registro más reciente de esta acción). Se arma una vez al abrir el focus.
  // Con qué se recuerda cada uno: el video de YouTube o, si es un audio tuyo sin video, ese audio.
  // (Los podcasts de Spotify los continúa Spotify solo.)
  const resumeKey = (v?: Video) => (v?.resume ? parseYouTube(v.url)?.video ?? v.audio ?? null : null);
  const [playlist] = useState(() =>
    videos.map((v) => {
      const key = resumeKey(v);
      if (!key) return v;
      const base = v.from ?? 0;
      const span = Math.max(30, (v.to ?? base + 600) - base);
      const last = checks.checks
        .filter((c) => c.ref === refOf(item.title) && typeof c.value.music?.[key] === 'number')
        .sort((a, b) => b.day.localeCompare(a.day))[0]?.value.music?.[key];
      const start = last ?? base;
      return { ...v, from: start, to: start + span };
    }),
  );
  // Dónde va cada uno ahora (lo que suena manda, aunque hayas adelantado o retrocedido).
  const pos = React.useRef<Record<string, number>>({});
  const onProgress = (i: number, sec: number, dur: number) => {
    const v = videos[i];
    const key = resumeKey(v);
    if (!key) return;
    // Llegó al final del video: mañana parte otra vez desde el inicio.
    pos.current[key] = dur && sec >= dur - 3 ? (v.from ?? 0) : Math.floor(sec);
  };
  const withMusic = (value: Record<string, unknown> = {}) =>
    Object.keys(pos.current).length ? { ...value, music: { ...((value.music as Record<string, number>) ?? {}), ...pos.current } } : value;
  const current = steps.findIndex((s) => !done.includes(s));
  const allDone = steps.length > 0 && current === -1;

  const left = total - elapsed;
  const late = left < 0 || (current >= 0 && elapsed > (ends[current] ?? total));
  // Al marcar el último paso, la acción queda hecha sola (sin preguntar: si hiciste todo, lo hiciste).
  const mark = (s: string) => {
    const next = done.includes(s) ? done.filter((x) => x !== s) : [...done, s];
    const complete = steps.length > 0 && steps.every((x) => next.includes(x));
    checks.mark(item.title, today, complete || (check?.done ?? false), withMusic({ ...check?.value, started: true, habits: next }));
  };
  const confirm = useConfirm();
  // Cada 30 s queda guardado dónde va la mentoría (si se cierra la pestaña, mañana sigue casi desde ahí).
  const saveRef = React.useRef<() => void>(() => {});
  saveRef.current = () => {
    if (!Object.keys(pos.current).length) return;
    const c = checks.checks.find((x) => x.ref === refOf(item.title) && x.day === today);
    void checks.mark(item.title, today, c?.done ?? false, withMusic({ ...c?.value, started: true }));
  };
  useEffect(() => {
    const t = setInterval(() => saveRef.current(), 30_000);
    return () => clearInterval(t);
  }, []);
  // Salir sin terminar deja la acción «en curso» (si no estaba hecha).
  const leave = () => {
    if (!check?.done || Object.keys(pos.current).length) checks.mark(item.title, today, check?.done ?? false, withMusic({ ...check?.value, started: true }));
    onClose();
  };
  // «Terminé»: con todo el paso a paso hecho, directo; si faltan pasos, pide honestidad.
  const finish = async () => {
    if (!allDone && !check?.done && !(await confirm({ title: '¿Seguro que lo terminaste?', message: honesty(), confirmLabel: 'Sí, lo hice' }))) return;
    checks.mark(item.title, today, true, withMusic({ ...check?.value, started: true }));
    onDone();
  };

  // El horario manda (Emanuel, 2026-11-10): llegó la hora de otra acción → este focus se cierra solo,
  // aunque su tiempo no haya llegado a cero (queda «en curso» si no lo marcaste hecho).
  const leaveRef = React.useRef(leave);
  leaveRef.current = leave;
  // App de Mac: el focus trae la ventana al frente y la deja encima de todo mientras está abierto.
  useEffect(() => {
    void desktop.focusMode(true);
    return () => void desktop.focusMode(false);
  }, []);
  useEffect(() => {
    openFocus = item;
    openFocusAt = Date.now();
    const onSwitch = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== item.id) leaveRef.current();
    };
    window.addEventListener(FOCUS_SWITCH, onSwitch);
    return () => {
      window.removeEventListener(FOCUS_SWITCH, onSwitch);
      if (openFocus?.id === item.id) openFocus = null;
    };
  }, [item]);

  return (
    <BodyPortal>
      <div role="dialog" aria-label={`Focus: ${item.title}`} className="theme-fixed fixed inset-0 z-[96] flex flex-col items-center overflow-y-auto bg-[#09090b] p-6 text-center">
        <div className="pointer-events-none fixed inset-0 opacity-25" style={coverCss(item.cover_url)} />
        {late && !allDone && <div className="pointer-events-none fixed inset-0 animate-pulse bg-rose-600/20" />}
        <button type="button" onClick={leave} aria-label="Salir del modo focus" className="absolute right-4 top-4 z-10 rounded-lg p-2 text-zinc-300 hover:bg-white/10"><X className="h-5 w-5" /></button>

        <div className="relative my-auto w-full max-w-md py-10">
          <p className="text-lg text-zinc-300"><ItemIcon value={item.icon} /> {item.title}</p>
          <p className={`mt-2 font-display text-7xl font-semibold tabular-nums sm:text-8xl ${left < 0 ? 'text-rose-400' : 'text-[#fff]'}`}>{left < 0 ? '+' : ''}{mmss(left)}</p>

          {/* Barra: lo que pasó (adelante) y lo que queda; marcas donde termina cada paso. */}
          <div className="mt-5">
            <div className="relative h-2 overflow-hidden rounded-full bg-white/10">
              <div className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${late ? 'bg-rose-500' : 'bg-emerald-400'}`} style={{ width: `${Math.min(100, (elapsed / total) * 100)}%` }} />
              {ends.slice(0, -1).map((at, i) => <span key={i} className="absolute inset-y-0 w-px bg-white/30" style={{ left: `${(at / total) * 100}%` }} />)}
            </div>
            <div className="mt-1.5 flex justify-between text-xs tabular-nums text-zinc-400">
              <span>Llevas {mmss(elapsed)}</span>
              <span>{left >= 0 ? `Quedan ${mmss(left)}` : `Te pasaste ${mmss(left)}`}</span>
            </div>
          </div>

          {late && !allDone && (
            <p role="alert" className="mx-auto mt-4 inline-flex items-center gap-2 rounded-xl bg-rose-500/20 px-3 py-2 text-sm font-semibold text-rose-200 ring-1 ring-rose-400/50">
              <TriangleAlert className="h-4 w-4" /> {left < 0 ? '¡Se acabó el tiempo! Apúrate' : `¡Apúrate! Vas atrasado en «${steps[current]}»`}
            </p>
          )}

          {steps.length > 0 && (
            <div className="mt-6 space-y-2 text-left">
              {steps.map((s, i) => {
                const isDone = done.includes(s);
                const isNow = i === current;
                const ahead = current >= 0 && i > current;
                if (ahead && i > current + 2) return null;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => mark(s)}
                    className={`flex w-full items-center gap-3 rounded-2xl px-4 transition-all duration-300 ${isNow ? 'bg-white/15 py-4 ring-2 ring-white/40 backdrop-blur' : isDone ? 'bg-white/[0.04] py-2 opacity-60' : 'bg-white/[0.04] py-2.5'}`}
                    style={ahead ? { opacity: 0.55 - (i - current - 1) * 0.2, transform: `scale(${1 - (i - current) * 0.03})` } : undefined}
                  >
                    <span className={`flex shrink-0 items-center justify-center rounded-full ring-2 ${isNow ? 'h-8 w-8 ring-white' : 'h-6 w-6 ring-white/40'} ${isDone ? 'bg-emerald-500 ring-emerald-400' : ''}`}>{isDone && <Check className="h-4 w-4 text-[#fff]" />}</span>
                    <span className={`min-w-0 flex-1 ${isNow ? 'text-lg font-semibold text-[#fff]' : 'text-sm text-zinc-300'} ${isDone ? 'line-through' : ''}`}>{s}</span>
                    <span className="text-xs tabular-nums text-zinc-400">{mmss(Math.round(secs[i] ?? 0))}</span>
                  </button>
                );
              })}
              {allDone && <p className="pt-2 text-center text-lg font-semibold text-emerald-300">🎉 ¡Todo hecho!</p>}
            </div>
          )}

          <div className="mt-6 flex items-center justify-center gap-1.5">
            {[[-60, '−1 min'], [-10, '−10 s'], [10, '+10 s'], [60, '+1 min']].map(([d, label]) => (
              <button key={label} type="button" onClick={() => jump(d as number)} className="inline-flex items-center gap-1 rounded-lg bg-white/[0.08] px-2.5 py-1.5 text-xs font-semibold tabular-nums text-zinc-200 ring-1 ring-white/10 hover:bg-white/[0.14]">
                {(d as number) < 0 ? <Rewind className="h-3.5 w-3.5" /> : <FastForward className="h-3.5 w-3.5" />} {label}
              </button>
            ))}
          </div>
          <div className="mt-4 flex justify-center gap-3">
            <button type="button" onClick={() => setRunning((v) => !v)} className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 font-semibold text-[#fff] hover:bg-white/15">{running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} {running ? 'Pausar' : 'Seguir'}</button>
            <button type="button" onClick={finish} className={`rounded-xl px-4 py-2 font-semibold text-[#09090b] hover:bg-emerald-400 ${allDone ? 'animate-pulse bg-emerald-400' : 'bg-emerald-500'}`}>Terminé</button>
          </div>
          {videos.length > 0 && (
            <div className="relative mx-auto mt-5 max-w-md">
              <YouTubeList videos={playlist} onProgress={onProgress} crossfade={music?.crossfade ?? 0} loopAll={music?.loopAll ?? false} paused={!running} seek={seek} volume={music?.volume ?? 100} />
            </div>
          )}
          {/* 😴 «¿Cómo dormiste?» en el focus de la mañana (Daily dormir-detectado): queda en la tarea Dormir. */}
          {/levantar/i.test(item.title) && (
            <details className="mx-auto mt-5 max-w-md rounded-2xl bg-white/[0.05] p-3 text-left ring-1 ring-white/10" open>
              <summary className="cursor-pointer text-sm font-semibold text-white">😴 ¿Cómo dormiste? <span className="font-normal text-zinc-400">· 1 minuto</span></summary>
              <div className="mt-3">
                <SleepLog checks={checks} compact />
              </div>
            </details>
          )}
        </div>


      </div>
    </BodyPortal>
  );
};
