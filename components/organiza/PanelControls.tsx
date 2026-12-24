'use client';

import { ItemIcon } from '@/components/organiza/IconPicker';

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Feather, Lock, Pencil, Play, Plus, RefreshCw, Square, Trash2, X } from 'lucide-react';
import { useAsk, useConfirm } from '@/components/ui/confirm';
import { useSpace } from '@/components/organiza/space';
import { ACCEPT, MAX_SECONDS, deleteCustomSound, loadCustomSounds, renameCustomSound, uploadCustomSound } from '@/components/organiza/customSounds';
import { askNotifications, notifState, type NotifState } from '@/components/organiza/notify';
import { factoryOf, getSound, onCustomSounds, playLoop, playOnce, setSound, soundsOf, tick, type SoundKind } from '@/components/organiza/sounds';
import { arrange, countUse, hiddenCount, hideSound, loadSoundLibrary, onSoundLibrary, restoreSounds } from '@/components/organiza/soundLibrary';
import type { AlarmKind, Flex, Label } from '@/components/organiza/model';
import type { useHorario } from '@/components/organiza/useHorario';

/* ── Rueda (como el temporizador del iPhone, con su clic) ─────────────── */

const ROW = 36;
const pad2 = (n: number) => String(n).padStart(2, '0');

const Wheel: React.FC<{ count: number; value: number; label: (i: number) => string; onChange: (i: number) => void; suffix?: string }> = ({ count, value, label, onChange, suffix }) => {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(value);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = value * ROW;
    // Solo al abrir: después manda el dedo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="relative flex items-center">
      <div
        ref={ref}
        onScroll={(e) => {
          const i = Math.min(count - 1, Math.max(0, Math.round(e.currentTarget.scrollTop / ROW)));
          if (i !== last.current) {
            last.current = i;
            tick();
            onChange(i);
          }
        }}
        className="h-[180px] w-16 snap-y snap-mandatory overflow-y-scroll overscroll-contain py-[72px] text-center"
        style={{ maskImage: 'linear-gradient(transparent, #000 30%, #000 70%, transparent)' }}
      >
        {Array.from({ length: count }, (_, i) => (
          <button key={i} type="button" onClick={() => ref.current?.scrollTo({ top: i * ROW, behavior: 'smooth' })} className={`block h-9 w-full snap-center text-xl font-light tabular-nums transition-colors ${i === value ? 'text-white' : 'text-zinc-500'}`}>{label(i)}</button>
        ))}
      </div>
      {suffix && <span className="pointer-events-none -ml-1 text-xs font-medium text-zinc-400">{suffix}</span>}
    </div>
  );
};

/** Ventanita con las ruedas; se guarda al tocar Listo o afuera. */
const WheelPop: React.FC<{ display: React.ReactNode; onOpen?: () => void; onDone: () => void; children: React.ReactNode }> = ({ display, onOpen, onDone, children }) => {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    onDone();
  };
  return (
    <div className="relative">
      <button type="button" onClick={() => { onOpen?.(); setOpen(true); }} className="w-full rounded-xl bg-white/[0.05] px-3 py-2 text-left text-[15px] font-semibold tabular-nums text-white ring-1 ring-white/10 transition hover:bg-white/[0.08]">{display}</button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={close} />
          <div className="absolute left-0 top-full z-20 mt-1.5 rounded-2xl bg-white/[0.07] p-3 shadow-2xl shadow-black/40 ring-1 ring-white/15 backdrop-blur-2xl backdrop-saturate-150">
            <div className="relative flex items-center justify-center gap-1">
              <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-9 -translate-y-1/2 rounded-lg bg-white/[0.07] ring-1 ring-white/[0.06]" />
              {children}
            </div>
            <button type="button" onClick={close} className="mt-2 w-full rounded-lg bg-white/[0.1] py-1.5 text-sm font-medium text-white ring-1 ring-white/10 hover:bg-white/[0.16]">Listo</button>
          </div>
        </>
      )}
    </div>
  );
};

/** Hora «07:30» con ruedas de hora y minuto. */
export const TimeWheel: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const [h, setH] = useState(Number(value.slice(0, 2)) || 0);
  const [m, setM] = useState(Number(value.slice(3, 5)) || 0);
  const shown = `${pad2(h)}:${pad2(m)}`;
  return (
    <WheelPop display={value} onOpen={() => { setH(Number(value.slice(0, 2)) || 0); setM(Number(value.slice(3, 5)) || 0); }} onDone={() => shown !== value && onChange(shown)}>
      <Wheel count={24} value={h} label={pad2} onChange={setH} />
      <span className="text-xl font-light text-white">:</span>
      <Wheel count={60} value={m} label={pad2} onChange={setM} />
    </WheelPop>
  );
};

export const durationText = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`);

/** Duración con ruedas de horas y minutos. */
export const DurationWheel: React.FC<{ value: number; onChange: (v: number) => void }> = ({ value, onChange }) => {
  const [h, setH] = useState(Math.floor(value / 60));
  const [m, setM] = useState(value % 60);
  return (
    <WheelPop display={durationText(value)} onOpen={() => { setH(Math.floor(value / 60)); setM(value % 60); }} onDone={() => { const v = h * 60 + m; if (v > 0 && v !== value) onChange(v); }}>
      <Wheel count={13} value={h} label={String} onChange={setH} suffix="h" />
      <Wheel count={60} value={m} label={String} onChange={setM} suffix="min" />
    </WheelPop>
  );
};

/* ── Importancia ──────────────────────────────────────────────────────── */

export const LEVELS: { id: Flex; label: string; icon: React.ElementType; color: string; hint: string }[] = [
  { id: 'obligatorio', label: 'No negociable', icon: Lock, color: '#f43f5e', hint: 'Se bloquea en tu horario: no se mueve ni se salta. Si lo corres o lo saltas, la app te lo hace notar. Ej.: dormir, levantarte, entrenar, desayunar bien.' },
  { id: 'flexible', label: 'Modificable', icon: RefreshCw, color: '#f59e0b', hint: 'Se hace sí o sí, pero puede cambiar de hora si el día lo pide. Ej.: almuerzo, estudiar, revisar correos.' },
  { id: 'secundario', label: 'Flexible', icon: Feather, color: '#10b981', hint: 'Suma si alcanza. Si el día se complica, es lo primero que se suelta. Ej.: ver una serie, ordenar el clóset.' },
];

export const Importance: React.FC<{ value: Flex; onChange: (f: Flex) => void }> = ({ value, onChange }) => {
  const at = Math.max(0, LEVELS.findIndex((l) => l.id === value));
  const lv = LEVELS[at];
  const Icon = lv.icon;
  return (
    <div>
      <div className="relative grid grid-cols-3 rounded-2xl bg-white/[0.04] p-1 ring-1 ring-white/10">
        <span aria-hidden className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-xl transition-all duration-300 ease-out" style={{ transform: `translateX(${at * 100}%)`, background: lv.color, boxShadow: `0 6px 20px -6px ${lv.color}` }} />
        {LEVELS.map((l, i) => {
          const I = l.icon;
          return (
            <button key={l.id} type="button" aria-pressed={i === at} data-help={l.hint} onClick={() => onChange(l.id)} className={`relative z-10 flex flex-col items-center gap-0.5 rounded-xl px-2 py-2 text-sm font-semibold transition-colors ${i === at ? 'text-[#fff]' : 'text-zinc-400 hover:text-zinc-200'}`}>
              <I className="h-4 w-4" style={i === at ? undefined : { color: l.color }} />
              {l.label}
            </button>
          );
        })}
      </div>
      <p key={value} className="mt-2 flex gap-2 rounded-xl px-3 py-2 text-xs leading-relaxed text-zinc-300 transition-colors" style={{ background: `${lv.color}14`, boxShadow: `inset 3px 0 0 ${lv.color}` }}>
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: lv.color }} />
        <span>{lv.hint}</span>
      </p>
    </div>
  );
};

/* ── Aviso + sonido ───────────────────────────────────────────────────── */

export const ALARMS: { id: AlarmKind; label: string; hint: string }[] = [
  { id: 'no', label: 'Sin aviso', hint: 'No te avisa' },
  { id: 'notificacion', label: 'Notificación', hint: 'Un aviso suave con un sonido corto' },
  { id: 'alarma', label: 'Alarma', hint: 'Suena en bucle y deja un cartel hasta que lo cierras' },
];

/** Un toque y cambia (sin animación lenta). */
export const AlarmPicker: React.FC<{ value: AlarmKind; onChange: (v: AlarmKind) => void }> = ({ value, onChange }) => (
  <div>
    <div className="flex gap-1 rounded-xl bg-white/[0.05] p-1 ring-1 ring-white/10">
      {ALARMS.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} data-help={o.hint} onPointerDown={() => o.id !== value && onChange(o.id)} onClick={() => o.id !== value && onChange(o.id)} className={`flex-1 rounded-lg px-2 py-1.5 text-sm font-semibold ${o.id === value ? 'bg-white/[0.14] text-white' : 'text-zinc-400 hover:text-zinc-200'}`}>{o.label}</button>
      ))}
    </div>
    <p className="mt-1.5 text-xs text-zinc-500">{ALARMS.find((o) => o.id === value)?.hint}</p>
  </div>
);

/**
 * Lista de sonidos: fila «Sonido ›» que abre la lista. Tocar uno SOLO lo hace sonar; se elige con «Elegir»
 * (Emanuel, 2026-12-23: un sonido nunca queda elegido por escucharlo).
 * Arriba van los sonidos propios de la cuenta (🎵 Tuyo). Con `manage` (Configuración → Sonidos) además se
 * suben, renombran y borran (Daily sonidos-subir-propios, 2026-11-11).
 */
export const SoundList: React.FC<{ kind: SoundKind; manage?: boolean; startOpen?: boolean; /** El sonido de UNA acción (null = el general). Sin esto, se elige el general. */ own?: { value: string | null; onChange: (id: string | null) => void } }> = ({ kind, manage = false, startOpen = false, own }) => {
  const { userId } = useSpace();
  const confirm = useConfirm();
  const ask2 = useAsk();
  const [open, setOpen] = useState(startOpen);
  const [general, setSel] = useState(() => getSound(kind));
  const stop = useRef<(() => void) | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const [, bump] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => setSel(getSound(kind)), [kind]);
  useEffect(() => () => stop.current?.(), []);
  useEffect(() => {
    void loadCustomSounds();
    return onCustomSounds(() => {
      bump((n) => n + 1);
      setSel(getSound(kind));
    });
  }, [kind]);
  // Mi lista (Daily sonidos-elegir-ranking): sin los que eliminé y con los más usados primero.
  useEffect(() => {
    void loadSoundLibrary(userId);
    return onSoundLibrary(() => bump((n) => n + 1));
  }, [userId]);
  const all = soundsOf(kind);
  const list = arrange(all);
  // En una acción: su propio sonido si todavía existe; si no, el general.
  const mine = own?.value && all.some((s) => s.id === own.value) ? own.value : null;
  const sel = own ? mine : general;
  const nameOf = (id: string | null) => all.find((s) => s.id === id)?.label ?? factoryOf(kind)[0].label;
  const removed = hiddenCount(all.map((s) => s.id));
  const factoryDefault = factoryOf(kind)[0].id;
  const [perm, setPerm] = useState<NotifState>('unsupported');
  useEffect(() => setPerm(notifState()), []);
  const ask = async () => setPerm(await askNotifications());
  // ▶ Escuchar: no cambia nada. La alarma suena 6 segundos; tocar el mismo de nuevo lo para.
  const [playing, setPlaying] = useState<string | null>(null);
  const hush = () => {
    stop.current?.();
    stop.current = null;
    setPlaying(null);
  };
  const listen = (id: string) => {
    const again = playing === id;
    hush();
    if (again) return;
    setPlaying(id);
    const done = () => setPlaying((p) => (p === id ? null : p));
    if (kind === 'alarma') {
      const halt = playLoop('alarma', id, 6);
      const t = setTimeout(done, 6000);
      stop.current = () => { clearTimeout(t); halt(); };
    } else stop.current = playOnce('notificacion', id, done);
  };
  const choose = (id: string) => {
    void ask();
    countUse(id);
    if (own) return own.onChange(id);
    setSel(id);
    setSound(kind, id);
  };
  const upload = async (f: File | undefined) => {
    if (!f || !userId) return;
    setErr('');
    setBusy(true);
    const r = await uploadCustomSound(userId, kind, f);
    setBusy(false);
    if (file.current) file.current.value = '';
    if (r.error) return setErr(r.error);
    if (r.id) listen(r.id); // recién subido: suena; se elige con «Elegir»
  };
  const rename = async (id: string, label: string) => {
    const n = await ask2({ title: 'Cambiar el nombre del sonido', input: { label: 'Nombre', placeholder: label }, confirmLabel: 'Guardar' });
    if (n?.trim()) await renameCustomSound(id, n);
  };
  const remove = async (id: string, label: string) => {
    if (!(await confirm({ title: `¿Borrar «${label}»?`, message: 'Se borra de tu cuenta en todos tus dispositivos.', confirmLabel: 'Borrar', tone: 'danger' }))) return;
    hush();
    await deleteCustomSound(id);
  };
  const hide = async (id: string) => {
    if (!(await confirm({ title: '¿Seguro que quieres eliminar este sonido?', message: 'Sale de TU lista (no de la de los demás). Lo puedes restaurar abajo, en «Restaurar eliminados».', confirmLabel: 'Sí, eliminar', tone: 'danger' }))) return;
    hush();
    hideSound(id);
    if (mine === id) own?.onChange(null);
    // Si era el elegido, queda el primero de tu lista.
    if (general === id) {
      const next = arrange(soundsOf(kind))[0]?.id ?? factoryDefault;
      setSel(next);
      setSound(kind, next);
    }
  };
  return (
    <div className="overflow-hidden rounded-xl bg-white/[0.04] ring-1 ring-white/10">
      <button type="button" onClick={() => { setOpen((v) => !v); if (open) hush(); }} className="flex w-full items-center justify-between px-3 py-2.5 text-sm">
        <span className="font-semibold text-white">{own ? 'Sonido de esta acción' : kind === 'alarma' ? 'Sonido de alarma' : 'Sonido de notificación'}</span>
        <span className="flex items-center gap-1 text-zinc-400">{own && !mine ? `El general · ${nameOf(general)}` : nameOf(sel)}<ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} /></span>
      </button>
      {open && (
        <ul className="border-t border-white/10">
          {manage && (
            <li>
              <input ref={file} type="file" accept={ACCEPT} className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
              <button type="button" disabled={busy || !userId} onClick={() => file.current?.click()} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold text-sky-300 hover:bg-white/[0.05] disabled:opacity-50">
                {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} {busy ? 'Subiendo…' : 'Subir mi sonido'}
                <span className="ml-auto text-[11px] font-normal text-zinc-500">MP3, M4A o WAV · hasta 5 MB · {MAX_SECONDS[kind]} s</span>
              </button>
              {err && <p className="px-3 pb-2 text-xs text-rose-300">{err}</p>}
            </li>
          )}
          {own && (
            <li className={`flex items-center ${mine ? '' : 'bg-sky-500/10'}`}>
              <button type="button" onClick={() => listen(general)} aria-label={`${playing === general ? 'Parar' : 'Escuchar'} el general`} className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left text-sm text-zinc-200 hover:bg-white/[0.05]">
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ring-1 ${playing === general ? 'bg-sky-600 text-[#fff] ring-sky-500' : 'text-zinc-300 ring-white/15'}`}>{playing === general ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3 fill-current" />}</span>
                <span className="min-w-0"><b className="block font-semibold text-white">Usar el general</b><span className="block truncate text-xs text-zinc-500">{nameOf(general)} · se cambia en Ajustes</span></span>
              </button>
              {mine ? (
                <button type="button" onClick={() => own.onChange(null)} aria-label="Elegir el general" className="mx-1.5 shrink-0 rounded-full px-3 py-1 text-xs font-semibold text-zinc-200 ring-1 ring-white/15 hover:bg-white/10 hover:text-white">Elegir</button>
              ) : (
                <span className="mx-1.5 inline-flex shrink-0 items-center gap-1 px-1.5 text-xs font-semibold text-sky-300"><Check className="h-3.5 w-3.5" /> Elegido</span>
              )}
            </li>
          )}
          {list.map((s, i) => (
            <li key={s.id} className={`flex items-center ${i || manage || own ? 'border-t border-white/[0.06]' : ''} ${sel === s.id ? 'bg-sky-500/10' : ''}`}>
              <button type="button" onClick={() => listen(s.id)} aria-label={`${playing === s.id ? 'Parar' : 'Escuchar'} ${s.label}`} className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left text-sm text-zinc-200 hover:bg-white/[0.05]">
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ring-1 ${playing === s.id ? 'bg-sky-600 text-[#fff] ring-sky-500' : 'text-zinc-300 ring-white/15'}`}>{playing === s.id ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3 fill-current" />}</span>
                <span className="truncate">{s.label}</span>
                {s.custom && <span className="shrink-0 rounded-full bg-sky-500/15 px-1.5 text-[10px] font-semibold text-sky-200">🎵 Tuyo</span>}
                {s.team && <span className="shrink-0 rounded-full bg-violet-500/15 px-1.5 text-[10px] font-semibold text-violet-200" data-help="Sonido del equipo Master Wolf (Epidemic Sound)">🎧 Equipo</span>}
                {s.id === factoryDefault && <span className="ml-auto hidden shrink-0 text-xs text-zinc-500 sm:inline">Predeterminado</span>}
              </button>
              {sel === s.id ? (
                <span className="mx-1.5 inline-flex shrink-0 items-center gap-1 px-1.5 text-xs font-semibold text-sky-300"><Check className="h-3.5 w-3.5" /> Elegido</span>
              ) : (
                <button type="button" onClick={() => choose(s.id)} aria-label={`Elegir ${s.label}`} className="mx-1.5 shrink-0 rounded-full px-3 py-1 text-xs font-semibold text-zinc-200 ring-1 ring-white/15 hover:bg-white/10 hover:text-white">Elegir</button>
              )}
              {manage && s.custom && (
                <span className="flex shrink-0 items-center pr-1.5">
                  <button type="button" aria-label="Cambiar nombre" data-help="Cambiar nombre" onClick={() => void rename(s.id, s.label)} className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-200"><Pencil className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label="Borrar sonido" data-help="Borrar este sonido" onClick={() => void remove(s.id, s.label)} className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-rose-300"><Trash2 className="h-3.5 w-3.5" /></button>
                </span>
              )}
              {list.length > 1 && !(manage && s.custom) && (
                <button type="button" aria-label="Eliminar de mi lista" data-help="Eliminar de mi lista" onClick={() => void hide(s.id)} className="mr-1.5 shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-white/10 hover:text-rose-300"><X className="h-3.5 w-3.5" /></button>
              )}
            </li>
          ))}
          {removed > 0 && (
            <li className="border-t border-white/10">
              <button type="button" onClick={() => restoreSounds(all.map((s) => s.id))} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-zinc-300 hover:bg-white/[0.05]">
                <RefreshCw className="h-3.5 w-3.5" /> Restaurar eliminados ({removed})
              </button>
            </li>
          )}
          <li className="border-t border-white/10 px-3 py-2 text-[11px] leading-relaxed text-zinc-500">
            Los que más usas salen primero. {own ? 'Este sonido es solo de esta acción y queda en tu cuenta.' : 'La elección se guarda en este dispositivo; tu lista y tus sonidos subidos, en tu cuenta.'}
            {manage && ' Con Master Planner cerrada, la notificación del sistema suena con el sonido del teléfono o del computador: los tuyos suenan con Master Planner abierta.'}
          </li>
        </ul>
      )}
      {/* La notificación del navegador (además del sonido): hay que darle permiso una vez. */}
      {perm === 'default' && (
        <button type="button" onClick={() => void ask()} className="flex w-full items-center gap-2 border-t border-white/10 px-3 py-2.5 text-left text-sm font-semibold text-sky-300 hover:bg-white/[0.05]">
          🔔 Activar notificaciones del navegador
        </button>
      )}
      {perm === 'denied' && (
        <p className="border-t border-white/10 px-3 py-2.5 text-xs text-amber-300">🔕 El navegador tiene bloqueadas las notificaciones de Master Planner. Toca el 🔒 junto a la dirección (arriba) → Notificaciones → Permitir.</p>
      )}
    </div>
  );
};

/* ── Categorías ───────────────────────────────────────────────────────── */

const COLORS = ['#f59e0b', '#22c55e', '#38bdf8', '#a78bfa', '#f472b6', '#ef4444', '#94a3b8'];
const SUGGESTED = [
  { icon: '🧘', name: 'Personal', color: '#22c55e' },
  { icon: '❤️', name: 'Salud', color: '#ef4444' },
  { icon: '💼', name: 'Trabajo', color: '#38bdf8' },
  { icon: '🏠', name: 'Hogar', color: '#f59e0b' },
  { icon: '📚', name: 'Aprender', color: '#a78bfa' },
  { icon: '👨‍👩‍👧', name: 'Familia y amigos', color: '#f472b6' },
];
const HOLD_MS = 2000;

/**
 * Categorías propias con emoji y color (son las etiquetas del Horario: también filtran y pintan la semana).
 * Clic derecho → borrar. Mantener presionado 2 s → tiritan: × para borrar y arrastrar para ordenar.
 */
export const Categories: React.FC<{ h: ReturnType<typeof useHorario>; value: string | null; onChange: (id: string | null) => void }> = ({ h, value, onChange }) => {
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [icon, setIcon] = useState('✨');
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[0]);
  const [drag, setDrag] = useState<string | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const labels = [...h.labels].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));

  const create = async (n: string, c: string, i: string) => {
    const made = await h.ensureLabel(n, c, i);
    if (made) onChange(made.id);
  };
  const remove = async (l: Label) => {
    setMenu(null);
    if (await confirm({ title: `¿Borrar la categoría «${l.name}»?`, message: 'Las acciones que la tenían quedan sin categoría.', confirmLabel: 'Borrar', tone: 'danger' })) await h.removeLabel(l.id);
  };
  const drop = async (target: string) => {
    if (!drag || drag === target) return;
    const ids = labels.map((l) => l.id).filter((id) => id !== drag);
    ids.splice(ids.indexOf(target), 0, drag);
    setDrag(null);
    await h.orderLabels(ids);
  };
  const missing = SUGGESTED.filter((x) => !h.labels.some((l) => l.name === x.name));

  return (
    <div className="space-y-2">
      <style>{'@keyframes mw-jiggle{0%,100%{transform:rotate(-2deg)}50%{transform:rotate(2deg)}}'}</style>
      <div className="flex flex-wrap gap-1.5">
        {labels.map((l, i) => {
          const on = l.id === value;
          return (
            <span key={l.id} className="relative" style={editing ? { animation: `mw-jiggle .28s ease-in-out ${i % 2 ? '.14s' : '0s'} infinite` } : undefined}>
              <button
                type="button"
                aria-pressed={on}
                draggable={editing}
                onDragStart={() => setDrag(l.id)}
                onDragOver={(e) => editing && e.preventDefault()}
                onDrop={() => drop(l.id)}
                onContextMenu={(e) => { e.preventDefault(); setMenu({ id: l.id, x: e.clientX, y: e.clientY }); }}
                onPointerDown={() => { held.current = false; clearTimeout(hold.current); hold.current = setTimeout(() => { held.current = true; setEditing(true); }, HOLD_MS); }}
                onPointerUp={() => clearTimeout(hold.current)}
                onPointerLeave={() => clearTimeout(hold.current)}
                onClick={() => { if (held.current || editing) return; onChange(on ? null : l.id); }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-white/10 transition ${editing ? 'cursor-grab' : ''} ${drag === l.id ? 'opacity-40' : ''}`}
                style={{ background: on ? `${l.color}33` : `${l.color}12`, boxShadow: on ? `inset 0 0 0 1.5px ${l.color}` : undefined }}
              >
                <span aria-hidden>{l.icon ? <ItemIcon value={l.icon} /> : '•'}</span>
                <span className={on ? 'text-white' : 'text-zinc-300'}>{l.name}</span>
              </button>
              {editing && (
                <button type="button" aria-label={`Borrar ${l.name}`} onClick={() => remove(l)} className="absolute -left-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-zinc-700 text-[#fff] ring-2 ring-[#14161b] hover:bg-rose-500"><X className="h-3 w-3" /></button>
              )}
            </span>
          );
        })}
        {editing ? (
          <button type="button" onClick={() => setEditing(false)} className="rounded-full bg-sky-600 px-3 py-1.5 text-sm font-semibold text-[#fff] hover:bg-sky-500">Listo</button>
        ) : (
          <button type="button" onClick={() => setAdding((v) => !v)} className="inline-flex items-center gap-1 rounded-full border border-dashed border-white/20 px-3 py-1.5 text-sm font-semibold text-sky-300 hover:bg-white/[0.05]"><Plus className="h-3.5 w-3.5" /> Nueva</button>
        )}
      </div>
      {editing && <p className="text-xs text-zinc-500">Arrastra para ordenar (lo de más arriba es lo que más cuidas) · toca la × para borrar.</p>}
      {!editing && missing.length > 0 && h.labels.length < 4 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-zinc-500">Ideas:</span>
          {missing.map((x) => (
            <button key={x.name} type="button" onClick={() => create(x.name, x.color, x.icon)} className="rounded-full px-2 py-0.5 text-xs text-zinc-400 ring-1 ring-white/10 hover:bg-white/[0.05] hover:text-zinc-200">{x.icon} {x.name}</button>
          ))}
        </div>
      )}
      {adding && !editing && (
        <form className="flex flex-wrap items-center gap-2 rounded-xl bg-white/[0.03] p-2.5 ring-1 ring-white/10" onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; await create(name.trim(), color, icon); setName(''); setAdding(false); }}>
          <input value={icon} onChange={(e) => setIcon(e.target.value)} maxLength={4} aria-label="Emoji" className="w-11 rounded-lg bg-white/[0.05] py-1 text-center text-lg outline-none ring-1 ring-white/10" />
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="Nombre de la categoría" className="min-w-0 flex-1 rounded-lg bg-white/[0.05] px-2.5 py-1.5 text-sm text-white outline-none ring-1 ring-white/10" />
          <div className="flex gap-1">{COLORS.map((c) => <button key={c} type="button" aria-label={`Color ${c}`} onClick={() => setColor(c)} className={`h-5 w-5 rounded-full ${color === c ? 'ring-2 ring-white' : ''}`} style={{ background: c }} />)}</div>
          <button type="submit" className="rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-semibold text-[#fff] hover:bg-sky-500">Crear</button>
        </form>
      )}
      {menu && (
        <>
          <div className="fixed inset-0 z-[95]" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
          <div className="fixed z-[96] w-52 rounded-xl bg-[#1b1e24] p-1 shadow-2xl ring-1 ring-white/10" style={{ left: Math.min(menu.x, window.innerWidth - 216), top: menu.y }}>
            <button type="button" onClick={() => { setMenu(null); setEditing(true); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-zinc-200 hover:bg-white/[0.06]">↕️ Ordenar categorías</button>
            <button type="button" onClick={() => { const l = h.labels.find((x) => x.id === menu.id); if (l) remove(l); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-rose-300 hover:bg-rose-500/10"><Trash2 className="h-4 w-4" /> Borrar</button>
          </div>
        </>
      )}
    </div>
  );
};

/* ── Emoji de la acción ───────────────────────────────────────────────── */

const EMOJI_SETS: { label: string; list: string[] }[] = [
  { label: 'Rutina', list: ['🌅', '😴', '🚿', '🪥', '🛏️', '☕', '🍳', '🍽️', '💧', '💊', '🧹', '🧺'] },
  { label: 'Cuerpo', list: ['🏋️', '🏃', '🚶', '🚴', '🏊', '🧘', '⚽', '🥊', '🤸', '🥗', '🍎', '❤️'] },
  { label: 'Mente', list: ['📖', '📚', '✍️', '🙏', '🧠', '🎯', '🗓️', '📝', '🎧', '🎵', '🎨', '✨'] },
  { label: 'Trabajo', list: ['💼', '💻', '📧', '👥', '📞', '📊', '💰', '🚀', '🛠️', '📦', '🏢', '🔥'] },
  { label: 'Vida', list: ['👨‍👩‍👧', '🫂', '🐶', '🛒', '🚗', '✈️', '📺', '🎮', '🌳', '🏖️', '🎉', '⭐'] },
];

/** Botón con el emoji de la acción; al tocarlo, un menú para elegir otro (o escribir cualquiera). */
export const EmojiPicker: React.FC<{ value: string; onChange: (e: string) => void }> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [own, setOwn] = useState('');
  const pick = (e: string) => {
    onChange(e);
    setOpen(false);
  };
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label="Cambiar emoji" data-help="Cambiar emoji" className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/[0.05] text-2xl ring-1 ring-white/10 transition hover:bg-white/[0.09]">{value}</button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full z-20 mt-1.5 w-72 space-y-2 rounded-2xl bg-[#1b1e24]/95 p-3 shadow-2xl ring-1 ring-white/10 backdrop-blur-xl">
            {EMOJI_SETS.map((g) => (
              <div key={g.label}>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{g.label}</p>
                <div className="grid grid-cols-6 gap-0.5">
                  {g.list.map((e) => (
                    <button key={e} type="button" onClick={() => pick(e)} className={`rounded-lg py-1 text-xl hover:bg-white/[0.08] ${e === value ? 'bg-white/[0.1]' : ''}`}>{e}</button>
                  ))}
                </div>
              </div>
            ))}
            <form className="flex gap-1.5 border-t border-white/10 pt-2" onSubmit={(e) => { e.preventDefault(); if (own.trim()) pick(own.trim()); }}>
              <input value={own} onChange={(e) => setOwn(e.target.value)} maxLength={8} placeholder="O escribe uno 😊" className="min-w-0 flex-1 rounded-lg bg-white/[0.05] px-2 py-1 text-sm text-white outline-none ring-1 ring-white/10" />
              <button type="submit" className="rounded-lg bg-white/[0.1] px-2.5 text-sm font-medium text-white hover:bg-white/[0.16]">Usar</button>
            </form>
          </div>
        </>
      )}
    </div>
  );
};
