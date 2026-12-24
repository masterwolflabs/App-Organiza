'use client';

import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';

/**
 * Imágenes con el plan de ChatGPT del equipo (SQL 64 de la nube): se deja el pedido y un ayudante en el Mac de Emanuel
 * (master-wolf-finance/scripts/imagenes-mac) lo crea con Codex y lo sube. Con ese Mac apagado, se usa la API.
 * Mismo archivo en Project y Master Planner: si cambia uno, copiar al otro.
 */
const BUCKET = 'project-stories';
const pathOf = (url: string) => url.match(/\/project-stories\/(ia\/[0-9a-f-]+\.jpg)$/)?.[1] ?? null;

/** null = no es del equipo (no se ofrece); si no, si el Mac está prendido. */
export async function planOnline(): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('img_plan_status');
  return error || !data ? null : Boolean((data as { online: boolean }).online);
}

export async function planImage(prompt: string, editFrom: string | null, alive: () => boolean): Promise<string | null> {
  const { data: id, error } = await supabase.rpc('img_plan_create', { p_prompt: prompt, p_edit_from: editFrom });
  if (error) throw new Error(/fetch|network|load failed/i.test(error.message) ? 'No se pudo conectar. Revisa tu conexión.' : error.message);
  for (;;) {
    await new Promise((r) => setTimeout(r, 2500));
    if (!alive()) return null;
    // Un corte mientras se espera no pierde la imagen: se vuelve a preguntar.
    const { data } = await supabase.rpc('img_plan_get', { p_job: id });
    const j = data as { status: string; path: string | null; error: string | null } | null;
    if (j?.status === 'error') throw new Error(j.error ?? 'No se pudo crear la foto.');
    if (j?.status === 'lista' && j.path) return supabase.storage.from(BUCKET).getPublicUrl(j.path).data.publicUrl;
  }
}

/** Las que se crearon y ya no hacen falta (la elegida se copia al proyecto). */
export async function dropPlanImages(urls: string[]) {
  const paths = urls.map(pathOf).filter((p): p is string => Boolean(p));
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
}

export type ImageSource = 'plan' | 'api';
const SOURCE_KEY = 'mw-imagen-origen';
/** De dónde sale la imagen: lo que se eligió en este equipo, y API si el Mac está apagado o la persona no es del equipo. */
export function useImageSource() {
  /** null = no es del equipo: sin interruptor. */
  const [mac, setMac] = useState<boolean | null>(null);
  const [want, setWant] = useState<ImageSource>('plan');
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    if (localStorage.getItem(SOURCE_KEY) === 'api') setWant('api');
    const ask = () => planOnline().then((v) => open.current && setMac(v), () => {});
    ask();
    const t = setInterval(ask, 15_000);
    return () => {
      open.current = false;
      clearInterval(t);
    };
  }, []);
  const pick = (v: ImageSource) => {
    setWant(v);
    localStorage.setItem(SOURCE_KEY, v);
  };
  return { mac, source: (mac && want === 'plan' ? 'plan' : 'api') as ImageSource, pick, open };
}

export const SourceSwitch: React.FC<{ mac: boolean | null; source: ImageSource; busy?: boolean; onPick: (v: ImageSource) => void }> = ({ mac, source, busy, onPick }) =>
  mac === null ? null : (
    <div>
      <div role="radiogroup" aria-label="De dónde sale la imagen" className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.06] p-1">
        {([['plan', 'Mi plan ChatGPT'], ['api', 'API']] as const).map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={source === k} disabled={busy || (k === 'plan' && !mac)} onClick={() => onPick(k)} className={`rounded-lg py-2 text-xs font-semibold ${source === k ? 'bg-sky-600 text-[#fff]' : 'text-zinc-300 hover:text-white disabled:opacity-40'}`}>
            {label}
          </button>
        ))}
      </div>
      {!mac && <p className="mt-1.5 text-[11px] text-amber-200">El Mac con ChatGPT está apagado, así que por ahora solo está la API.</p>}
    </div>
  );

/** Los mismos estilos de las portadas con API (nube, /api/organiza/cover). */
const COVER_STYLES: Record<string, string> = {
  minecraft: 'estilo Minecraft: mundo hecho de bloques y vóxeles, texturas pixeladas, personaje cúbico',
  realista: 'fotografía realista y cinematográfica, persona exitosa y segura, luz dorada, ambiente aspiracional',
  militar: 'estilo militar táctico: disciplina, ropa de entrenamiento, ambiente de campo, tonos verde oliva y arena',
  anime: 'ilustración estilo anime, colores vivos, líneas limpias',
  animado: 'animación 3D de película familiar, personajes expresivos, luz suave',
  acuarela: 'acuarela suave, pinceladas visibles, colores pastel',
};
export const coverPrompt = (title: string, style: string, change?: string) =>
  change
    ? `Modifica la imagen adjunta, que es la portada de la actividad «${title}»: ${change}. Mantén el mismo estilo, el mismo personaje y la composición salvo lo que se pide cambiar. Formato horizontal 1536x1024. Sin texto, letras ni logos.`
    : `Portada horizontal 1536x1024 para la actividad «${title}». La escena muestra a una persona haciendo esa actividad en un lugar bonito y con buena luz. ${COVER_STYLES[style] ?? COVER_STYLES.realista}. Sin texto, letras ni logos. Composición amplia con el sujeto al centro y aire arriba.`;
