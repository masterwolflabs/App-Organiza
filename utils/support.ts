// SOPORTE Fase 1 — shared constants. A support ticket is a chat conversation
// with the Master Finanzas support side (tables support_tickets /
// support_messages, see supabase/schema.sql "2026-09-29, soporte").

import { APP } from '@/app.config';

/**
 * The future Cuenta Maestra (central admin account) that will receive and
 * answer every support conversation. Not built yet: today support replies
 * are just messages with sender_role = 'support'. When it exists, it gets its
 * own RLS policies (or a server role) over support_tickets/support_messages
 * and `assigned_to` starts being filled in.
 */
export const MASTER_SUPPORT_ACCOUNT = {
  key: 'MASTER_SUPPORT_ACCOUNT',
  displayName: `Soporte ${APP.name}`,
} as const;

/** Correo de respaldo, para quien no quiere usar el chat. */
export const SUPPORT_EMAIL = 'masterwolf.labs@gmail.com';

export type SupportCategory = 'problema' | 'duda' | 'error' | 'mejora';
export type SupportStatus = 'abierto' | 'en_revision' | 'resuelto';

export const SUPPORT_CATEGORIES: { key: SupportCategory; label: string; hint: string; emoji: string }[] = [
  { key: 'problema', label: 'Tengo un problema', hint: 'Algo no funciona como esperabas', emoji: '🛠️' },
  { key: 'duda', label: 'Tengo una duda', hint: 'Cómo usar algo de la app', emoji: '💬' },
  { key: 'error', label: 'Reportar un error', hint: 'Viste un fallo o algo roto', emoji: '🐞' },
  { key: 'mejora', label: 'Sugerir una mejora', hint: `Una idea para ${APP.name}`, emoji: '💡' },
];

export const STATUS_LABEL: Record<SupportStatus, string> = { abierto: 'Abierto', en_revision: 'En revisión', resuelto: 'Resuelto' };

export const ticketCode = (n: number) => `#MF-${String(n).padStart(6, '0')}`;

/** Chat conversation id for a ticket (like REAL_DM_PREFIX for real DMs). */
export const SUPPORT_PREFIX = 'support-';

// ── Soporte de las apps (sin asistente de IA) ───────────────────────────────
// Los tickets de todas las apps viven en las mismas tablas que los de Finanzas
// y los responde el equipo en Mente Maestra → Soporte. `context.app` dice de
// qué app vino: cada app muestra solo los suyos.

export interface SupportContext {
  /** Slug de la app donde se creó. */
  app: string;
  /** Lo que ve el equipo en «Función» (ej. "Master Planner · Chat de IA"). */
  feature: string;
  error?: string;
  view?: string;
  userAgent?: string;
  at?: string;
}

export const supportContext = (p: { feature?: string; error?: string } = {}): SupportContext => ({
  app: APP.slug,
  feature: p.feature ? `${APP.name} · ${p.feature}` : APP.name,
  ...(p.error ? { error: p.error } : {}),
  view: (typeof window !== 'undefined' && window.location.hash) || '#inicio',
  userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
  at: new Date().toISOString(),
});

/** ¿El ticket nació en esta app? (los de Finanzas no traen `app`). */
export const isThisApp = (t: { context?: { app?: string } | null }) => t.context?.app === APP.slug;

/**
 * El saludo automático lo escribe la base y promete un asistente que responde
 * «en unos segundos». Aquí responde una persona, así que se muestra otro texto.
 */
export const supportText = (m: { sender_role: string; sender_id?: string | null; text: string }, code: string) =>
  m.sender_role === 'support' && !m.sender_id && m.text.startsWith('¡Hola! Recibimos tu solicitud')
    ? `¡Hola! Recibimos tu solicitud (${code}). Una persona del equipo la va a revisar y te responderá por aquí mismo.`
    : m.text;

/** Respuestas del equipo (no el saludo automático) más nuevas que la última vez que se abrió el ticket. */
export const supportUnread = (msgs: { sender_role: string; sender_id?: string | null; created_at: string }[], seenAt?: string) => {
  const seen = seenAt ? Date.parse(seenAt) : 0;
  return msgs.filter((m) => m.sender_role === 'support' && !!m.sender_id && Date.parse(m.created_at) > seen).length;
};
