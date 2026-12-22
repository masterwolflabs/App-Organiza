'use client';

import React, { useEffect, useState } from 'react';
import { LogOut, Mail, MessageCircle, ShieldAlert } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';

const SUPPORT_EMAIL = 'masterwolf.labs@gmail.com';

/**
 * Cuenta en pausa (tercer strike): tapa la app con una sola salida, hablar con soporte.
 * El bloqueo real está en la base (App-Master-Cloud/supabase/61-cuenta-en-pausa.sql): aunque
 * alguien quite esta pantalla, no recibe ningún dato. Es el mismo archivo en todas las apps.
 */
export function AccountPaused() {
  const [paused, setPaused] = useState<{ email: string; whatsapp: string | null } | null>(null);

  useEffect(() => {
    let alive = true;
    let last = 0;
    const check = async (force = false) => {
      if (!force && Date.now() - last < 60_000) return;
      last = Date.now();
      const { data: s } = await supabase.auth.getSession();
      if (!s.session) return alive && setPaused(null);
      const { data, error } = await supabase.rpc('account_state');
      // Sin internet no se sabe: se queda como estaba.
      if (!alive || error || !data) return;
      const state = data as { paused: boolean; whatsapp: string | null };
      setPaused(state.paused ? { email: s.session.user.email ?? '', whatsapp: state.whatsapp } : null);
    };
    check(true);
    const onBack = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onBack);
    // Fuera del aviso de sesión: supabase-js se traba si se le llama desde adentro.
    const { data: auth } = supabase.auth.onAuthStateChange((e) => {
      if (e === 'SIGNED_IN') setTimeout(() => check(), 0);
      if (e === 'SIGNED_OUT') setPaused(null);
    });
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onBack);
      auth.subscription.unsubscribe();
    };
  }, []);

  if (!paused) return null;
  const text = encodeURIComponent(`Hola, mi cuenta ${paused.email} está en pausa y quiero reactivarla.`);
  const href = paused.whatsapp ? `https://wa.me/${paused.whatsapp}?text=${text}` : `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Cuenta en pausa')}&body=${text}`;
  const leave = async () => {
    await supabase.auth.signOut({ scope: 'local' });
    window.location.assign('/');
  };

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="cuenta-en-pausa" className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-[#09090b] p-6 text-white">
      <div className="w-full max-w-sm text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-400/10 text-amber-300">
          <ShieldAlert className="h-7 w-7" />
        </span>
        <h1 id="cuenta-en-pausa" className="mt-6 text-2xl font-bold">Tu cuenta está en pausa</h1>
        <p className="mt-3 text-sm leading-relaxed text-zinc-400">Notamos actividad poco habitual y la pausamos por seguridad. Tus datos siguen guardados. Escríbenos y la revisamos contigo.</p>
        <a href={href} target="_blank" rel="noreferrer" className="mt-8 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-500">
          {paused.whatsapp ? <MessageCircle className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
          {paused.whatsapp ? 'Hablar con soporte por WhatsApp' : 'Escribirle a soporte'}
        </a>
        <button type="button" onClick={leave} className="mt-3 inline-flex items-center gap-2 px-4 py-2 text-xs text-zinc-500 hover:text-zinc-300">
          <LogOut className="h-3.5 w-3.5" /> Cerrar sesión ({paused.email})
        </button>
      </div>
    </div>
  );
}
