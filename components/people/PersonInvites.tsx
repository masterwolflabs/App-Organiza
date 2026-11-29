'use client';

import React, { useEffect, useState } from 'react';
import { BadgeCheck, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { BodyPortal } from '@/components/ui/BodyPortal';
import { McAvatar } from '@/components/calendar/McAvatar';

/**
 * «¿Eres tú?» (Emanuel, 2026-11-29): someone added a person with MY email to their Recursos humanos
 * (and maybe assigned them tasks). I accept once → that person is my real account in every app
 * (mc_people.user_id) and their tasks reach me. «No soy yo» hides it for good.
 * ✓ Verificado also needs name + phone + email on my profile, so the phone is asked right here if missing.
 */
type Invite = { person_id: string; person_name: string; owner_scope: string; owner_name: string; owner_avatar: string | null; tasks: number };

export const PersonInvites: React.FC<{ userId: string }> = ({ userId }) => {
  const [invites, setInvites] = useState<Invite[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [askPhone, setAskPhone] = useState(false);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const { data } = await supabase.rpc('my_person_invites');
      if (live) setInvites((data ?? []) as Invite[]);
    })();
    return () => {
      live = false;
    };
  }, [userId]);

  const answer = async (inv: Invite, yes: boolean) => {
    setBusy(inv.person_id);
    const { data } = await supabase.rpc(yes ? 'accept_person_invite' : 'decline_person_invite', { p_id: inv.person_id });
    setBusy(null);
    if (!data) return;
    setInvites((l) => l.filter((x) => x.person_id !== inv.person_id));
    if (!yes) return;
    setDone(inv.owner_name);
    const { data: me } = await supabase.rpc('my_profile');
    const p = (me ?? {}) as { phone?: string | null; displayName?: string | null };
    setName(p.displayName ?? '');
    if (!p.phone?.trim() || !p.displayName?.trim()) setAskPhone(true);
  };

  const savePhone = async () => {
    if (!phone.trim() || !name.trim()) return;
    setBusy('phone');
    const row = { phone: phone.trim(), displayName: name.trim() };
    const { data } = await supabase.from('profiles').update(row).eq('id', userId).select('id');
    if (!data?.length) await supabase.from('profiles').insert({ id: userId, ...row });
    setBusy(null);
    setAskPhone(false);
  };

  const inv = invites[0];
  if (!inv && !askPhone) return null;
  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#151922] p-6 text-center shadow-2xl">
          {inv ? (
            <>
              <div className="mx-auto mb-4 w-fit">
                <McAvatar name={inv.owner_name} url={inv.owner_avatar} size={56} />
              </div>
              <h2 className="text-lg font-bold text-white">¿Eres tú, {inv.person_name}?</h2>
              <p className="mt-2 text-sm text-zinc-400">
                <b className="text-white">{inv.owner_name}</b> te agregó a su equipo
                {inv.tasks > 0 ? <> y te asignó <b className="text-white">{inv.tasks} {inv.tasks === 1 ? 'tarea' : 'tareas'}</b></> : null}.
                Si eres tú, quedan conectadas a tu cuenta.
              </p>
              <div className="mt-6 flex flex-col gap-2">
                <button type="button" disabled={!!busy} onClick={() => answer(inv, true)} className="flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-400 disabled:opacity-50">
                  {busy === inv.person_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />} Sí, soy yo
                </button>
                <button type="button" disabled={!!busy} onClick={() => answer(inv, false)} className="rounded-xl px-4 py-2 text-sm text-zinc-400 hover:bg-white/[0.05] hover:text-white">
                  No soy yo
                </button>
              </div>
            </>
          ) : (
            <>
              <BadgeCheck className="mx-auto mb-3 h-10 w-10 text-sky-400" />
              <h2 className="text-lg font-bold text-white">Listo, ya estás conectado{done ? ` con ${done}` : ''}</h2>
              <p className="mt-2 text-sm text-zinc-400">Para quedar <b className="text-sky-300">✓ Verificado</b> solo falta tu nombre y tu teléfono.</p>
              <div className="mt-5 flex flex-col gap-2 text-left">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Tu nombre y apellido" className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none" />
                <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" placeholder="Tu teléfono (ej. +56 9 1234 5678)" className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none" />
              </div>
              <div className="mt-5 flex flex-col gap-2">
                <button type="button" disabled={!phone.trim() || !name.trim() || !!busy} onClick={savePhone} className="flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-400 disabled:opacity-40">
                  {busy === 'phone' ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Guardar
                </button>
                <button type="button" onClick={() => setAskPhone(false)} className="rounded-xl px-4 py-2 text-sm text-zinc-400 hover:bg-white/[0.05] hover:text-white">
                  Después
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </BodyPortal>
  );
};
