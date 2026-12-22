'use client';

import { saved } from '@/components/organiza/db';
import React, { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Loader2, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { BodyPortal } from '@/components/ui/BodyPortal';
import { McAvatar } from '@/components/calendar/McAvatar';

/**
 * ✉️ Invitaciones (Emanuel, 2026-11-29). Two ways in:
 *  - a link «Invitar usuario» (?invite=<token>, saved in localStorage before login), for collaborators or clients;
 *  - someone put MY email on a person in their Recursos humanos («¿Eres tú?»).
 * Order: 1) my data (nombre, apellido, nacimiento, teléfono — required, so I end ✓ Verificado),
 * 2) Aceptar / Ver más tarde / Rechazar, 3) after the first «Aceptar» from someone: accept theirs automatically from now on?
 */
export const INVITE_KEY = 'mw-invite';
const LATER_KEY = 'mw-invites-later';

type Invite = {
  key: string;
  token?: string;
  person_id?: string;
  kind: 'colaborador' | 'cliente';
  person_name: string;
  owner_scope: string;
  owner_name: string;
  owner_avatar: string | null;
  app?: string | null;
  tasks: number;
};
type Profile = { displayName?: string | null; phone?: string | null; birthDate?: string | null };

const later = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(LATER_KEY) ?? '[]');
  } catch {
    return [];
  }
};

export const PersonInvites: React.FC<{ userId: string }> = ({ userId }) => {
  const [invites, setInvites] = useState<Invite[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [needProfile, setNeedProfile] = useState(false);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [birth, setBirth] = useState('');
  const [phone, setPhone] = useState('');
  const [askAuto, setAskAuto] = useState<Invite | null>(null);
  const [err, setErr] = useState('');

  const accept = async (inv: Invite) =>
    inv.token
      ? (await supabase.rpc('accept_invite_token', { p_token: inv.token })).data
      : (await supabase.rpc('accept_person_invite', { p_id: inv.person_id })).data;

  const load = useCallback(async () => {
    const list: Invite[] = [];
    const token = typeof window !== 'undefined' ? localStorage.getItem(INVITE_KEY) : null;
    if (token) {
      const { data } = await supabase.rpc('invite_info', { p_token: token });
      const i = ((data ?? []) as (Omit<Invite, 'key' | 'token'> & { status: string })[])[0];
      if (i && i.status === 'abierta' && i.owner_scope !== userId) list.push({ ...i, key: `t:${token}`, token });
      else localStorage.removeItem(INVITE_KEY);
    }
    const { data } = await supabase.rpc('my_person_invites');
    for (const p of (data ?? []) as Omit<Invite, 'key' | 'kind'>[]) list.push({ ...p, kind: 'colaborador', key: `p:${p.person_id}` });
    // Accounts I said «aceptar automático» to: connect without asking.
    const { data: prefs } = await supabase.from('mw_invite_prefs').select('owner_scope, auto');
    const auto = new Set(((prefs ?? []) as { owner_scope: string; auto: boolean }[]).filter((p) => p.auto).map((p) => p.owner_scope));
    const ask: Invite[] = [];
    for (const inv of list) {
      if (auto.has(inv.owner_scope) && (await accept(inv))) {
        if (inv.token) localStorage.removeItem(INVITE_KEY);
      } else ask.push(inv);
    }
    const hidden = token ? [] : later(); // opening a link always shows it, even after «Ver más tarde»
    const shown = ask.filter((i) => !hidden.includes(i.key));
    setInvites(shown);
    if (!shown.length) return;
    const { data: me } = await supabase.rpc('my_profile');
    const p = (me ?? {}) as Profile;
    const [f, ...l] = (p.displayName ?? '').trim().split(/\s+/);
    setFirst(f ?? '');
    setLast(l.join(' '));
    setPhone(p.phone ?? '');
    setBirth(p.birthDate ?? '');
    setNeedProfile(!p.displayName?.trim() || !l.length || !p.phone?.trim() || !p.birthDate);
  }, [userId]);

  useEffect(() => {
    load();
  }, [load]);

  const saveProfile = async () => {
    if (!first.trim() || !last.trim() || !phone.trim() || !birth) return;
    setBusy('perfil');
    setErr('');
    const row = { displayName: `${first.trim()} ${last.trim()}`, phone: phone.trim(), birthDate: birth };
    const { data, error } = await supabase.from('profiles').update(row).eq('id', userId).select('id');
    if (!error && !data?.length) await supabase.from('profiles').insert({ id: userId, ...row });
    setBusy(null);
    if (error) return setErr('No se pudo guardar. Intenta de nuevo.');
    setNeedProfile(false);
  };

  const drop = (inv: Invite) => {
    setInvites((l) => l.filter((x) => x.key !== inv.key));
    if (inv.token) localStorage.removeItem(INVITE_KEY);
  };

  const answer = async (inv: Invite, what: 'si' | 'luego' | 'no') => {
    if (what === 'luego') {
      sessionStorage.setItem(LATER_KEY, JSON.stringify([...later(), inv.key]));
      if (inv.token) localStorage.removeItem(INVITE_KEY);
      return setInvites((l) => l.filter((x) => x.key !== inv.key));
    }
    setBusy(inv.key);
    setErr('');
    const ok =
      what === 'si'
        ? await accept(inv)
        : inv.token
          ? (await supabase.rpc('decline_invite_token', { p_token: inv.token })).data
          : (await supabase.rpc('decline_person_invite', { p_id: inv.person_id })).data;
    setBusy(null);
    if (!ok) return setErr('No se pudo. Puede que la invitación ya no esté vigente.');
    drop(inv);
    if (what !== 'si') return;
    const { data: pref } = await supabase.from('mw_invite_prefs').select('auto').eq('owner_scope', inv.owner_scope).maybeSingle();
    if (!pref) setAskAuto(inv);
  };

  const setAuto = async (auto: boolean) => {
    if (!askAuto) return;
    setBusy('auto');
    const { error } = await supabase.from('mw_invite_prefs').upsert({ user_id: userId, owner_scope: askAuto.owner_scope, auto, updated_at: new Date().toISOString() });
    saved('mw_invite_prefs', error);
    setBusy(null);
    setAskAuto(null);
  };

  const inv = invites[0];
  if (!inv && !askAuto) return null;
  const field = 'w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none';
  const primary = 'flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-400 disabled:opacity-40';
  const ghost = 'rounded-xl px-4 py-2 text-sm text-zinc-400 hover:bg-white/[0.05] hover:text-white disabled:opacity-40';
  const where = inv?.app ? ` de ${inv.app}` : '';

  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#151922] p-6 text-center shadow-2xl">
          {askAuto ? (
            <>
              <BadgeCheck className="mx-auto mb-3 h-10 w-10 text-sky-400" />
              <h2 className="text-lg font-bold text-white">¡Listo, ya eres parte!</h2>
              <p className="mt-2 text-sm text-zinc-400">
                Para las próximas invitaciones de <b className="text-white">{askAuto.owner_name}</b>, ¿quieres aceptarlas automáticamente?
              </p>
              <div className="mt-6 flex flex-col gap-2">
                <button type="button" disabled={!!busy} onClick={() => setAuto(true)} className={primary}>
                  {busy === 'auto' ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Sí, aceptar automáticamente
                </button>
                <button type="button" disabled={!!busy} onClick={() => setAuto(false)} className={ghost}>
                  No, déjame elegir cada vez
                </button>
              </div>
            </>
          ) : needProfile ? (
            <>
              <Sparkles className="mx-auto mb-3 h-9 w-9 text-sky-400" />
              <h2 className="text-lg font-bold text-white">{inv.owner_name} te invitó</h2>
              <p className="mt-2 text-sm text-zinc-400">Antes de entrar, cuéntanos quién eres. Así quedas <b className="text-sky-300">✓ Verificado</b>.</p>
              <div className="mt-5 grid grid-cols-2 gap-2 text-left">
                <input value={first} onChange={(e) => setFirst(e.target.value)} placeholder="Nombre" autoComplete="given-name" className={field} />
                <input value={last} onChange={(e) => setLast(e.target.value)} placeholder="Apellido" autoComplete="family-name" className={field} />
                <label className="col-span-2 text-[11px] text-zinc-500">
                  Fecha de nacimiento
                  <input type="date" value={birth} onChange={(e) => setBirth(e.target.value)} className={`${field} mt-1`} />
                </label>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="Teléfono (ej. +56 9 1234 5678)" className={`${field} col-span-2`} />
              </div>
              {err && <p className="mt-3 text-xs text-rose-300">{err}</p>}
              <button type="button" disabled={!first.trim() || !last.trim() || !phone.trim() || !birth || !!busy} onClick={saveProfile} className={`${primary} mt-5 w-full`}>
                {busy === 'perfil' ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Continuar
              </button>
            </>
          ) : (
            <>
              <div className="mx-auto mb-4 w-fit">
                <McAvatar name={inv.owner_name} url={inv.owner_avatar} size={56} />
              </div>
              {inv.kind === 'cliente' ? (
                <>
                  <h2 className="text-lg font-bold text-white">{inv.owner_name} te invitó</h2>
                  <p className="mt-2 text-sm text-zinc-400">
                    Como cliente{where}: desde tu cuenta vas a poder seguir tu proyecto con <b className="text-white">{inv.owner_name}</b>.
                  </p>
                </>
              ) : (
                <>
                  <h2 className="text-lg font-bold text-white">{inv.owner_name} te invitó a su equipo</h2>
                  <p className="mt-2 text-sm text-zinc-400">
                    Sé parte del ecosistema{where} como <b className="text-white">{inv.person_name}</b>
                    {inv.tasks > 0 ? <> — ya tienes <b className="text-white">{inv.tasks} {inv.tasks === 1 ? 'tarea' : 'tareas'}</b> asignadas</> : null}.
                  </p>
                </>
              )}
              {err && <p className="mt-3 text-xs text-rose-300">{err}</p>}
              <div className="mt-6 flex flex-col gap-2">
                <button type="button" disabled={!!busy} onClick={() => answer(inv, 'si')} className={primary}>
                  {busy === inv.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />} Aceptar
                </button>
                <button type="button" disabled={!!busy} onClick={() => answer(inv, 'luego')} className={ghost}>
                  Ver más tarde
                </button>
                <button type="button" disabled={!!busy} onClick={() => answer(inv, 'no')} className="rounded-xl px-4 py-1.5 text-xs text-zinc-500 hover:text-rose-300 disabled:opacity-40">
                  Rechazar
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </BodyPortal>
  );
};
