'use client';

import { supabase } from '@/lib/supabaseClient';

// Where a user's uploads live. Every file anyone uploads to Master Finanzas
// goes under their own uid folder in one of these private/public buckets —
// that folder IS the account's storage. (Master Wolf shared files live under
// 'mw/' in "documents" and belong to the company, not to a person.)
//   documents/<uid>/…              imported ledgers (photo/PDF)
//   documents/<uid>/movements/…    comprobantes
//   documents/<uid>/notes/…        note pictures & attachments
//   documents/<uid>/ai/files|audio IA attachments & voice
//   avatars/<uid>/…                profile photo
//   community-audio/<uid>/…        chat voice messages
const SOURCES = ['documents', 'avatars', 'community-audio'] as const;

export interface StoredFile {
  bucket: string;
  path: string;
  size: number;
  mime: string;
  createdAt: string;
}

export type FileKind = 'image' | 'pdf' | 'audio' | 'other';
export const KIND_LABEL: Record<FileKind, string> = { image: 'Imágenes', pdf: 'PDFs', audio: 'Audios', other: 'Otros documentos' };

export function kindOfFile(f: StoredFile): FileKind {
  if (f.mime.startsWith('image/')) return 'image';
  if (f.mime === 'application/pdf' || f.path.toLowerCase().endsWith('.pdf')) return 'pdf';
  if (f.mime.startsWith('audio/') || /\.(webm|ogg|m4a|mp3|wav)$/i.test(f.path)) return 'audio';
  return 'other';
}

/** Which part of the app a file came from, read from its folder. */
export function originOf(f: StoredFile): string {
  if (f.bucket === 'avatars') return 'Foto de perfil';
  if (f.bucket === 'community-audio') return 'Mensajes de voz del chat';
  if (f.path.includes('/movements/')) return 'Comprobantes';
  if (f.path.includes('/notes/')) return 'Notas';
  if (f.path.includes('/ai/')) return 'Asistente IA';
  return 'Documentos importados';
}

async function walk(bucket: string, prefix: string, out: StoredFile[], depth: number) {
  const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: 1000 });
  // Un corte de internet no es «no hay archivos»: que la pantalla lo diga.
  if (error || !data) throw error ?? new Error('storage');
  for (const item of data) {
    const path = `${prefix}/${item.name}`;
    // Folders come back without an id.
    if (!item.id) {
      if (depth < 5) await walk(bucket, path, out, depth + 1);
      continue;
    }
    if (item.name === '.emptyFolderPlaceholder') continue;
    const meta = (item.metadata ?? {}) as { size?: number; mimetype?: string };
    out.push({ bucket, path, size: Number(meta.size) || 0, mime: meta.mimetype ?? '', createdAt: item.created_at ?? '' });
  }
}

/** Every file stored under the user's own folders (RLS limits it to what they can read). */
export async function listUserFiles(userId: string): Promise<StoredFile[]> {
  const out: StoredFile[] = [];
  await Promise.all(SOURCES.map((b) => walk(b, userId, out, 0)));
  return out;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString('es-CL', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
}
