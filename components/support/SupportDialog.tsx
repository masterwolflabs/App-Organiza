'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, MessageCircle, Mic, Paperclip, Square, X } from 'lucide-react';
import { APP } from '@/app.config';
import { useDictation } from '@/utils/useDictation';
import { WolfLogo } from '@/components/shell/WolfLogo';
import { BodyPortal } from '@/components/ui/BodyPortal';
import { MASTER_SUPPORT_ACCOUNT, SUPPORT_CATEGORIES, SUPPORT_EMAIL, SupportCategory } from '@/utils/support';

interface SupportDialogProps {
  onCreate: (p: { subject: string; category: SupportCategory; text: string; file?: File | null }) => Promise<{ conversationId: string; code: string; messageSaved: boolean }>;
  onOpenConversation: (conversationId: string) => void;
  onClose: () => void;
}

/** "¿En qué podemos ayudarte?" → short form → ticket created → open its chat. */
export const SupportDialog: React.FC<SupportDialogProps> = ({ onCreate, onOpenConversation, onClose }) => {
  const [category, setCategory] = useState<SupportCategory | null>(null);
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ conversationId: string; code: string; messageSaved: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // "Mensaje" can be dictated: the text is written in the field as you speak.
  const dictation = useDictation(setText);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    dictation.stop();
    // A dictated message is enough: the subject defaults to its first words.
    const subj = subject.trim() || text.trim().split(/[.!?\n]/)[0].slice(0, 80);
    if (!category || !subj || !text.trim()) return setError('Escribe o dicta el mensaje.');
    setBusy(true);
    setError('');
    try {
      setDone(await onCreate({ subject: subj, category, text, file }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la solicitud.');
    } finally {
      setBusy(false);
    }
  };

  const inputCls = 'w-full rounded-xl border border-zinc-700 bg-zinc-900 p-3 text-sm text-white placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none';

  return (
    <BodyPortal>
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4" onMouseDown={() => !busy && onClose()}>
      <div className="relative max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-800 bg-[#18181b] p-6 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <button onClick={onClose} disabled={busy} aria-label="Cerrar" className="absolute right-3 top-3 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-white">
          <X className="h-4 w-4" />
        </button>

        {done ? (
          <div className="py-4 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
            <p className="mt-4 text-lg font-bold text-white">Tu solicitud fue creada</p>
            <p className="mt-1 text-sm text-zinc-400">Ticket</p>
            <p className="font-mono text-2xl font-bold tracking-wide text-sky-300">{done.code}</p>
            <p className="mx-auto mt-3 max-w-xs text-xs text-zinc-500">
              {done.messageSaved
                ? 'Te responderá una persona del equipo en una conversación dentro de Chat. Ahí puedes seguir escribiendo y enviar capturas.'
                : 'La solicitud quedó creada, pero tu mensaje no se alcanzó a guardar. Abre la conversación y escríbelo de nuevo.'}
            </p>
            <button
              onClick={() => onOpenConversation(done.conversationId)}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-600/25 hover:bg-sky-500"
            >
              <MessageCircle className="h-4 w-4" /> Abrir conversación
            </button>
          </div>
        ) : !category ? (
          <>
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-700 text-white">
                <WolfLogo className="h-6 w-6" />
              </span>
              <div>
                <p className="text-lg font-bold text-white">¿En qué podemos ayudarte?</p>
                <p className="text-xs text-zinc-500">{MASTER_SUPPORT_ACCOUNT.displayName}</p>
              </div>
            </div>
            <div className="mt-5 space-y-2">
              {SUPPORT_CATEGORIES.map((c) => (
                <button
                  key={c.key}
                  onClick={() => setCategory(c.key)}
                  className="flex w-full items-center gap-3 rounded-xl border border-zinc-800 px-4 py-3 text-left transition-colors hover:border-zinc-700 hover:bg-zinc-800/50"
                >
                  <span className="text-xl">{c.emoji}</span>
                  <span>
                    <span className="block text-sm font-medium text-white">{c.label}</span>
                    <span className="block text-[11px] text-zinc-500">{c.hint}</span>
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-4 text-center text-xs text-zinc-500">
              ¿Prefieres correo?{' '}
              <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Ayuda · ${APP.name}`)}`} className="text-sky-400 hover:text-sky-300">
                Escríbenos
              </a>
            </p>
          </>
        ) : (
          <form onSubmit={submit}>
            <button type="button" onClick={() => setCategory(null)} className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white">
              <ArrowLeft className="h-3.5 w-3.5" /> Volver
            </button>
            <p className="mt-3 text-lg font-bold text-white">{SUPPORT_CATEGORIES.find((c) => c.key === category)?.label}</p>

            <div className="mt-4 space-y-4 text-xs">
              <div>
                <label className="mb-1 block font-medium text-zinc-400">Asunto</label>
                <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={140} placeholder="Ej: No carga el comprobante (opcional)" className={inputCls} autoFocus />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-400">Categoría</label>
                <select value={category} onChange={(e) => setCategory(e.target.value as SupportCategory)} className={inputCls}>
                  {SUPPORT_CATEGORIES.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="font-medium text-zinc-400">Mensaje</label>
                  {dictation.listening && (
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-rose-300">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" /> Escuchando… habla con naturalidad
                    </span>
                  )}
                </div>
                <div className="relative">
                  <textarea
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    rows={4}
                    maxLength={4000}
                    placeholder="Cuéntanos qué pasó o qué necesitas… o toca el micrófono y cuéntalo hablando."
                    className={`${inputCls} resize-none pr-12 ${dictation.listening ? 'border-rose-500/60' : ''}`}
                  />
                  <button
                    type="button"
                    onClick={() => (dictation.listening ? dictation.stop() : dictation.start(text))}
                    data-help={dictation.listening ? 'Detener dictado' : 'Dictar con el micrófono'}
                    aria-label={dictation.listening ? 'Detener dictado' : 'Dictar con el micrófono'}
                    className={`absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                      dictation.listening ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/40 hover:bg-rose-500' : 'bg-zinc-800 text-zinc-300 hover:bg-sky-600 hover:text-white'
                    }`}
                  >
                    {dictation.listening ? <Square className="h-3 w-3 fill-current" /> : <Mic className="h-4 w-4" />}
                  </button>
                </div>
                {dictation.error ? (
                  <p className="mt-1 text-[11px] text-rose-300">{dictation.error}</p>
                ) : (
                  !dictation.listening && <p className="mt-1 text-[11px] text-zinc-500">Puedes escribir o dictar; después corriges lo que quieras.</p>
                )}
              </div>
              <div>
                {file ? (
                  <span className="flex items-center gap-2 rounded-xl border border-zinc-700 px-3 py-2 text-zinc-300">
                    <Paperclip className="h-3.5 w-3.5 text-sky-400" />
                    <span className="min-w-0 flex-1 truncate">{file.name}</span>
                    <button type="button" onClick={() => setFile(null)} className="text-zinc-500 hover:text-rose-400">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1.5 text-sky-400 hover:text-sky-300">
                    <Paperclip className="h-3.5 w-3.5" /> Adjuntar captura o archivo (opcional)
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  hidden
                  accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    if (f.size > 10 * 1024 * 1024) return setError('El archivo es muy pesado (máximo 10 MB).');
                    setError('');
                    setFile(f);
                  }}
                />
              </div>
            </div>

            {error && <p className="mt-3 text-xs text-rose-400">{error}</p>}

            <button
              type="submit"
              disabled={busy}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-600/25 hover:bg-sky-500 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Enviar solicitud
            </button>
          </form>
        )}
      </div>
    </div>
    </BodyPortal>
  );
};
